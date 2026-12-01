#!/usr/bin/env node
// Write the cut review: a HyperFrames composition with the cut video and one
// numbered marker per seam and per suggestion. Zero-dep (Node >=22).
//
// Usage:
//   node build-cut-review.mjs <review.json> --project <dir> --video <file-name> --duration <sec>
//
// review.json (all times are seconds on the cut video, and each "n" is unique
// over seams and suggestions, in time order):
//   {
//     "seams": [{ "n": 1, "at": 83.2, "removedText": "...", "why": "..." }],
//     "suggestions": [{ "n": 4, "kind": "ramp", "start": 120, "end": 131.5,
//                       "text": "...", "why": "...", "factor": 1.5 }]
//   }
// "kind" is "ramp" (a slow part, with a speed-up "factor") or "check" (an
// unsure spot). --video is the video file name in <dir>. --duration is the
// length of the cut video. The script writes <dir>/index.html and prints
// { "ok": true, "markers": <count> }. Bad input prints an error and exits with
// code 1.
//
// Marker looks:
//   seam   Red "#N CUT" panel from 3 s before to 3 s after the joint, with a
//          tick at the joint and the removed words.
//   ramp   Amber "#N SPEED UP 1.5x" panel over the slow part.
//   check  Blue "#N CHECK" panel over the unsure spot.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'

const SEAM_SIDE = 3 // seconds before and after a joint
const LEAD_IN = 1.5 // seconds before a suggestion
const LEAD_OUT = 0.6 // seconds after a suggestion
const KINDS = ['ramp', 'check']

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// MM:SS.s, for example 01:23.2. It rounds to tenths first, so 59.96 gives
// 01:00.0 (not 00:60.0).
function mmss(t) {
  const tenths = Math.round(t * 10)
  const minutes = Math.floor(tenths / 600)
  const seconds = ((tenths % 600) / 10).toFixed(1).padStart(4, '0')
  return `${String(minutes).padStart(2, '0')}:${seconds}`
}

// A time in whole hundredths of a second, as in data-start="80.20".
const hundredths = (t) => Math.round(t * 100) / 100

// Where a marker shows on the cut video. A seam shows from 3 s before to 3 s
// after the joint. A suggestion shows from 1.5 s before its span to 0.6 s after
// it. Each window stays inside [0, duration], also after rounding. The fill bar
// runs over the full window of a seam, or over the span of a suggestion.
function windowOf(marker, duration) {
  const last = Math.floor(duration * 100) / 100
  if (marker.kind === 'seam') {
    const at = hundredths(marker.at)
    const start = Math.max(0, hundredths(at - SEAM_SIDE))
    const end = Math.min(last, hundredths(at + SEAM_SIDE))
    const joint = Math.min(at, end)
    return { start, end, fillFrom: start, fillTo: end, joint }
  }
  const start = Math.max(0, hundredths(marker.start - LEAD_IN))
  const end = Math.min(last, hundredths(marker.end + LEAD_OUT))
  const fillFrom = Math.max(start, hundredths(marker.start))
  const fillTo = Math.min(end, hundredths(marker.end))
  return { start, end, fillFrom, fillTo }
}

const spanTime = ({ start, end }) =>
  `${mmss(start)} to ${mmss(end)}, ${(end - start).toFixed(1)} s`

// What a marker says. A seam shows the removed words and a tick at the joint
// (tick is the place of the joint in the window, from 0 to 1). A suggestion
// shows its words and its span.
function contentOf(marker, slot) {
  switch (marker.kind) {
    case 'seam':
      return {
        badge: `#${marker.n} CUT`,
        time: `joint at ${mmss(marker.at)}`,
        words: marker.removedText,
        tick: (slot.joint - slot.start) / (slot.end - slot.start),
      }
    case 'ramp':
      return {
        badge: `#${marker.n} SPEED UP ${marker.factor}x`,
        time: spanTime(marker),
        words: marker.text,
        tick: null,
      }
    case 'check':
      return {
        badge: `#${marker.n} CHECK`,
        time: spanTime(marker),
        words: marker.text,
        tick: null,
      }
    default:
      throw new Error(`unknown marker kind "${marker.kind}"`)
  }
}

function markerHtml(marker, slot) {
  const { badge, time, words, tick } = contentOf(marker, slot)
  const tickHtml =
    tick === null
      ? ''
      : `<div class="tick" style="left: ${(tick * 100).toFixed(1)}%"></div>`
  return `      <div id="marker-${marker.n}" class="clip marker ${marker.kind}" data-start="${slot.start.toFixed(2)}" data-duration="${(slot.end - slot.start).toFixed(2)}" data-track-index="1">
        <div class="frame"></div>
        <div class="panel">
          <div class="hd">
            <span class="badge">${esc(badge)}</span>
            <span class="time">${esc(time)}</span>
          </div>
          <div class="excerpt">"${esc(words)}"</div>
          <div class="why">${esc(marker.why)}</div>
          <div class="bar"><div class="fill" id="fill-${marker.n}"></div>${tickHtml}</div>
        </div>
      </div>`
}

// The progress bar fills over the span of a suggestion, or over the full
// window of a seam.
const fillTween = (marker, slot) =>
  `      tl.fromTo('#fill-${marker.n}', { scaleX: 0 }, { scaleX: 1, duration: ${(slot.fillTo - slot.fillFrom).toFixed(2)}, ease: 'none' }, ${slot.fillFrom.toFixed(2)})`

// The first problem with one marker, or null.
function problemOf(marker, duration) {
  const isTime = (t) => Number.isFinite(t) && t >= 0 && t <= duration
  const isText = (s) => typeof s === 'string'
  if (!Number.isInteger(marker.n) || marker.n < 1) {
    return '"n" must be a whole number of 1 or more'
  }
  if (!isText(marker.why)) return '"why" must be text'
  if (marker.kind === 'seam') {
    if (!isTime(marker.at)) return `"at" must be inside 0 to ${duration}`
    return isText(marker.removedText) ? null : '"removedText" must be text'
  }
  if (!KINDS.includes(marker.kind)) return '"kind" must be "ramp" or "check"'
  const isSpan =
    isTime(marker.start) && isTime(marker.end) && marker.start < marker.end
  if (!isSpan) {
    return `"start" and "end" must be inside 0 to ${duration}, with "start" before "end"`
  }
  if (!isText(marker.text)) return '"text" must be text'
  const isSpeedUp = Number.isFinite(marker.factor) && marker.factor > 1
  if (marker.kind === 'ramp' && !isSpeedUp) {
    return 'a ramp needs a "factor" of more than 1'
  }
  return null
}

function checkMarkers(markers, duration) {
  if (!(Number.isFinite(duration) && duration > 0)) {
    throw new Error(`duration must be seconds more than 0, not ${duration}`)
  }
  const used = new Set()
  for (const marker of markers) {
    const problem = problemOf(marker, duration)
    if (problem) throw new Error(`marker #${marker.n}: ${problem}`)
    if (used.has(marker.n)) {
      throw new Error(`marker #${marker.n}: the number is used twice`)
    }
    used.add(marker.n)
  }
}

/**
 * Build the cut review page (index.html): a HyperFrames composition with the
 * cut video as the base track and one marker per seam and per suggestion. All
 * times are seconds on the cut video. All text is HTML-escaped. Throws an Error
 * when the review is not valid, for example when a marker number is used twice
 * or a time is outside 0 to duration.
 *
 * @example
 * reviewHtml({
 *   seams: [{ n: 1, at: 83.2, removedText: 'so the, so the', why: 'Restart.' }],
 *   suggestions: [],
 *   videoName: 'final_cut.mp4',
 *   duration: 612.4,
 * })
 * @param {object} review
 * @param {object[]} review.seams `{ n, at, removedText, why }` per joint.
 * @param {object[]} review.suggestions `{ n, kind, start, end, text, why,
 *   factor }` per suggestion. `kind` is 'ramp' or 'check'. A ramp needs a
 *   `factor` of more than 1.
 * @param {string} review.videoName The video file, next to index.html.
 * @param {number} review.duration The length of the cut video in seconds.
 */
export function reviewHtml({ seams, suggestions, videoName, duration }) {
  if (!Array.isArray(seams) || !Array.isArray(suggestions)) {
    throw new Error('the review needs a "seams" list and a "suggestions" list')
  }
  const markers = [
    ...seams.map((seam) => ({ ...seam, kind: 'seam' })),
    ...suggestions,
  ].sort((a, b) => a.n - b.n)
  checkMarkers(markers, duration)
  const slots = markers.map((marker) => windowOf(marker, duration))
  const clips = markers.map((marker, i) => markerHtml(marker, slots[i]))
  const tweens = markers.map((marker, i) => fillTween(marker, slots[i]))
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1920, height=1080" />
    <title>Cut review</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <style>
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: #000; }
      body { font-family: "Inter", sans-serif; }
      .marker { position: absolute; inset: 0; z-index: 5; }
      .frame { position: absolute; inset: 0; border: 8px solid var(--c); }
      .seam { --c: #EF4444; }
      .ramp { --c: #F59E0B; }
      .check { --c: #38BDF8; }
      .panel {
        position: absolute; left: 48px; bottom: 48px; width: 1080px;
        background: rgba(8, 10, 14, 0.94);
        border: 3px solid var(--c); border-radius: 14px;
        padding: 20px 26px 18px; box-shadow: 0 18px 50px rgba(0, 0, 0, 0.55);
      }
      .hd { display: flex; align-items: center; gap: 16px; margin-bottom: 12px; }
      .badge {
        display: block; padding: 0 16px; height: 46px; line-height: 46px;
        background: var(--c); color: #08090c; font-weight: 900; font-size: 26px; border-radius: 8px;
      }
      .time { color: #CBD5E1; font-size: 24px; font-family: "JetBrains Mono", monospace; }
      .excerpt { color: #FFFFFF; font-size: 30px; line-height: 1.32; font-weight: 700; }
      .seam .excerpt { text-decoration: line-through; text-decoration-color: #EF4444; text-decoration-thickness: 3px; }
      .why { color: #CBD5E1; font-size: 24px; line-height: 1.35; margin-top: 8px; }
      .bar { position: relative; margin-top: 14px; height: 8px; background: rgba(255, 255, 255, 0.15); border-radius: 4px; overflow: hidden; }
      .seam .bar { overflow: visible; }
      .fill { height: 100%; background: var(--c); transform-origin: 0 50%; }
      .tick { position: absolute; top: -4px; width: 4px; height: 16px; margin-left: -2px; background: #FFFFFF; border-radius: 2px; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${duration}" data-width="1920" data-height="1080">
      <video id="a-roll" class="clip" src="${esc(videoName)}" playsinline data-has-audio="true" data-start="0" data-duration="${duration}" data-track-index="0" style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover"></video>
${clips.join('\n')}
    </div>
    <script>
      const tl = gsap.timeline({ paused: true })
${tweens.join('\n')}
      window.__timelines['main'] = tl
    </script>
  </body>
</html>
`
}

const USAGE =
  'usage: node build-cut-review.mjs <review.json> --project <dir> --video <file-name> --duration <sec>'

function run(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      project: { type: 'string' },
      video: { type: 'string' },
      duration: { type: 'string' },
    },
  })
  const isComplete =
    positionals.length === 1 &&
    Boolean(values.project) &&
    Boolean(values.video) &&
    values.duration !== undefined
  if (!isComplete) throw new Error(USAGE)
  const file = positionals[0]
  let review
  try {
    review = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new Error(`cannot read ${file}: ${e.message}`)
  }
  const html = reviewHtml({
    seams: review?.seams,
    suggestions: review?.suggestions,
    videoName: values.video,
    duration: Number(values.duration),
  })
  writeFileSync(path.join(values.project, 'index.html'), html)
  return { ok: true, markers: review.seams.length + review.suggestions.length }
}

function main() {
  try {
    process.stdout.write(JSON.stringify(run(process.argv.slice(2))) + '\n')
  } catch (e) {
    console.error(`[build-cut-review] ${e.message}`)
    process.exitCode = 1
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
)
  main()
