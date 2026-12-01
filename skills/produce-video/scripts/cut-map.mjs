#!/usr/bin/env node
// Map times between the de-silenced video and the cut video. The cut video is
// the de-silenced video with the cut list removed by bake-cuts.mjs.
// Zero-dep (Node >=22).
//
// A cut list is [[start, end], ...] in seconds on the de-silenced timeline (the
// same file as bake-cuts.mjs --cuts-json). Overlapping cuts merge into one
// removed span. Each removed span leaves one seam (a joint) on the cut video.
//
// Usage:
//   node cut-map.mjs <cuts.json> --total <sec> --to-cut <t>
//   node cut-map.mjs <cuts.json> --total <sec> --to-source <t>
//   node cut-map.mjs <cuts.json> --total <sec> --seams
//
// --total is the length of the de-silenced video. <t> is seconds (83.2),
// MM:SS(.s) (01:23.2) or H:MM:SS(.s) (1:01:23.2).
//   --to-cut <t>     Prints { "source": t, "cut": time on the cut video }.
//                    "cut" is null when t is inside a removed span.
//   --to-source <t>  Prints { "cut": t, "source": time on the de-silenced
//                    video }. At a seam, "source" is the end of the removed
//                    span.
//   --seams          Prints [{ "index": 1, "at": 83.2, "removed": [90, 97] }].
//                    "at" is on the cut video. "removed" is on the de-silenced
//                    video.
// Bad input prints an error and exits with code 1.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { keepsFromCuts } from './bake-cuts.mjs'

// Seconds, MM:SS(.s) or H:MM:SS(.s). After a colon, minutes and seconds are
// two digits from 00 to 59.
const TIME_FORMATS = [
  /^(\d+(?:\.\d+)?)$/,
  /^(\d+):([0-5]\d(?:\.\d+)?)$/,
  /^(\d+):([0-5]\d):([0-5]\d(?:\.\d+)?)$/,
]

/**
 * Read a time from text and return it in seconds.
 * Accepts seconds (`83.2`), `MM:SS(.s)` (`01:23.2`) and `H:MM:SS(.s)`
 * (`1:01:23.2`). Throws an Error for all other text.
 *
 * @example parseTime('01:23.2') // 83.2
 * @param {string} text The time as the user wrote it.
 */
export function parseTime(text) {
  const value = String(text).trim()
  const match = TIME_FORMATS.map((format) => format.exec(value)).find(Boolean)
  if (!match) {
    throw new Error(
      `bad time "${text}": use seconds (83.2), MM:SS(.s) or H:MM:SS(.s)`,
    )
  }
  // Each part counts 60 times the part after it.
  return match.slice(1).reduce((sum, part) => sum * 60 + Number(part), 0)
}

// One pass over the keeps from keepsFromCuts (it sorts the cuts and merges the
// overlapping ones). Each keep gets "at", its start on the cut video. Each
// removed span gets "at", the seam where its two sides meet.
function cutTimeline(cuts, total) {
  const kept = keepsFromCuts(cuts, total)
  const keeps = []
  const removed = []
  let at = 0
  let cursor = 0
  for (const [start, end] of kept) {
    if (start > cursor) removed.push({ start: cursor, end: start, at })
    keeps.push({ start, end, at })
    at += end - start
    cursor = end
  }
  if (cursor < total) removed.push({ start: cursor, end: total, at })
  return { keeps, removed, duration: at }
}

function assertOnTimeline(t, end, name) {
  const isOnTimeline = Number.isFinite(t) && t >= 0 && t <= end
  if (!isOnTimeline) {
    throw new RangeError(`time ${t} is outside the ${name} (0 to ${end})`)
  }
}

/**
 * Map a time on the de-silenced video to the cut video.
 * Returns null when t is inside a removed span. Both edges of a removed span
 * map to its seam. Throws a RangeError when t is outside 0 to total.
 *
 * @example toCutTime(20, [[10, 15]], 60) // 15
 * @param {number} t Seconds on the de-silenced video.
 * @param {Array<[number, number]>} cuts The cut list, [[start, end], ...].
 * @param {number} total The length of the de-silenced video in seconds.
 */
export function toCutTime(t, cuts, total) {
  assertOnTimeline(t, total, 'de-silenced video')
  const { keeps, removed } = cutTimeline(cuts, total)
  const span = removed.find(({ start, end }) => t >= start && t <= end)
  if (span) {
    const isEdge = t === span.start || t === span.end
    return isEdge ? span.at : null
  }
  const keep = keeps.find(({ start, end }) => t >= start && t <= end)
  return keep.at + (t - keep.start)
}

/**
 * Map a time on the cut video back to the de-silenced video.
 * At a seam, the result is the end of the removed span (the first moment after
 * the joint). Throws a RangeError when t is outside the cut video.
 *
 * @example toSourceTime(10, [[10, 15]], 60) // 15
 * @param {number} t Seconds on the cut video.
 * @param {Array<[number, number]>} cuts The cut list, [[start, end], ...].
 * @param {number} total The length of the de-silenced video in seconds.
 */
export function toSourceTime(t, cuts, total) {
  const { keeps, duration } = cutTimeline(cuts, total)
  assertOnTimeline(t, duration, 'cut video')
  // A keep holds [at, at + length) on the cut video, so a seam time belongs to
  // the keep after the seam. Only the last moment of the cut video is in no
  // keep: it maps to the end of the de-silenced video.
  const keep = keeps.find(
    ({ start, end, at }) => t >= at && t < at + (end - start),
  )
  return keep ? keep.start + (t - keep.at) : total
}

/**
 * List the seams that the cuts leave on the cut video, in time order.
 * Overlapping cuts merge into one removed span, as in bake-cuts.mjs. A cut at
 * the start or at the end of the video also gives a seam.
 *
 * @example seamsFromCuts([[10, 15]], 60) // [{ index: 1, at: 10, removed: [10, 15] }]
 * @param {Array<[number, number]>} cuts The cut list, [[start, end], ...].
 * @param {number} total The length of the de-silenced video in seconds.
 * @returns Seams as `{ index, at, removed: [start, end] }`. `index` counts
 *   from 1. `at` is on the cut video. `removed` is on the de-silenced video.
 */
export function seamsFromCuts(cuts, total) {
  const { removed } = cutTimeline(cuts, total)
  return removed.map(({ start, end, at }, i) => ({
    index: i + 1,
    at,
    removed: [start, end],
  }))
}

const USAGE =
  'usage: node cut-map.mjs <cuts.json> --total <sec> (--to-source <t> | --to-cut <t> | --seams)'

function readCuts(file, total) {
  let cuts
  try {
    cuts = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`cannot read ${file}: ${e.message}`)
  }
  if (!Array.isArray(cuts)) {
    throw new Error(`${file} must hold a list of [start, end] pairs`)
  }
  for (const cut of cuts) {
    const isPair =
      Array.isArray(cut) && cut.length === 2 && cut.every(Number.isFinite)
    const isInside = isPair && cut[0] >= 0 && cut[0] < cut[1] && cut[1] <= total
    if (!isInside) {
      throw new Error(
        `bad cut ${JSON.stringify(cut)}: need [start, end] with 0 <= start < end <= ${total}`,
      )
    }
  }
  return cuts
}

function run(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      total: { type: 'string' },
      'to-source': { type: 'string' },
      'to-cut': { type: 'string' },
      seams: { type: 'boolean' },
    },
  })
  const modes = ['to-source', 'to-cut', 'seams'].filter(
    (name) => values[name] !== undefined,
  )
  const isComplete =
    positionals.length === 1 && values.total !== undefined && modes.length === 1
  if (!isComplete) throw new Error(USAGE)
  const total = parseTime(values.total)
  if (total === 0) throw new Error('--total must be more than 0')
  const cuts = readCuts(positionals[0], total)
  if (values.seams) return seamsFromCuts(cuts, total)
  if (values['to-cut'] !== undefined) {
    const source = parseTime(values['to-cut'])
    return { source, cut: toCutTime(source, cuts, total) }
  }
  const cut = parseTime(values['to-source'])
  return { cut, source: toSourceTime(cut, cuts, total) }
}

function main() {
  try {
    process.stdout.write(JSON.stringify(run(process.argv.slice(2))) + '\n')
  } catch (e) {
    console.error(`[cut-map] ${e.message}`)
    process.exitCode = 1
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
)
  main()
