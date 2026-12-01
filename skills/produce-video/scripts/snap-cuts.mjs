#!/usr/bin/env node
// Snap cut edges into measured silence. Whisper word times can be 150 to 500 ms
// off, so a cut edge on a word time can clip a syllable. This script measures
// the audio level of the video and moves each cut edge to the quietest point
// near it. Zero-dep (Node >=22 + ffmpeg on PATH).
//
// Usage:
//   node snap-cuts.mjs envelope <video> --out <env.json>
//     Writes { "frame": 0.01, "db": [...] }: the RMS level in dBFS of each
//     10 ms frame (mono, 16 kHz, -120 for digital silence).
//     Prints { ok, frames, seconds, p10, p50, p90 }.
//
//   node snap-cuts.mjs snap <env.json> <cuts.json> --out <snapped.json>
//       [--window 0.25] [--silence-db -55]
//     cuts.json: [{ "id": 1, "start": 12.3, "end": 15.8 }]. A cut can also have
//     "winStart": [a, b] and "winEnd": [c, d], the search windows of its edges
//     in seconds. Without them, an edge is searched from the edge minus
//     --window to the edge plus --window.
//     Writes and prints each cut plus snapStart, snapEnd, startDb, endDb,
//     startQuietMs, endQuietMs and silent (true when both edges are at or
//     below --silence-db).
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const SAMPLE_RATE = 16000 // samples per second, mono
const FRAME = 0.01 // seconds per envelope frame
const WINDOW = 0.25 // seconds searched on each side of an edge
const SILENCE_DB = -55 // an edge at or below this level is in silence
const DIGITAL_SILENCE_DB = -120 // the level of a frame of zeros
const QUIET_RANGE_DB = 1.5 // frames this close to the lowest level are quiet
const MAX_PCM_BYTES = 1024 ** 3 // about 9 hours of 16 kHz mono audio

const USAGE = `usage:
  node snap-cuts.mjs envelope <video> --out <env.json>
  node snap-cuts.mjs snap <env.json> <cuts.json> --out <snapped.json> [--window ${WINDOW}] [--silence-db ${SILENCE_DB}]`

function round(value, decimals) {
  const scale = 10 ** decimals
  return Math.round(value * scale) / scale
}

/**
 * Measures the RMS level of mono 16-bit samples, in dBFS, for each frame.
 * Returns one level per frame, rounded to one decimal. A frame of digital
 * silence is -120. A last frame that is not full is dropped.
 *
 * @param {Int16Array} samples Mono samples, for example from ffmpeg `-f s16le`.
 * @param {{ sampleRate?: number, frame?: number }} [options] `sampleRate` in
 *   samples per second (default 16000) and `frame` in seconds (default 0.01).
 * @example
 * envelopeFromPcm(samples) // [-31.2, -30.8, -120, ...]
 */
export function envelopeFromPcm(
  samples,
  { sampleRate = SAMPLE_RATE, frame = FRAME } = {},
) {
  const size = Math.round(sampleRate * frame)
  const holdsASample = size >= 1 // false for NaN too
  if (!holdsASample) {
    throw new RangeError('a frame must hold at least one sample')
  }
  const db = []
  for (let from = 0; from + size <= samples.length; from += size) {
    let sum = 0
    for (let i = from; i < from + size; i++) {
      const sample = samples[i] / 32768
      sum += sample * sample
    }
    const level = 20 * Math.log10(Math.sqrt(sum / size))
    db.push(round(Math.max(DIGITAL_SILENCE_DB, level), 1))
  }
  return db
}

// The level of frame i, averaged as power with the frame on each side
// (30 ms at 10 ms frames).
function smooth(db, i) {
  const from = Math.max(0, i - 1)
  const to = Math.min(db.length - 1, i + 1)
  let power = 0
  for (let k = from; k <= to; k++) power += 10 ** (db[k] / 10)
  return 10 * Math.log10(power / (to - from + 1))
}

/**
 * Finds the best time to cut between `a` and `b` seconds. Each frame level is
 * smoothed over 3 frames (30 ms at 10 ms frames) first. Frames within 1.5 dB
 * of the lowest smoothed level are quiet. The result is the center of the
 * longest run of quiet frames, so a cut sits in the middle of a pause, not at
 * its edge. The window is clamped to the envelope. A window with no envelope
 * frames throws a RangeError.
 *
 * Returns `{ t, db, quietRunMs }`: the time in seconds, the smoothed level at
 * `t` in dBFS, and the length of the quiet run in milliseconds.
 *
 * @param {number[]} db Levels from `envelopeFromPcm`.
 * @param {number} a Start of the search window, in seconds.
 * @param {number} b End of the search window, in seconds.
 * @param {{ frame?: number }} [options] `frame` in seconds (default 0.01).
 * @example
 * quietest(db, 12.05, 12.55) // { t: 12.31, db: -63.4, quietRunMs: 180 }
 */
export function quietest(db, a, b, { frame = FRAME } = {}) {
  const first = Math.max(0, Math.floor(a / frame))
  const last = Math.min(db.length - 1, Math.ceil(b / frame))
  if (first > last) {
    throw new RangeError(
      `no envelope frames in window [${round(a, 3)}, ${round(b, 3)}]`,
    )
  }
  const levels = []
  for (let i = first; i <= last; i++) levels.push(smooth(db, i))
  const lowest = levels.reduce((min, level) => Math.min(min, level))
  const limit = lowest + QUIET_RANGE_DB

  // The longest run of quiet frames. The first run wins a tie.
  let bestStart = 0
  let bestLength = 0
  let runLength = 0
  for (let j = 0; j < levels.length; j++) {
    runLength = levels[j] <= limit ? runLength + 1 : 0
    if (runLength > bestLength) {
      bestLength = runLength
      bestStart = j - runLength + 1
    }
  }
  const mid = bestStart + Math.round((bestLength - 1) / 2)
  return {
    t: round((first + mid) * frame, 3),
    db: round(levels[mid], 1),
    quietRunMs: Math.round(bestLength * frame * 1000),
  }
}

/**
 * Moves both edges of a cut to the quietest point near each edge (see
 * `quietest`). Each edge is searched from the edge minus `window` to the edge
 * plus `window`, or in `cut.winStart` and `cut.winEnd` when the cut has them.
 *
 * Returns the cut plus `snapStart`, `snapEnd`, `startDb`, `endDb`,
 * `startQuietMs`, `endQuietMs` and `silent`. `silent` is true only when both
 * edge levels are at or below `silenceDb`.
 *
 * @param {number[]} db Levels from `envelopeFromPcm`.
 * @param {{ id: number | string, start: number, end: number, winStart?: [number, number], winEnd?: [number, number] }} cut
 *   Times in seconds.
 * @param {{ frame?: number, window?: number, silenceDb?: number }} [options]
 *   `frame` in seconds (default 0.01), `window` in seconds (default 0.25),
 *   `silenceDb` in dBFS (default -55).
 * @example
 * snapCut(db, { id: 1, start: 12.3, end: 15.8 })
 */
export function snapCut(
  db,
  cut,
  { frame = FRAME, window = WINDOW, silenceDb = SILENCE_DB } = {},
) {
  const startWindow = cut.winStart ?? [cut.start - window, cut.start + window]
  const endWindow = cut.winEnd ?? [cut.end - window, cut.end + window]
  const start = quietest(db, startWindow[0], startWindow[1], { frame })
  const end = quietest(db, endWindow[0], endWindow[1], { frame })
  return {
    ...cut,
    snapStart: start.t,
    snapEnd: end.t,
    startDb: start.db,
    endDb: end.db,
    startQuietMs: start.quietRunMs,
    endQuietMs: end.quietRunMs,
    silent: start.db <= silenceDb && end.db <= silenceDb,
  }
}

function fail(message) {
  console.error(`[snap-cuts] ${message}`)
  process.exit(1)
}

function parseArgs(argv) {
  const o = { inputs: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--out') o.out = argv[++i]
    else if (a === '--window') o.window = Number(argv[++i])
    else if (a === '--silence-db') o.silenceDb = Number(argv[++i])
    else if (a.startsWith('--')) o.unknown ??= a
    else if (o.command === undefined) o.command = a
    else o.inputs.push(a)
  }
  return o
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    fail(`cannot read ${file}: ${error.message}`)
  }
}

function writeText(file, text) {
  try {
    writeFileSync(file, text)
  } catch (error) {
    fail(`cannot write ${file}: ${error.message}`)
  }
}

// ffmpeg writes signed 16-bit little-endian samples.
function samplesFromPcm(pcm) {
  const samples = new Int16Array(Math.floor(pcm.length / 2))
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2)
  return samples
}

// The value at fraction q of a sorted list.
function percentile(sorted, q) {
  return sorted[Math.floor(q * (sorted.length - 1))]
}

function isId(value) {
  return typeof value === 'number' || typeof value === 'string'
}

function isWindow(value) {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every(Number.isFinite) &&
    value[0] <= value[1]
  )
}

// What is wrong with env.json, or null when it is usable.
function envProblem(env) {
  const hasFrame = Number.isFinite(env?.frame) && env.frame > 0
  if (!hasFrame) return '"frame" must be a positive number of seconds'
  const hasLevels =
    Array.isArray(env.db) && env.db.length > 0 && env.db.every(Number.isFinite)
  if (!hasLevels) return '"db" must be a list of numbers, not empty'
  return null
}

// What is wrong with one cut from cuts.json, or null when it is usable.
function cutProblem(cut) {
  if (!isId(cut?.id)) return '"id" must be a number or a string'
  const hasTimes = Number.isFinite(cut.start) && Number.isFinite(cut.end)
  if (!hasTimes) return '"start" and "end" must be numbers of seconds'
  if (cut.end <= cut.start) {
    return `"end" (${cut.end}) must be after "start" (${cut.start})`
  }
  for (const key of ['winStart', 'winEnd']) {
    const win = cut[key]
    const hasWindow = win !== undefined && win !== null
    if (hasWindow && !isWindow(win)) {
      return `"${key}" must be [from, to] with from <= to`
    }
  }
  return null
}

function envelopeCommand(o) {
  if (o.inputs.length !== 1) fail(`envelope needs one <video>\n${USAGE}`)
  const [video] = o.inputs
  if (!existsSync(video)) fail(`video not found: ${video}`)
  if (!o.out) fail('--out <env.json> required')
  const r = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      video,
      '-vn',
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-f',
      's16le',
      '-',
    ],
    { maxBuffer: MAX_PCM_BYTES },
  )
  if (r.error) fail(`cannot run ffmpeg: ${r.error.message}`)
  if (r.status !== 0) {
    fail(`ffmpeg cannot read the audio of ${video}:\n${r.stderr}`.trim())
  }
  const samples = samplesFromPcm(r.stdout)
  const db = envelopeFromPcm(samples, { sampleRate: SAMPLE_RATE, frame: FRAME })
  if (db.length === 0) fail(`no audio in ${video}`)
  writeText(o.out, JSON.stringify({ frame: FRAME, db }))
  const sorted = db.toSorted((x, y) => x - y)
  console.log(
    JSON.stringify({
      ok: true,
      frames: db.length,
      seconds: round(db.length * FRAME, 2),
      p10: percentile(sorted, 0.1),
      p50: percentile(sorted, 0.5),
      p90: percentile(sorted, 0.9),
    }),
  )
}

function snapCommand(o) {
  if (o.inputs.length !== 2) {
    fail(`snap needs <env.json> and <cuts.json>\n${USAGE}`)
  }
  if (!o.out) fail('--out <snapped.json> required')
  const isWindowOk =
    o.window === undefined || (Number.isFinite(o.window) && o.window >= 0)
  if (!isWindowOk) fail('--window must be a number of seconds, 0 or more')
  const isSilenceDbOk =
    o.silenceDb === undefined || Number.isFinite(o.silenceDb)
  if (!isSilenceDbOk) fail('--silence-db must be a number')
  const [envFile, cutsFile] = o.inputs
  const env = readJson(envFile)
  const envIssue = envProblem(env)
  if (envIssue) fail(`${envFile}: ${envIssue}`)
  const cuts = readJson(cutsFile)
  if (!Array.isArray(cuts)) fail(`${cutsFile}: must be a list of cuts`)
  const seconds = round(env.db.length * env.frame, 2)
  const options = { frame: env.frame, window: o.window, silenceDb: o.silenceDb }
  const snapped = cuts.map((cut, index) => {
    const name = isId(cut?.id) ? `cut ${cut.id}` : `cut at index ${index}`
    const issue = cutProblem(cut)
    if (issue) fail(`${name}: ${issue}`)
    try {
      return snapCut(env.db, cut, options)
    } catch (error) {
      if (!(error instanceof RangeError)) throw error
      fail(`${name}: ${error.message}; the envelope is ${seconds} s long`)
    }
  })
  const json = JSON.stringify(snapped, null, 2)
  writeText(o.out, `${json}\n`)
  console.log(json)
}

function main() {
  const o = parseArgs(process.argv.slice(2))
  if (o.unknown) fail(`unknown flag ${o.unknown}\n${USAGE}`)
  switch (o.command) {
    case 'envelope':
      envelopeCommand(o)
      break
    case 'snap':
      snapCommand(o)
      break
    default:
      fail(`expected the command envelope or snap\n${USAGE}`)
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
)
  main()
