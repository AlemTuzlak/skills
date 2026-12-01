#!/usr/bin/env node
// Build and check the YouTube publish package, <OUT>/publish.json (version 1).
// No dependencies: Node 22 or later. File paths in publish.json are relative
// to <OUT>.
//
// Usage:
//   node package.mjs build <OUT> [--video final.mp4] [--captions transcript.srt] [--id <id>]
//   node package.mjs check <OUT>
//
// build reads <OUT>/youtube.json and <OUT>/thumbnail-1.png to thumbnail-3.png.
// When thumbnail-N.png does not exist, it uses thumbnail-N.jpg. It writes
// <OUT>/publish.json and prints its path. The default id is the local date and
// a slug of title 1, for example 2026-12-01-what-is-an-agent-harness. When an
// input is missing, build stops with exit code 1.
//
// check reads <OUT>/publish.json and prints { "ok": true|false, "errors": [...] }.
// When there are errors, it exits with code 1.
import { readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const TITLE_MAX = 100
const DESCRIPTION_MAX = 5000
const TAGS_MAX = 500
const THUMBNAIL_WIDTH = 1280
const THUMBNAIL_HEIGHT = 720
const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024
const SLUG_MAX = 40
const ID_PATTERN = /^\d{4}-\d{2}-\d{2}-[a-z0-9-]+$/
// YouTube rejects < and > in titles, descriptions and tags.
const ANGLE_BRACKETS = /[<>]/
// The en dash (U+2013) and the em dash (U+2014) are not allowed in the copy.
const DASHES = /[\u2013\u2014]/
// An ISO 8601 date and time with a Z, +HH:MM or -HH:MM offset.
const DATE_TIME =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|([+-])(\d{2}):(\d{2}))$/
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const PNG_IHDR = [0x49, 0x48, 0x44, 0x52]
const JPEG_SOI = [0xff, 0xd8]
// DHT, JPG and DAC have codes in the SOF0-SOF15 range (0xC0 to 0xCF), but
// they are not frame headers.
const NOT_FRAME_MARKERS = new Set([0xc4, 0xc8, 0xcc])
const OPTIONS = ['--video', '--captions', '--id']
const USAGE = `Usage:
  node package.mjs build <OUT> [--video final.mp4] [--captions transcript.srt] [--id <id>]
  node package.mjs check <OUT>`

/**
 * Reads the type, the width and the height from the header of a PNG or JPEG
 * file. The result is `{ type: 'png' | 'jpeg', width, height }`, or null when
 * the bytes are not a PNG or JPEG, or when the header is cut off.
 *
 * @param {Uint8Array} buffer The bytes of the file. A Buffer works.
 */
export function imageSize(buffer) {
  if (hasBytes(buffer, 0, PNG_SIGNATURE)) return pngSize(buffer)
  if (hasBytes(buffer, 0, JPEG_SOI)) return jpegSize(buffer)
  return null
}

function hasBytes(buffer, offset, bytes) {
  return bytes.every((byte, i) => buffer[offset + i] === byte)
}

function dataView(buffer) {
  return new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
}

// The signature (8 bytes) comes first. Then the IHDR chunk has its length,
// its type, the width and the height (4 bytes each).
function pngSize(buffer) {
  const hasIhdr = buffer.length >= 24 && hasBytes(buffer, 12, PNG_IHDR)
  if (!hasIhdr) return null
  const view = dataView(buffer)
  return { type: 'png', width: view.getUint32(16), height: view.getUint32(20) }
}

// Walk the segments after SOI to the first frame header (SOF). A segment
// starts with 0xFF, a marker code and a 2-byte length. After the length, a
// SOF segment has the precision (1 byte), the height and the width (2 bytes
// each).
function jpegSize(buffer) {
  const view = dataView(buffer)
  let offset = JPEG_SOI.length
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) return null
    const marker = buffer[offset + 1]
    if (marker === 0xff) {
      // A fill byte. The marker code comes after it.
      offset += 1
      continue
    }
    if (isScanOrEnd(marker)) return null
    if (hasNoLength(marker)) {
      offset += 2
      continue
    }
    if (isFrameMarker(marker)) {
      if (offset + 9 > buffer.length) return null
      return {
        type: 'jpeg',
        width: view.getUint16(offset + 7),
        height: view.getUint16(offset + 5),
      }
    }
    const length = view.getUint16(offset + 2)
    if (length < 2) return null
    offset += 2 + length
  }
  return null
}

// SOS starts the image data and EOI ends the file. The frame header comes
// before both, so after them there is no size to read.
function isScanOrEnd(marker) {
  return marker === 0xda || marker === 0xd9
}

// TEM, RST0-RST7 and SOI have no length field.
function hasNoLength(marker) {
  return marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)
}

function isFrameMarker(marker) {
  return marker >= 0xc0 && marker <= 0xcf && !NOT_FRAME_MARKERS.has(marker)
}

// Count characters as code points, so an emoji counts as 1.
function chars(text) {
  return [...text].length
}

/**
 * Counts the characters of a tag list the way the YouTube tags box does: the
 * characters of each tag, 2 more for each tag with a space (YouTube puts that
 * tag in quotes), and 1 for each comma between tags. An emoji counts as 1.
 *
 * @param {string[]} tags The tags, for example `['agent harness', 'ai']`.
 */
export function tagsLength(tags) {
  const characters = tags.reduce((sum, tag) => sum + chars(tag), 0)
  const quotes = 2 * tags.filter((tag) => tag.includes(' ')).length
  const commas = Math.max(tags.length - 1, 0)
  return characters + quotes + commas
}

/**
 * Checks a publish.json package. The result is a list of errors in plain
 * English. An empty list means that the package is valid.
 *
 * The caller gives the file access, so a test needs no real files:
 *
 * - `fileExists(rel)`: true when the file exists. `rel` is relative to <OUT>.
 * - `imageSize(rel)`: `{ width, height, bytes }` of a PNG or JPEG file, or
 *   null for any other file type.
 * - `now`: the current time for the publishAt check. The default is
 *   `new Date()`.
 *
 * @param {object} pkg The parsed publish.json.
 * @param {object} access `{ fileExists, imageSize, now }` as above.
 */
export function validatePackage(
  pkg,
  { fileExists, imageSize: readImage, now = new Date() },
) {
  if (!isObject(pkg)) return ['publish.json must hold a JSON object']
  const errors = []
  if (pkg.version !== 1) {
    errors.push(`version must be 1 (found ${show(pkg.version)})`)
  }
  const hasValidId = typeof pkg.id === 'string' && ID_PATTERN.test(pkg.id)
  if (!hasValidId) {
    errors.push(
      `id ${show(pkg.id)} must look like YYYY-MM-DD-slug (lowercase letters, digits and "-" only)`,
    )
  }
  errors.push(
    ...fileErrors('video file', pkg.video, '.mp4', fileExists),
    ...fileErrors('captions file', pkg.captions?.file, '.srt', fileExists),
    ...pairsErrors(pkg.pairs, { fileExists, readImage }),
    ...descriptionErrors(pkg.description),
    ...tagsErrors(pkg.tags),
  )
  errors.push(...adSuitabilityErrors(pkg.monetization?.adSuitability))
  errors.push(...publishAtErrors(pkg.publishAt, now))
  return errors
}

function fileErrors(label, file, extension, fileExists) {
  if (typeof file !== 'string') {
    return [`${label} must be an ${extension} file (found ${show(file)})`]
  }
  const errors = []
  if (!file.toLowerCase().endsWith(extension)) {
    errors.push(`${label} ${show(file)} must be an ${extension} file`)
  }
  if (!fileExists(file)) errors.push(`${label} ${show(file)} is missing`)
  return errors
}

function pairsErrors(pairs, files) {
  if (!Array.isArray(pairs)) {
    return ['pairs must be a list of 3 title and thumbnail pairs']
  }
  const errors = []
  if (pairs.length !== 3) {
    errors.push(`pairs must have exactly 3 entries (found ${pairs.length})`)
  }
  const titles = pairs.map((pair) => pair?.title)
  pairs.forEach((pair, i) => {
    errors.push(
      ...titleErrors(titles, i),
      ...thumbnailErrors(pair?.thumbnail, i + 1, files),
    )
  })
  return errors
}

function titleErrors(titles, i) {
  const title = titles[i]
  const label = `title ${i + 1}`
  const isEmpty = typeof title !== 'string' || title.trim() === ''
  if (isEmpty) return [`${label} is empty`]
  const errors = []
  const count = chars(title)
  if (count > TITLE_MAX) {
    errors.push(`${label} has ${count} characters (maximum ${TITLE_MAX})`)
  }
  const first = titles.indexOf(title)
  if (first < i) errors.push(`${label} is the same as title ${first + 1}`)
  return [...errors, ...textErrors(label, title)]
}

function thumbnailErrors(file, n, { fileExists, readImage }) {
  if (typeof file !== 'string') return [`thumbnail ${n} has no file name`]
  const label = `thumbnail ${n} ${show(file)}`
  if (!fileExists(file)) return [`${label} is missing`]
  const image = readImage(file)
  if (!image) return [`${label} is not a PNG or JPEG image`]
  const errors = []
  const hasThumbnailSize =
    image.width === THUMBNAIL_WIDTH && image.height === THUMBNAIL_HEIGHT
  if (!hasThumbnailSize) {
    errors.push(
      `${label} is ${image.width}x${image.height} (it must be ${THUMBNAIL_WIDTH}x${THUMBNAIL_HEIGHT})`,
    )
  }
  if (image.bytes >= THUMBNAIL_MAX_BYTES) {
    const megabytes = (image.bytes / 1024 / 1024).toFixed(2)
    errors.push(`${label} is ${megabytes} MB (it must be less than 2 MB)`)
  }
  return errors
}

function descriptionErrors(description) {
  if (typeof description !== 'string') return ['description must be text']
  const count = chars(description)
  const errors =
    count > DESCRIPTION_MAX
      ? [`description has ${count} characters (maximum ${DESCRIPTION_MAX})`]
      : []
  return [...errors, ...textErrors('description', description)]
}

function tagsErrors(tags) {
  const isTextList =
    Array.isArray(tags) && tags.every((tag) => typeof tag === 'string')
  if (!isTextList) return ['tags must be a list of text']
  const total = tagsLength(tags)
  const errors =
    total > TAGS_MAX
      ? [
          `tags have ${total} characters in total (maximum ${TAGS_MAX}, with quotes and commas)`,
        ]
      : []
  const charErrors = tags.flatMap((tag) => textErrors(`tag ${show(tag)}`, tag))
  return [...errors, ...charErrors]
}

// Characters that YouTube or the house style does not allow.
function textErrors(label, text) {
  const errors = []
  if (ANGLE_BRACKETS.test(text)) {
    errors.push(`${label} has a "<" or ">" (YouTube rejects them)`)
  }
  if (DASHES.test(text)) {
    errors.push(
      `${label} has an em dash or an en dash (use a hyphen, a comma or a colon)`,
    )
  }
  return errors
}

// The agent drafts these answers from the transcript before the review.
// Each wrong field gets its own message, so the agent knows what to fix.
function adSuitabilityErrors(value) {
  const label = 'monetization.adSuitability'
  if (value === null || value === undefined) {
    return [
      `${label} is not filled in (it needs noneOfTheAbove, categories and notes)`,
    ]
  }
  if (!isObject(value)) {
    return [
      `${label} must be an object with noneOfTheAbove, categories and notes, not ${show(value)}`,
    ]
  }
  const errors = []
  if (typeof value.noneOfTheAbove !== 'boolean') {
    errors.push(
      `${label}.noneOfTheAbove must be true or false, not ${show(value.noneOfTheAbove)}`,
    )
  }
  if (!Array.isArray(value.categories)) {
    errors.push(
      `${label}.categories must be a list (use [] when there is no finding), not ${show(value.categories)}`,
    )
  }
  if (typeof value.notes !== 'string') {
    errors.push(`${label}.notes must be text, not ${show(value.notes)}`)
  }
  return errors
}

function publishAtErrors(publishAt, now) {
  if (publishAt === 'now') return []
  const match = typeof publishAt === 'string' ? DATE_TIME.exec(publishAt) : null
  if (match === null) {
    return [
      `publishAt must be "now" or an ISO 8601 date and time with an offset, for example "2026-12-03T17:00:00+01:00" (found ${show(publishAt)})`,
    ]
  }
  const time = timeOf(publishAt, match)
  if (time === null) {
    return [`publishAt ${show(publishAt)} is not a real date and time`]
  }
  if (time <= now.getTime()) {
    return [`publishAt ${show(publishAt)} is not in the future`]
  }
  return []
}

// Date.parse moves a day that does not exist into the next month
// (2027-02-30 becomes March 2). So the parsed time must give back the same
// local date and time. The result is the time in milliseconds, or null.
function timeOf(text, match) {
  const time = Date.parse(text)
  if (!Number.isFinite(time)) return null
  const [, local, sign, hours = '0', minutes = '0'] = match
  const zoneMinutes = Number(hours) * 60 + Number(minutes)
  const offset = sign === '-' ? -zoneMinutes : zoneMinutes
  const back = new Date(time + offset * 60_000).toISOString().slice(0, 16)
  return back === local ? time : null
}

// Show a value in an error message. Text gets quotes.
function show(value) {
  return JSON.stringify(value)
}

// True for a plain JSON object (not null, not an array). handoff.mjs uses it too.
export function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Builds publish.json (version 1) from the youtube-copy output and the file
 * names. Title N (`copy.titles[N - 1].text`) pairs with thumbnail N. The
 * other fields get the defaults of the flow. `adSuitability` stays null: the
 * agent fills it in before the review.
 *
 * @param {object} input
 * @param {object} input.copy The parsed youtube.json: `titles` (3 entries with `text`), `description`, `tags`.
 * @param {string} input.id The package id, `YYYY-MM-DD-<slug>`.
 * @param {string} input.video The video file, relative to <OUT>.
 * @param {string} input.captions The captions file (.srt), relative to <OUT>.
 * @param {string[]} input.thumbnails The 3 thumbnail files in title order, relative to <OUT>.
 */
export function buildPackage({ copy, id, video, captions, thumbnails }) {
  return {
    version: 1,
    id,
    video,
    captions: { file: captions, language: 'en' },
    pairs: thumbnails.map((thumbnail, i) => ({
      title: copy.titles[i].text,
      thumbnail,
    })),
    description: copy.description,
    tags: copy.tags,
    madeForKids: false,
    alteredContent: false,
    paidPromotion: false,
    categoryAndLanguage: 'copy-from-newest-long-video',
    monetization: {
      enabled: true,
      midRolls: 'youtube-places',
      adSuitability: null,
    },
    endScreen: 'import-from-newest-long-video',
    cards: 'none',
    publishAt: 'now',
  }
}

/**
 * Makes the default package id: the local date of `now`, a hyphen, and a slug
 * of the title. The slug has only a-z, 0-9 and "-", 40 characters or less,
 * with no "-" at the start or the end. The result is null when the title has
 * no letters or digits.
 *
 * @param {string} title Title 1, for example `What Is an Agent Harness?`.
 * @param {Date} now The date for the id.
 */
export function defaultId(title, now) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-/, '')
    .slice(0, SLUG_MAX)
    .replace(/-$/, '')
  if (slug === '') return null
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-')
  return `${date}-${slug}`
}

function parseArgs(argv) {
  const o = { video: 'final.mp4', captions: 'transcript.srt', positional: [] }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    const isOption = OPTIONS.includes(arg)
    const hasValue = argv[i + 1] !== undefined
    if (isOption && hasValue) o[arg.slice(2)] = argv[++i]
    else if (isOption) o.problem = `${arg} needs a value`
    else if (arg.startsWith('--')) o.problem = `unknown option ${arg}`
    else o.positional.push(arg)
  }
  return o
}

function fail(message) {
  console.error(`[package] ${message}`)
  process.exit(1)
}

// Parse JSON text. A UTF-8 BOM at the start is dropped (PowerShell writes one).
function parseJson(text) {
  try {
    return { value: JSON.parse(text.replace(/^\uFEFF/, '')) }
  } catch (error) {
    return { error: error.message }
  }
}

function isFile(file) {
  try {
    return statSync(file).isFile()
  } catch {
    return false
  }
}

// thumbnail-N.png, or thumbnail-N.jpg when the PNG does not exist.
function findThumbnail(out, n) {
  const names = [`thumbnail-${n}.png`, `thumbnail-${n}.jpg`]
  return names.find((name) => isFile(path.join(out, name)))
}

function build(out, { video, captions, id }) {
  const copyFile = path.join(out, 'youtube.json')
  const thumbnails = [1, 2, 3].map((n) => findThumbnail(out, n))
  const missing = []
  if (!isFile(copyFile)) missing.push('youtube.json')
  thumbnails.forEach((file, i) => {
    if (file === undefined) missing.push(`thumbnail-${i + 1}.png (or .jpg)`)
  })
  const media = [video, captions]
  for (const file of media) {
    if (!isFile(path.resolve(out, file))) missing.push(file)
  }
  if (missing.length > 0) {
    fail(`missing input in ${out}: ${missing.join(', ')}`)
  }

  const parsed = parseJson(readFileSync(copyFile, 'utf8'))
  if (parsed.error !== undefined) {
    fail(`youtube.json is not valid JSON: ${parsed.error}`)
  }
  const copy = parsed.value
  const titles = copy?.titles
  const hasThreeTitles =
    Array.isArray(titles) &&
    titles.length === 3 &&
    titles.every((title) => typeof title?.text === 'string')
  if (!hasThreeTitles) {
    fail('youtube.json must have 3 titles, each with a "text"')
  }
  const packageId = id ?? defaultId(titles[0].text, new Date())
  if (packageId === null) {
    fail(
      'title 1 has no letters or digits for the id. Give an id with --id <YYYY-MM-DD-slug>.',
    )
  }
  const pkg = buildPackage({ copy, id: packageId, video, captions, thumbnails })
  const file = path.resolve(out, 'publish.json')
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`)
  console.log(file)
}

// File access for validatePackage. Paths in publish.json are relative to <OUT>.
export function folderAccess(out) {
  return {
    fileExists: (rel) => isFile(path.resolve(out, rel)),
    imageSize: (rel) => {
      const buffer = readFileSync(path.resolve(out, rel))
      const size = imageSize(buffer)
      if (size === null) return null
      return { width: size.width, height: size.height, bytes: buffer.length }
    },
  }
}

/**
 * Read <OUT>/publish.json and check it against the files in <OUT>.
 * `pkg` is null when the file is missing or is not valid JSON.
 * review.mjs and handoff.mjs use this, so all three scripts check the same way.
 *
 * @param {string} out The output folder.
 * @returns {{ pkg: object | null, errors: string[] }}
 */
export function loadPackage(out) {
  const file = path.join(out, 'publish.json')
  if (!isFile(file)) {
    return { pkg: null, errors: [`publish.json is missing in ${out}`] }
  }
  const parsed = parseJson(readFileSync(file, 'utf8'))
  if (parsed.error !== undefined) {
    return {
      pkg: null,
      errors: [`publish.json is not valid JSON: ${parsed.error}`],
    }
  }
  const pkg = parsed.value
  return { pkg, errors: validatePackage(pkg, folderAccess(out)) }
}

function check(out) {
  const { errors } = loadPackage(out)
  console.log(JSON.stringify({ ok: errors.length === 0, errors }, null, 2))
  if (errors.length > 0) process.exitCode = 1
}

function main() {
  const o = parseArgs(process.argv.slice(2))
  const [command, out, extra] = o.positional
  if (o.problem !== undefined) fail(`${o.problem}\n${USAGE}`)
  const hasFolder = out !== undefined && extra === undefined
  if (!hasFolder) fail(`give a command and one output folder\n${USAGE}`)
  switch (command) {
    case 'build':
      return build(out, o)
    case 'check':
      return check(out)
    default:
      return fail(`unknown command ${show(command)}\n${USAGE}`)
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
)
  main()
