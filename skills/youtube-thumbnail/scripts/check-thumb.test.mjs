import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { checkThumb, readPngSize } from './check-thumb.mjs'

const SCRIPT = path.join(import.meta.dirname, 'check-thumb.mjs')
const TWO_MB = 2 * 1024 * 1024
const SMALL = 300_000

// The first 24 bytes of a PNG file: the signature, then the start of IHDR.
function pngHeader(width, height) {
  const buffer = Buffer.alloc(24)
  buffer.write('\x89PNG\r\n\x1a\n', 0, 'latin1')
  buffer.writeUInt32BE(13, 8)
  buffer.write('IHDR', 12, 'latin1')
  buffer.writeUInt32BE(width, 16)
  buffer.writeUInt32BE(height, 20)
  return buffer
}

function runCli(files) {
  const run = spawnSync(process.execPath, [SCRIPT, ...files], {
    encoding: 'utf8',
  })
  return { status: run.status, results: JSON.parse(run.stdout) }
}

test('a 1280x720 PNG header passes', () => {
  const buffer = pngHeader(1280, 720)
  assert.deepEqual(readPngSize(buffer), { width: 1280, height: 720 })
  assert.deepEqual(checkThumb({ buffer, bytes: SMALL }), [])
})

test('a PNG with a different size fails and names its size', () => {
  const sizes = [
    [1920, 1080],
    [1280, 800],
    [640, 720],
  ]
  for (const [width, height] of sizes) {
    const buffer = pngHeader(width, height)
    assert.deepEqual(readPngSize(buffer), { width, height })
    const errors = checkThumb({ buffer, bytes: SMALL })
    assert.equal(errors.length, 1)
    assert.match(errors[0], new RegExp(`${width}x${height}`))
  }
})

test('a buffer that is not a PNG fails', () => {
  const jpeg = Buffer.alloc(24)
  jpeg.set([0xff, 0xd8, 0xff, 0xe0])
  const cutOffPng = pngHeader(1280, 720).subarray(0, 16)
  for (const buffer of [jpeg, cutOffPng]) {
    assert.equal(readPngSize(buffer), null)
    const errors = checkThumb({ buffer, bytes: SMALL })
    assert.equal(errors.length, 1)
    assert.match(errors[0], /not a PNG/)
  }
})

test('a file of 2 MB or more fails', () => {
  const buffer = pngHeader(1280, 720)
  assert.deepEqual(checkThumb({ buffer, bytes: TWO_MB - 1 }), [])
  const errors = checkThumb({ buffer, bytes: TWO_MB })
  assert.equal(errors.length, 1)
  assert.match(errors[0], /under 2 MB/)
})

test('the CLI prints one result per file and exits 1 when a file fails', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'check thumb '))
  try {
    const good = path.join(dir, 'good.png')
    const wrongSize = path.join(dir, 'wrong size.png')
    const missing = path.join(dir, 'missing.png')
    writeFileSync(good, pngHeader(1280, 720))
    writeFileSync(wrongSize, pngHeader(1920, 1080))

    assert.deepEqual(runCli([good]), {
      status: 0,
      results: [{ file: good, ok: true, errors: [] }],
    })

    const failed = runCli([good, wrongSize, missing])
    assert.equal(failed.status, 1)
    const summary = failed.results.map(({ file, ok }) => ({ file, ok }))
    assert.deepEqual(summary, [
      { file: good, ok: true },
      { file: wrongSize, ok: false },
      { file: missing, ok: false },
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
