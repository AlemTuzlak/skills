#!/usr/bin/env node
// Check YouTube thumbnail files before the upload. Each file must start with
// the PNG signature, be 1280x720, and be under 2 MB (2 * 1024 * 1024 bytes).
// It reads only the first 24 bytes of each file. Zero-dep (Node >=22).
//
// Usage:
//   node check-thumb.mjs <png...>
//
// It prints a JSON list with one entry per file: [{ "file", "ok", "errors" }].
// The exit code is 1 when a file fails a check or cannot be read.
import { closeSync, fstatSync, openSync, readSync } from 'node:fs'
import path from 'node:path'

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
])
// The signature (8 bytes), then the start of the IHDR chunk:
// length, type, width and height (4 bytes each).
const HEADER_BYTES = 24
const WIDTH = 1280
const HEIGHT = 720
const MAX_BYTES = 2 * 1024 * 1024

// Read the width and height from the IHDR chunk of a PNG file.
// `buffer` is the start of the file (24 bytes are enough).
// Returns { width, height }, or null when the buffer does not start with the
// PNG signature and an IHDR chunk.
export function readPngSize(buffer) {
  const isPng =
    buffer.length >= HEADER_BYTES &&
    buffer.subarray(0, 8).equals(PNG_SIGNATURE) &&
    buffer.toString('latin1', 12, 16) === 'IHDR'
  if (!isPng) return null
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

// Check one thumbnail. `buffer` is the start of the file (24 bytes or more),
// `bytes` is the size of the full file. Returns a list of errors. An empty
// list means that the thumbnail is good.
export function checkThumb({ buffer, bytes }) {
  const errors = []
  const size = readPngSize(buffer)
  if (size === null) {
    errors.push('not a PNG file')
  } else if (size.width !== WIDTH || size.height !== HEIGHT) {
    errors.push(`size is ${size.width}x${size.height}, it must be 1280x720`)
  }
  if (bytes >= MAX_BYTES) {
    const mb = (bytes / 1024 / 1024).toFixed(2)
    errors.push(`file is ${mb} MB (${bytes} bytes), it must be under 2 MB`)
  }
  return errors
}

function readHead(file) {
  const fd = openSync(file, 'r')
  try {
    const buffer = Buffer.alloc(HEADER_BYTES)
    const read = readSync(fd, buffer, 0, HEADER_BYTES, 0)
    return { buffer: buffer.subarray(0, read), bytes: fstatSync(fd).size }
  } finally {
    closeSync(fd)
  }
}

function checkFile(file) {
  try {
    const errors = checkThumb(readHead(file))
    return { file, ok: errors.length === 0, errors }
  } catch (e) {
    return { file, ok: false, errors: [`cannot read the file: ${e.message}`] }
  }
}

function main() {
  const files = process.argv.slice(2)
  if (files.length === 0) {
    console.error('usage: node check-thumb.mjs <png...>')
    process.exitCode = 1
    return
  }
  const results = files.map(checkFile)
  process.stdout.write(JSON.stringify(results, null, 2) + '\n')
  if (results.some((result) => !result.ok)) process.exitCode = 1
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
)
  main()
