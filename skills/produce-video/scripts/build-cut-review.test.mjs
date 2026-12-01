import { test } from 'node:test'
import assert from 'node:assert/strict'
import { reviewHtml } from './build-cut-review.mjs'

const seam = (n, at, removedText = 'so the, so the') => ({
  n,
  at,
  removedText,
  why: 'Restart.',
})

const suggestion = (n, kind, start, end, extra = {}) => ({
  n,
  kind,
  start,
  end,
  text: 'and then we wait for the build',
  why: 'Slow part.',
  ...extra,
})

// A 60 s cut video with 2 seams, a check and a ramp, numbered in time order.
const REVIEW = {
  seams: [seam(1, 10), seam(2, 25)],
  suggestions: [
    suggestion(3, 'check', 30, 34),
    suggestion(4, 'ramp', 40, 50, { factor: 1.5 }),
  ],
  videoName: 'final_cut.mp4',
  duration: 60,
}

const count = (text, part) => text.split(part).length - 1

const attribute = (tag, name) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

// The id and the timing of each marker clip, in page order.
function markerClips(html) {
  const tags = html.match(/<div [^>]*class="clip marker[^"]*"[^>]*>/g) ?? []
  return tags.map((tag) => ({
    id: attribute(tag, 'id'),
    start: attribute(tag, 'data-start'),
    duration: attribute(tag, 'data-duration'),
  }))
}

test('reviewHtml escapes <script> in the removed words and in all other text', () => {
  const payload = '<script>alert(1)</script>'
  const html = reviewHtml({
    ...REVIEW,
    seams: [seam(1, 10, payload)],
    suggestions: [suggestion(2, 'check', 30, 34, { why: payload })],
    videoName: 'take "2".mp4',
  })
  assert.equal(html.includes(payload), false)
  assert.equal(count(html, '&lt;script&gt;alert(1)&lt;/script&gt;'), 2)
  assert.equal(count(html, 'src="take &quot;2&quot;.mp4"'), 1)
})

test('each marker number appears once: one clip, one badge, one fill bar', () => {
  const html = reviewHtml(REVIEW)
  for (const n of [1, 2, 3, 4]) {
    assert.equal(count(html, `id="marker-${n}"`), 1)
    assert.equal(count(html, `<span class="badge">#${n} `), 1)
    assert.equal(count(html, `id="fill-${n}"`), 1)
    assert.equal(count(html, `'#fill-${n}'`), 1)
  }
})

test('marker windows stay inside [0, duration]', () => {
  const html = reviewHtml({
    seams: [seam(1, 1), seam(3, 61.237)],
    suggestions: [suggestion(2, 'check', 30, 61.237)],
    videoName: 'final_cut.mp4',
    duration: 61.237,
  })
  assert.deepEqual(markerClips(html), [
    // 3 s before the joint at 1 s is before 0, so the window is 0 to 4.
    { id: 'marker-1', start: '0.00', duration: '4.00' },
    // 1.5 s before 30 is 28.5. The end stops at 61.23, inside the video.
    { id: 'marker-2', start: '28.50', duration: '32.73' },
    // A joint at the very end: 58.24 (3 s before) to 61.23.
    { id: 'marker-3', start: '58.24', duration: '2.99' },
  ])
})

test('badges show the kind, and a ramp shows its factor', () => {
  const html = reviewHtml(REVIEW)
  const badges = [...html.matchAll(/<span class="badge">([^<]*)</g)].map(
    (match) => match[1],
  )
  assert.deepEqual(badges, ['#1 CUT', '#2 CUT', '#3 CHECK', '#4 SPEED UP 1.5x'])
})

test('a seam shows its joint time and a tick at the joint', () => {
  const html = reviewHtml({
    ...REVIEW,
    seams: [seam(1, 1), seam(2, 59.96)],
    suggestions: [],
    duration: 120,
  })
  // Window 0 to 4, so the joint at 1 s is at 25% of the bar.
  assert.equal(count(html, 'joint at 00:01.0'), 1)
  assert.equal(count(html, '<div class="tick" style="left: 25.0%">'), 1)
  // Window 56.96 to 62.96, so the joint is in the middle.
  assert.equal(count(html, 'joint at 01:00.0'), 1)
  assert.equal(count(html, '<div class="tick" style="left: 50.0%">'), 1)
})

test('a bad review throws an error that names the marker', () => {
  const cases = [
    [
      { suggestions: [suggestion(1, 'check', 30, 34)] },
      'marker #1: the number is used twice',
    ],
    [{ seams: [seam(1, 75)] }, 'marker #1: "at" must be inside 0 to 60'],
    [
      { suggestions: [suggestion(3, 'ramp', 40, 50)] },
      'marker #3: a ramp needs a "factor" of more than 1',
    ],
  ]
  for (const [change, message] of cases) {
    assert.throws(() => reviewHtml({ ...REVIEW, ...change }), { message })
  }
})
