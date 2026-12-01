#!/usr/bin/env node
// Write the review page of the YouTube publish package, <OUT>/review.html,
// from <OUT>/publish.json. No dependencies: Node 22 or later.
//
// Usage:
//   node review.mjs <OUT>
//
// The page shows everything that goes to YouTube. The user reads it, then
// says "publish" in the chat or asks for changes. The script checks the
// package with loadPackage from package.mjs, writes the page and prints the
// absolute path of review.html.
//
// When the package has errors, the page shows them in a box at the top. The
// script still writes the page and exits with code 0, so the user sees what to
// fix. When publish.json is missing or is not valid JSON, the script writes no
// page, prints the error and exits with code 1.
//
// File paths in publish.json are relative to <OUT>, and review.html is in
// <OUT>. So the page uses relative paths for the video and the thumbnails.
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { loadPackage, tagsLength } from './package.mjs'

const TITLE_MAX = 100
const DESCRIPTION_MAX = 5000
const TAGS_MAX = 500
// A chapter line in the description: MM:SS or H:MM:SS, a hyphen and the
// title. For example "00:00 - Intro" or "1:02:03 - Questions".
const CHAPTER_LINE = /^((?:\d{1,2}:)?\d{1,2}:\d{2})\s+-\s+(.+)$/
// An ISO 8601 date and time with a Z, +HH:MM or -HH:MM offset. The groups are
// the year, the month, the day, the hours, the minutes and the offset.
const DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/
const WEEKDAY = new Intl.DateTimeFormat('en', {
  weekday: 'long',
  timeZone: 'UTC',
})
const MONTH = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' })
const HTML_ESCAPES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
// Plain words for the fixed values of publish.json. Any other value shows as
// it is in the file, so the page never hides a change.
const NO_WORDS = new Map()
const YES_NO = new Map([
  [true, 'Yes'],
  [false, 'No'],
])
const ON_OFF = new Map([
  [true, 'On'],
  [false, 'Off'],
])
const MID_ROLLS = new Map([['youtube-places', 'On. YouTube places them.']])
const END_SCREENS = new Map([
  [
    'import-from-newest-long-video',
    'Imported from your newest long video (not a Short). If that video has no end screen, Grok Bot uses the video before it.',
  ],
])
const CARDS = new Map([['none', 'None']])
const CATEGORY_AND_LANGUAGE = new Map([
  ['copy-from-newest-long-video', 'Same as your newest long video'],
])
// The steps after "publish", as HTML.
const AFTER_PUBLISH = [
  'The agent copies the package to your OneDrive folder and sends Grok Bot a message.',
  'Grok Bot uploads the video as private.',
  'Grok Bot applies every setting on this page.',
  'Grok Bot starts the A/B test (Test &amp; compare) with the title and thumbnail pairs.',
  'Grok Bot publishes the video now, or schedules it for the publish time.',
  'Grok Bot deletes the package folder from OneDrive.',
  'Grok Bot reports in its chat: the video link and each setting with "ok" or "failed".',
]
const USAGE = 'Usage: node review.mjs <OUT>'
// Light and dark colors. Text has a contrast of 7:1 or more on its
// background. The status box borders and the focus ring have 3:1 or more.
const STYLE = `:root {
  color-scheme: light dark;
  --bg: #f4f4f2;
  --card: #ffffff;
  --text: #1d1d1f;
  --muted: #52525b;
  --line: #d4d4d8;
  --chip: #f0f0f3;
  --focus: #1d4ed8;
  --bad-bg: #fdeeec;
  --bad-line: #b42318;
  --bad-text: #8a1c12;
  --good-bg: #ecf6ef;
  --good-line: #1e7a46;
  --good-text: #14532d;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #111113;
    --card: #1b1b1f;
    --text: #ededf0;
    --muted: #b4b4bc;
    --line: #3f3f46;
    --chip: #27272c;
    --focus: #8ab4ff;
    --bad-bg: #3a1714;
    --bad-line: #f0897b;
    --bad-text: #ffcfc8;
    --good-bg: #122d1d;
    --good-line: #5fcf91;
    --good-text: #c6f0d5;
  }
}
* {
  box-sizing: border-box;
}
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
header,
main {
  max-width: 60rem;
  margin: 0 auto;
  padding: 0 1rem;
}
header {
  padding-top: 1.5rem;
}
main {
  padding-bottom: 3rem;
}
h1 {
  font-size: clamp(1.5rem, 1.2rem + 1.5vw, 2rem);
  line-height: 1.2;
  margin: 0 0 0.5rem;
}
h2 {
  font-size: 1.25rem;
  line-height: 1.3;
  margin: 0 0 0.75rem;
}
h3 {
  font-size: 1rem;
  margin: 0 0 0.5rem;
}
p,
ul,
ol,
dl {
  margin: 0 0 0.75rem;
}
section {
  margin: 1rem 0;
  padding: 1rem 1.25rem;
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 0.75rem;
}
section > :last-child {
  margin-bottom: 0;
}
.status {
  border-width: 2px 2px 2px 0.5rem;
}
.bad {
  background: var(--bad-bg);
  border-color: var(--bad-line);
}
.bad h2 {
  color: var(--bad-text);
}
.good {
  background: var(--good-bg);
  border-color: var(--good-line);
}
.good h2 {
  color: var(--good-text);
}
code,
.time {
  font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace;
  font-size: 0.95em;
  font-variant-numeric: tabular-nums;
}
video {
  display: block;
  width: 100%;
  max-height: 75vh;
  margin: 0 0 0.75rem;
  background: #000;
  border-radius: 0.5rem;
}
.pairs,
.tags,
.chapters {
  padding: 0;
  list-style: none;
}
.pairs {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(15rem, 100%), 1fr));
  gap: 1rem;
}
.pairs img {
  display: block;
  width: 100%;
  height: auto;
  margin: 0 0 0.5rem;
  border: 1px solid var(--line);
  border-radius: 0.5rem;
}
.pairs p {
  margin: 0 0 0.25rem;
}
.pair-title {
  font-weight: 600;
}
.count {
  color: var(--muted);
  font-size: 0.875rem;
}
.description {
  padding: 0.75rem 1rem;
  background: var(--bg);
  border-radius: 0.5rem;
  white-space: pre-wrap;
}
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.tags li {
  padding: 0.125rem 0.75rem;
  background: var(--chip);
  border: 1px solid var(--line);
  border-radius: 1rem;
}
.chapters li {
  margin: 0 0 0.25rem;
}
.facts dt {
  font-weight: 600;
}
.facts dd {
  margin: 0 0 0.75rem;
}
.facts dd:last-child {
  margin-bottom: 0;
}
.facts ul {
  margin: 0;
  padding-left: 1.25rem;
}
.notes {
  white-space: pre-line;
}
.skip-link {
  position: absolute;
  top: -10rem;
  left: 1rem;
  padding: 0.5rem 1rem;
  background: var(--card);
  color: var(--text);
  border: 2px solid var(--focus);
  border-radius: 0.5rem;
}
.skip-link:focus {
  top: 1rem;
}
:focus-visible {
  outline: 3px solid var(--focus);
  outline-offset: 2px;
}`

// Escape text for HTML, in an element and in a quoted attribute.
function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])
}

// The text of a value from publish.json. When the package has errors, a field
// can be missing or have the wrong type. A missing field gives '', and any
// other value shows as JSON.
function textOf(value) {
  if (typeof value === 'string') return value
  return value === undefined || value === null ? '' : JSON.stringify(value)
}

// The words for a value, as HTML: the plain words of a fixed value, else the
// value as it is in the file, or "Not set" when it is missing.
function wordsFor(value, words = NO_WORDS) {
  const text = words.has(value) ? words.get(value) : textOf(value) || 'Not set'
  return escapeHtml(text)
}

function listOf(value) {
  return Array.isArray(value) ? value : []
}

// For example "12 of 100 characters". An emoji counts as 1 character.
function countOf(text, max) {
  return `${[...text].length} of ${max} characters`
}

function errorCount(count) {
  return count === 1 ? '1 error' : `${count} errors`
}

// A relative URL for a file in <OUT>. Each part of the path is
// percent-encoded, so a space, a "#" or a "?" stays part of the file name.
function fileUrl(file) {
  return file.split(/[\\/]/).map(encodeURIComponent).join('/')
}

// A section with its h2. Only the status box has a class.
function section(id, heading, body, className) {
  const classAttribute = className === undefined ? '' : ` class="${className}"`
  return `<section${classAttribute} aria-labelledby="${id}-heading">
<h2 id="${id}-heading">${heading}</h2>
${body}
</section>`
}

// Rows of names and values. Each value is HTML.
function facts(rows) {
  const items = rows.map(
    ([name, value]) => `<dt>${name}</dt>\n<dd>${value}</dd>`,
  )
  return `<dl class="facts">\n${items.join('\n')}\n</dl>`
}

function statusSection(errors) {
  if (errors.length === 0) {
    const body =
      '<p>The package has no errors. Check each part below. If it is correct, say "publish" in the chat. If you want a change, ask for it in the chat.</p>'
    return section('status', 'Ready to publish', body, 'status good')
  }
  const items = errors.map((error) => `<li>${escapeHtml(error)}</li>`)
  const body = `<p>The package has ${errorCount(errors.length)}. Ask for the fixes in the chat. You can publish only when the package has no errors.</p>
<ul>
${items.join('\n')}
</ul>`
  const heading = 'Fix these errors before you publish'
  return section('status', heading, body, 'status bad')
}

function videoSection(video) {
  if (video === '') {
    return section('video', 'Video', '<p>The package has no video file.</p>')
  }
  const name = escapeHtml(video)
  const body = `<video controls preload="metadata" src="${escapeHtml(fileUrl(video))}">Your browser cannot play this video. The file is ${name}.</video>
<p>File: <code>${name}</code></p>`
  return section('video', 'Video', body)
}

// One title and thumbnail pair. Title N goes with thumbnail N.
function pairHtml(pair, index) {
  const n = index + 1
  const title = textOf(pair?.title)
  const thumbnail = textOf(pair?.thumbnail)
  const image =
    thumbnail === ''
      ? '<p>No thumbnail file.</p>'
      : `<img src="${escapeHtml(fileUrl(thumbnail))}" alt="Thumbnail ${n}" width="1280" height="720">`
  return `<li>
<h3>Pair ${n}</h3>
${image}
<p class="pair-title">${title === '' ? 'No title.' : escapeHtml(title)}</p>
<p class="count">${countOf(title, TITLE_MAX)}</p>
</li>`
}

function pairsSection(pairs) {
  const heading = 'Titles and thumbnails (A/B test)'
  if (pairs.length === 0) {
    const body = '<p>The package has no title and thumbnail pairs.</p>'
    return section('pairs', heading, body)
  }
  const body = `<p>YouTube tests these pairs against each other with Test &amp; compare. Each title goes with the thumbnail above it.</p>
<ol class="pairs" role="list">
${pairs.map(pairHtml).join('\n')}
</ol>`
  return section('pairs', heading, body)
}

function descriptionSection(description) {
  const text =
    description === ''
      ? '<p>The package has no description.</p>'
      : `<div class="description">${escapeHtml(description)}</div>`
  const count = countOf(description, DESCRIPTION_MAX)
  const body = `<p class="count">${count}</p>\n${text}`
  return section('description', 'Description', body)
}

function tagsSection(tags) {
  if (tags.length === 0) {
    return section('tags', 'Tags', '<p>The package has no tags.</p>')
  }
  const items = tags.map((tag) => `<li>${escapeHtml(tag)}</li>`)
  const body = `<p class="count">${tagsLength(tags)} of ${TAGS_MAX} characters. YouTube counts a comma between tags, and quotes around a tag with a space.</p>
<ul class="tags" role="list">
${items.join('\n')}
</ul>`
  return section('tags', 'Tags', body)
}

// The chapter lines of the description, in order.
function chaptersOf(description) {
  const lines = description.split(/\r?\n/)
  return lines
    .map((line) => CHAPTER_LINE.exec(line.trim()))
    .filter((match) => match !== null)
    .map(([, time, title]) => ({ time, title }))
}

function chaptersSection(description) {
  const chapters = chaptersOf(description)
  if (chapters.length === 0) {
    const body =
      '<p>The description has no chapter lines. A chapter line looks like this: <code>00:00 - Intro</code></p>'
    return section('chapters', 'Chapters', body)
  }
  const items = chapters.map(
    ({ time, title }) =>
      `<li><span class="time">${escapeHtml(time)}</span> ${escapeHtml(title)}</li>`,
  )
  const body = `<p>YouTube makes these chapters from the time lines in the description.</p>
<ol class="chapters" role="list">
${items.join('\n')}
</ol>`
  return section('chapters', 'Chapters', body)
}

function captionsSection(captions) {
  const file = textOf(captions?.file)
  const body = facts([
    ['File', file === '' ? 'Not set' : `<code>${escapeHtml(file)}</code>`],
    ['Language', wordsFor(captions?.language)],
  ])
  return section('captions', 'Captions', body)
}

function monetizationSection(monetization) {
  const body = facts([
    ['Monetization', wordsFor(monetization?.enabled, ON_OFF)],
    ['Mid-roll ads', wordsFor(monetization?.midRolls, MID_ROLLS)],
  ])
  return section('monetization', 'Monetization', body)
}

// A category is { name, detail }, for example the name "Inappropriate
// language" with the detail "one mild swear word at 04:12".
function categoryHtml(category) {
  const name = escapeHtml(textOf(category?.name ?? category))
  const detail = textOf(category?.detail)
  if (detail === '') return `<li>${name}</li>`
  return `<li><strong>${name}</strong>: ${escapeHtml(detail)}</li>`
}

function adsSection(answers) {
  const isFilledIn = typeof answers === 'object' && answers !== null
  if (!isFilledIn) {
    const body =
      '<p>Not filled in yet. The agent drafts these answers from the transcript.</p>'
    return section('ads', 'Ad suitability', body)
  }
  const categories = listOf(answers.categories).map(categoryHtml)
  const list =
    categories.length === 0 ? 'None' : `<ul>\n${categories.join('\n')}\n</ul>`
  const rows = facts([
    ['None of the above', wordsFor(answers.noneOfTheAbove, YES_NO)],
    ['Categories', list],
    ['Notes', `<span class="notes">${wordsFor(answers.notes)}</span>`],
  ])
  const body = `<p>YouTube uses these answers to decide which ads can run on the video. The agent drafted them from the transcript.</p>
${rows}`
  return section('ads', 'Ad suitability', body)
}

function endScreenSection(pkg) {
  const body = facts([
    ['End screen', wordsFor(pkg.endScreen, END_SCREENS)],
    ['Cards', wordsFor(pkg.cards, CARDS)],
  ])
  return section('end-screen', 'End screen and cards', body)
}

function requiredSection(pkg) {
  const category = wordsFor(pkg.categoryAndLanguage, CATEGORY_AND_LANGUAGE)
  const body = facts([
    ['Made for kids', wordsFor(pkg.madeForKids, YES_NO)],
    ['Altered or synthetic content', wordsFor(pkg.alteredContent, YES_NO)],
    ['Paid promotion', wordsFor(pkg.paidPromotion, YES_NO)],
    ['Category and language', category],
  ])
  return section('required', 'Required answers', body)
}

// The publish time in words, in the time zone of its offset, for example
// "Thursday 3 December 2026 at 17:00 (UTC+01:00)". The result is null when
// the text is not a real date and time with an offset.
function scheduleOf(text) {
  const match = DATE_TIME.exec(text)
  if (match === null) return null
  const [year, month, day, hours, minutes] = match.slice(1, 6).map(Number)
  // Read the date and time as written, in UTC, so that the time zone of this
  // computer does not change it. A date that does not exist (February 30)
  // or a time that does not exist (25:00) comes back different.
  const date = new Date(Date.UTC(year, month - 1, day, hours, minutes))
  if (date.toISOString().slice(0, 16) !== text.slice(0, 16)) return null
  const offset = match[6] === 'Z' ? 'UTC' : `UTC${match[6]}`
  const time = text.slice(11, 16)
  return `${WEEKDAY.format(date)} ${day} ${MONTH.format(date)} ${year} at ${time} (${offset})`
}

function publishTimeHtml(publishAt) {
  if (publishAt === 'now') {
    return '<strong>Now.</strong> The video goes public after Grok Bot applies all settings.'
  }
  const schedule = scheduleOf(textOf(publishAt))
  if (schedule === null) return wordsFor(publishAt)
  return `<strong>${escapeHtml(schedule)}.</strong> Grok Bot schedules the video, and YouTube makes it public at this time.`
}

function publishTimeSection(publishAt) {
  const body = `<p>${publishTimeHtml(publishAt)}</p>`
  return section('publish-time', 'Publish time', body)
}

function afterPublishSection() {
  const steps = AFTER_PUBLISH.map((step) => `<li>${step}</li>`)
  const body = `<ol>
${steps.join('\n')}
</ol>
<p>If a step fails before the video goes public, the video stays private. Grok Bot reports each failure in its chat.</p>`
  const heading = 'What happens after you say "publish"'
  return section('after-publish', heading, body)
}

/**
 * Builds the review page of a publish.json package, as a full HTML document.
 * The page shows the validation errors (or "Ready to publish"), the video, the
 * title and thumbnail pairs, the description, the tags, the chapters, the
 * captions, monetization, the ad suitability answers, the end screen and the
 * cards, the required answers, the publish time, and what Grok Bot does after
 * "publish".
 *
 * All text from the package is HTML-escaped. The video and the thumbnails use
 * their relative paths from the package, so the page must be in <OUT>. The
 * function reads no files.
 *
 * @example
 * const { pkg, errors } = loadPackage(out)
 * writeFileSync(path.join(out, 'review.html'), renderReview(pkg, { errors }))
 * @param {object} pkg The parsed publish.json (not null). When a field is
 *   missing or has the wrong type, the page shows what is there.
 * @param {object} [options]
 * @param {string[]} [options.errors] The errors from validatePackage. The page
 *   shows them in a box at the top.
 */
export function renderReview(pkg, { errors = [] } = {}) {
  const id = textOf(pkg.id)
  const title =
    id === '' ? 'YouTube package review' : `YouTube package review: ${id}`
  const description = textOf(pkg.description)
  const sections = [
    statusSection(errors),
    videoSection(textOf(pkg.video)),
    pairsSection(listOf(pkg.pairs)),
    descriptionSection(description),
    tagsSection(listOf(pkg.tags).map(textOf)),
    chaptersSection(description),
    captionsSection(pkg.captions),
    monetizationSection(pkg.monetization),
    adsSection(pkg.monetization?.adSuitability),
    endScreenSection(pkg),
    requiredSection(pkg),
    publishTimeSection(pkg.publishAt),
    afterPublishSection(),
  ]
  const packageId = id === '' ? 'Not set' : `<code>${escapeHtml(id)}</code>`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
${STYLE}
</style>
</head>
<body>
<a class="skip-link" href="#main">Skip to the review</a>
<header>
<h1>YouTube package review</h1>
<p>Package id: ${packageId}</p>
</header>
<main id="main">
${sections.join('\n')}
</main>
</body>
</html>
`
}

function fail(messages) {
  for (const message of messages) console.error(`[review] ${message}`)
  process.exitCode = 1
}

function main() {
  const args = process.argv.slice(2)
  const hasOneFolder = args.length === 1 && !args[0].startsWith('--')
  if (!hasOneFolder) return fail([`give one output folder\n${USAGE}`])
  const [out] = args
  const { pkg, errors } = loadPackage(out)
  if (pkg === null) return fail(errors)
  const file = path.resolve(out, 'review.html')
  writeFileSync(file, renderReview(pkg, { errors }))
  if (errors.length > 0) {
    console.error(
      `[review] the package has ${errorCount(errors.length)}. See the box at the top of review.html.`,
    )
  }
  console.log(file)
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
)
  main()
