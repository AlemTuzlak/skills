import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { envelopeFromPcm, quietest, snapCut } from './snap-cuts.mjs'

const RATE = 16000
const SCRIPT = path.join(import.meta.dirname, 'snap-cuts.mjs')

// A 400 Hz sine at half of full scale. A whole number of cycles fits in each
// frame, so every tone frame has an RMS of 0.5 / sqrt(2), which is -9.0 dBFS.
function tone(seconds, rate = RATE) {
  const samples = new Int16Array(Math.round(seconds * rate))
  for (let i = 0; i < samples.length; i++) {
    samples[i] = Math.round(16384 * Math.sin((2 * Math.PI * 400 * i) / rate))
  }
  return samples
}

function silence(seconds, rate = RATE) {
  return new Int16Array(Math.round(seconds * rate))
}

function join(...parts) {
  const all = new Int16Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0
  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }
  return all
}

function repeat(level, frames) {
  return new Array(frames).fill(level)
}

// The envelope of the samples in the first test, one level per 10 ms frame:
// tone, silence A (0.5 to 0.7 s), tone, silence B (1.5 to 1.7 s), tone.
const LEVELS = [
  ...repeat(-9, 50),
  ...repeat(-120, 20),
  ...repeat(-9, 80),
  ...repeat(-120, 20),
  ...repeat(-9, 50),
]

// The end edge sits in the middle of a 0.8 s tone, so its default window
// (0.85 to 1.35 s) has no silence.
const LOUD_END = { id: 2, start: 0.45, end: 1.1 }

// A folder name with a space, to cover paths with spaces.
const dir = mkdtempSync(path.join(os.tmpdir(), 'snap cuts '))
after(() => rmSync(dir, { recursive: true, force: true }))

function writeJson(name, value) {
  const file = path.join(dir, name)
  writeFileSync(file, JSON.stringify(value))
  return file
}

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
}

const ENV_FILE = writeJson('env.json', { frame: 0.01, db: LEVELS })

test('envelopeFromPcm gives one level per full 10 ms frame and -120 for digital silence', () => {
  // 2.205 s: the last 5 ms are half a frame, so they are dropped.
  const samples = join(
    tone(0.5),
    silence(0.2),
    tone(0.8),
    silence(0.2),
    tone(0.505),
  )
  assert.deepEqual(envelopeFromPcm(samples), LEVELS)
})

test('envelopeFromPcm uses the sample rate and frame length it gets', () => {
  // A 20 ms frame at 8 kHz holds 160 samples: 0.1 s of tone is 5 frames.
  const samples = join(tone(0.1, 8000), silence(0.04, 8000))
  const db = envelopeFromPcm(samples, { sampleRate: 8000, frame: 0.02 })
  assert.deepEqual(db, [-9, -9, -9, -9, -9, -120, -120])
})

test('envelopeFromPcm rejects a frame shorter than one sample', () => {
  assert.throws(
    () => envelopeFromPcm(tone(0.1), { frame: 0.00001 }),
    RangeError,
  )
})

test('quietest picks the center of a silence', () => {
  // The 30 ms smoothing leaves out the first and last silent frame, so 18 of
  // the 20 frames of silence A are quiet. Their center is at 0.6 s.
  assert.deepEqual(quietest(LEVELS, 0.3, 1), {
    t: 0.6,
    db: -120,
    quietRunMs: 180,
  })
})

test('quietest prefers the longest quiet run to a short, deeper dip', () => {
  // A 30 ms dip at -63 dB, then 100 ms at -62 dB (within 1.5 dB of -63).
  // After the 30 ms smoothing, 1 frame of the dip is quiet, and frames 8 to 15
  // of the longer run. Their center is frame 12, at 0.12 s. The level is the
  // one at that time, not the lowest level.
  const levels = [
    ...repeat(-20, 2),
    ...repeat(-63, 3),
    ...repeat(-20, 2),
    ...repeat(-62, 10),
    ...repeat(-20, 3),
  ]
  assert.deepEqual(quietest(levels, 0, 0.2), {
    t: 0.12,
    db: -62,
    quietRunMs: 80,
  })
})

test('quietest throws a RangeError for a window after the end of the envelope', () => {
  assert.throws(() => quietest(LEVELS, 3, 3.5), RangeError)
})

test('snapCut moves both edges into silence and marks the cut silent', () => {
  // Both edges sit in the tone, 50 ms away from a silence.
  assert.deepEqual(snapCut(LEVELS, { id: 1, start: 0.45, end: 1.75 }), {
    id: 1,
    start: 0.45,
    end: 1.75,
    snapStart: 0.6,
    snapEnd: 1.6,
    startDb: -120,
    endDb: -120,
    startQuietMs: 180,
    endQuietMs: 180,
    silent: true,
  })
})

test('snapCut marks a cut not silent when the window of one edge is all loud', () => {
  const snapped = snapCut(LEVELS, LOUD_END)
  assert.equal(snapped.startDb, -120)
  assert.equal(snapped.endDb, -9)
  assert.equal(snapped.silent, false)
})

test('snapCut counts an edge level equal to silenceDb as silent', () => {
  assert.equal(snapCut(LEVELS, LOUD_END, { silenceDb: -9 }).silent, true)
})

test('snapCut searches winStart and winEnd when the cut has them', () => {
  // Both edges sit in the tone, more than 0.25 s away from any silence.
  const cut = {
    id: 4,
    start: 1,
    end: 1.2,
    winStart: [0.4, 0.8],
    winEnd: [1.4, 1.8],
  }
  const snapped = snapCut(LEVELS, cut)
  assert.equal(snapped.snapStart, 0.6)
  assert.equal(snapped.snapEnd, 1.6)
  assert.equal(snapped.silent, true)
})

test('snap CLI writes and prints the snapped cuts, with --window and --silence-db', () => {
  const cuts = writeJson('cuts.json', [{ id: 3, start: 0.45, end: 1.2 }])
  const out = path.join(dir, 'snapped.json')
  // The default 0.25 s window of the end edge has only tone. A 0.5 s window
  // reaches silence B. -130 dB is below digital silence, so no edge is silent.
  const run = runCli([
    'snap',
    ENV_FILE,
    cuts,
    '--out',
    out,
    '--window',
    '0.5',
    '--silence-db',
    '-130',
  ])
  const expected = [
    {
      id: 3,
      start: 0.45,
      end: 1.2,
      snapStart: 0.6,
      snapEnd: 1.6,
      startDb: -120,
      endDb: -120,
      startQuietMs: 180,
      endQuietMs: 180,
      silent: false,
    },
  ]
  assert.equal(run.status, 0, run.stderr)
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), expected)
  assert.deepEqual(JSON.parse(run.stdout), expected)
})

const BAD_CUTS = [
  {
    name: 'a cut that ends before it starts',
    cuts: [{ id: 7, start: 1.2, end: 0.9 }],
    error: /cut 7: "end" \(0\.9\) must be after "start" \(1\.2\)/,
  },
  {
    name: 'a cut after the end of the envelope',
    cuts: [{ id: 8, start: 5, end: 6 }],
    error:
      /cut 8: no envelope frames in window \[4\.75, 5\.25\]; the envelope is 2\.2 s long/,
  },
]

for (const { name, cuts, error } of BAD_CUTS) {
  test(`snap CLI exits 1 for ${name}`, () => {
    const cutsFile = writeJson('bad-cuts.json', cuts)
    const out = path.join(dir, 'not-written.json')
    const run = runCli(['snap', ENV_FILE, cutsFile, '--out', out])
    assert.equal(run.status, 1)
    assert.match(run.stderr, error)
    assert.equal(existsSync(out), false)
  })
}
