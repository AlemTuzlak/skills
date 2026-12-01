import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { renderReview } from './review.mjs'

const SCRIPT = path.join(import.meta.dirname, 'review.mjs')
const SCRIPT_TAG = '<script>alert(1)</script>'
const ESCAPED_SCRIPT_TAG = '&lt;script&gt;alert(1)&lt;/script&gt;'
const NOTES = 'No swearing, violence, drugs or adult content in the transcript.'

// A valid publish.json package with chapters and emoji in the description and
// the ad suitability answers filled in.
function validPackage() {
  return {
    version: 1,
    id: '2026-12-01-agent-harness',
    video: 'final.mp4',
    captions: { file: 'transcript.srt', language: 'en' },
    pairs: [
      { title: 'What Is an Agent Harness?', thumbnail: 'thumbnail-1.png' },
      {
        title: 'T3 Code Is Not an Agent Harness',
        thumbnail: 'thumbnail-2.png',
      },
      {
        title: 'How an Agent Harness Runs Tools',
        thumbnail: 'thumbnail-3.png',
      },
    ],
    description: [
      'An agent harness runs the model loop and the tools.',
      '',
      '⏱️ Timestamps:',
      '00:00 - Intro',
      '04:12 - The model loop',
      '',
      '👍  If this helped, hit Like.',
    ].join('\n'),
    tags: ['agent harness', 'ai'],
    madeForKids: false,
    alteredContent: false,
    paidPromotion: false,
    categoryAndLanguage: 'copy-from-newest-long-video',
    monetization: {
      enabled: true,
      midRolls: 'youtube-places',
      adSuitability: { noneOfTheAbove: true, categories: [], notes: NOTES },
    },
    endScreen: 'import-from-newest-long-video',
    cards: 'none',
    publishAt: 'now',
  }
}

// The page for the valid package after `change` edits it.
function render(change = () => {}, options = {}) {
  const pkg = validPackage()
  change(pkg)
  return renderReview(pkg, options)
}

// The HTML inside the <section> that the heading "<id>-heading" names.
function sectionHtml(html, id) {
  const pattern = new RegExp(
    `<section [^>]*aria-labelledby="${id}-heading"[^>]*>([\\s\\S]*?)</section>`,
  )
  const match = pattern.exec(html)
  assert.ok(match, `the page has no section "${id}"`)
  return match[1]
}

// The text of each h2, in page order.
const headings = (html) =>
  [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((match) => match[1])

// The HTML inside each <li>, in page order.
const listItems = (html) =>
  [...html.matchAll(/<li>([\s\S]*?)<\/li>/g)].map((match) => match[1])

// The name and the value HTML of each row of a <dl>, in page order.
const facts = (html) =>
  [...html.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)].map(
    ([, name, value]) => [name, value],
  )

const attribute = (tag, name) =>
  new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

// The src and the alt text of each <img>, in page order.
const images = (html) =>
  (html.match(/<img [^>]*>/g) ?? []).map((tag) => ({
    src: attribute(tag, 'src'),
    alt: attribute(tag, 'alt'),
  }))

// The start of a PNG file: the signature and the IHDR chunk with the size.
function pngHeader(width, height) {
  const buffer = Buffer.alloc(33)
  buffer.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  buffer.writeUInt32BE(13, 8)
  buffer.write('IHDR', 12, 'latin1')
  buffer.writeUInt32BE(width, 16)
  buffer.writeUInt32BE(height, 20)
  return buffer
}

// A temp output folder with the valid package and its files. The folder name
// has a space, like the OneDrive folder.
function outputFolder(t) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'youtube review '))
  t.after(() => fs.rmSync(out, { recursive: true, force: true }))
  const files = {
    'publish.json': JSON.stringify(validPackage(), null, 2),
    'final.mp4': 'video bytes',
    'transcript.srt': '1\n00:00:00,000 --> 00:00:02,000\nHello\n',
    'thumbnail-1.png': pngHeader(1280, 720),
    'thumbnail-2.png': pngHeader(1280, 720),
    'thumbnail-3.png': pngHeader(1280, 720),
  }
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(out, name), content)
  }
  return out
}

function run(...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
}

test('renderReview escapes <script> in a title and in all other package text', () => {
  const html = render(
    (pkg) => {
      Object.assign(pkg, {
        id: SCRIPT_TAG,
        video: SCRIPT_TAG,
        captions: { file: SCRIPT_TAG, language: SCRIPT_TAG },
        description: `00:00 - ${SCRIPT_TAG}`,
        tags: [SCRIPT_TAG],
        madeForKids: SCRIPT_TAG,
        endScreen: SCRIPT_TAG,
        cards: SCRIPT_TAG,
        publishAt: SCRIPT_TAG,
      })
      pkg.pairs[1].title = SCRIPT_TAG
      pkg.monetization.midRolls = SCRIPT_TAG
      pkg.monetization.adSuitability = {
        noneOfTheAbove: false,
        categories: [{ name: SCRIPT_TAG, detail: SCRIPT_TAG }],
        notes: SCRIPT_TAG,
      }
    },
    { errors: [`tag ${SCRIPT_TAG} has a "<" or ">"`] },
  )
  assert.doesNotMatch(html, /<script/i)
  assert.ok(
    sectionHtml(html, 'pairs').includes(
      `<p class="pair-title">${ESCAPED_SCRIPT_TAG}</p>`,
    ),
  )
  const textSections = [
    'status',
    'video',
    'description',
    'tags',
    'chapters',
    'captions',
    'monetization',
    'ads',
    'end-screen',
    'required',
    'publish-time',
  ]
  for (const id of textSections) {
    assert.ok(sectionHtml(html, id).includes(ESCAPED_SCRIPT_TAG), id)
  }
})

test('each validation error shows in the box at the top of the page', () => {
  const errors = [
    'title 2 is empty',
    'tag "a>b" has a "<" or ">" (YouTube rejects them)',
  ]
  const html = render(undefined, { errors })
  assert.equal(headings(html)[0], 'Fix these errors before you publish')
  const box = sectionHtml(html, 'status')
  assert.match(box, /The package has 2 errors\./)
  assert.deepEqual(listItems(box), [
    'title 2 is empty',
    'tag &quot;a&gt;b&quot; has a &quot;&lt;&quot; or &quot;&gt;&quot; (YouTube rejects them)',
  ])
})

test('with no errors, the box at the top says that the package is ready', () => {
  const box = sectionHtml(render(), 'status')
  assert.match(box, /The package has no errors\./)
  assert.deepEqual(listItems(box), [])
})

test('the page has one h1 and a heading for each section, in spec order', () => {
  const html = render()
  assert.equal(html.match(/<h1[\s>]/g).length, 1)
  assert.deepEqual(headings(html), [
    'Ready to publish',
    'Video',
    'Titles and thumbnails (A/B test)',
    'Description',
    'Tags',
    'Chapters',
    'Captions',
    'Monetization',
    'Ad suitability',
    'End screen and cards',
    'Required answers',
    'Publish time',
    'What happens after you say "publish"',
  ])
})

test('the video and the 3 thumbnails use the relative paths of the package', () => {
  const html = render((pkg) => {
    pkg.pairs[1].thumbnail = 'thumbnail-2.jpg'
  })
  assert.ok(
    html.includes('<video controls preload="metadata" src="final.mp4">'),
  )
  assert.deepEqual(images(html), [
    { src: 'thumbnail-1.png', alt: 'Thumbnail 1' },
    { src: 'thumbnail-2.jpg', alt: 'Thumbnail 2' },
    { src: 'thumbnail-3.png', alt: 'Thumbnail 3' },
  ])
})

test('a space, a "#" or a quote in a file name is percent-encoded in src', () => {
  const html = render((pkg) => {
    pkg.video = 'take #2.mp4'
    pkg.pairs[0].thumbnail = 'thumbs\\one.png'
    pkg.pairs[1].thumbnail = 'x" onerror="alert(1).png'
  })
  assert.ok(html.includes('src="take%20%232.mp4"'))
  assert.deepEqual(
    images(html).map((image) => image.src),
    ['thumbs/one.png', 'x%22%20onerror%3D%22alert(1).png', 'thumbnail-3.png'],
  )
  assert.doesNotMatch(html, /onerror=/)
})

test('emoji survive and count as 1 character, and the page is UTF-8', () => {
  const html = render((pkg) => {
    pkg.pairs[0].title = '🚀 Ship it'
    pkg.description = '👍🚀 Like'
  })
  assert.ok(html.includes('<meta charset="utf-8">'))
  const description = sectionHtml(html, 'description')
  assert.ok(description.includes('<div class="description">👍🚀 Like</div>'))
  // 7 code points, but 9 UTF-16 units.
  assert.ok(description.includes('<p class="count">7 of 5000 characters</p>'))
  // 9 code points, but 10 UTF-16 units.
  const pairs = sectionHtml(html, 'pairs')
  assert.ok(pairs.includes('<p class="count">9 of 100 characters</p>'))
})

test('the tags show as a list with the total of the YouTube tags box', () => {
  const tags = sectionHtml(render(), 'tags')
  assert.deepEqual(listItems(tags), ['agent harness', 'ai'])
  // 13 and 2 characters, 2 quotes around "agent harness" and 1 comma.
  assert.match(tags, /<p class="count">18 of 500 characters\./)
})

test('the chapters come from the MM:SS and H:MM:SS lines of the description', () => {
  const html = render((pkg) => {
    pkg.description = [
      'Watch 00:30 - not a chapter, the time is not at the start.',
      '00:00 - Intro',
      '  12:05 - The loop  ',
      '1:02:03 - Questions',
      '13:00 no hyphen',
    ].join('\r\n')
  })
  const chapters = [
    ...sectionHtml(html, 'chapters').matchAll(
      /<li><span class="time">([^<]*)<\/span> ([^<]*)<\/li>/g,
    ),
  ].map(([, time, title]) => [time, title])
  assert.deepEqual(chapters, [
    ['00:00', 'Intro'],
    ['12:05', 'The loop'],
    ['1:02:03', 'Questions'],
  ])
})

test('the chapters section says so when the description has no chapters', () => {
  const html = render((pkg) => {
    pkg.description = 'A description with no timestamps.'
  })
  const chapters = sectionHtml(html, 'chapters')
  assert.match(chapters, /The description has no chapter lines\./)
  assert.deepEqual(listItems(chapters), [])
})

test('the fixed settings of the package show in plain words', () => {
  const html = render()
  assert.deepEqual(facts(sectionHtml(html, 'captions')), [
    ['File', '<code>transcript.srt</code>'],
    ['Language', 'en'],
  ])
  assert.deepEqual(facts(sectionHtml(html, 'monetization')), [
    ['Monetization', 'On'],
    ['Mid-roll ads', 'On. YouTube places them.'],
  ])
  assert.deepEqual(facts(sectionHtml(html, 'end-screen')), [
    [
      'End screen',
      'Imported from your newest long video (not a Short). If that video has no end screen, Grok Bot uses the video before it.',
    ],
    ['Cards', 'None'],
  ])
})

test('the required answers show yes or no from the package', () => {
  const html = render((pkg) => {
    pkg.alteredContent = true
  })
  assert.deepEqual(facts(sectionHtml(html, 'required')), [
    ['Made for kids', 'No'],
    ['Altered or synthetic content', 'Yes'],
    ['Paid promotion', 'No'],
    ['Category and language', 'Same as your newest long video'],
  ])
})

test('a null adSuitability shows that the answers are not filled in yet', () => {
  const html = render((pkg) => {
    pkg.monetization.adSuitability = null
  })
  const ads = sectionHtml(html, 'ads')
  assert.match(ads, /Not filled in yet\./)
  assert.deepEqual(facts(ads), [])
})

test('ad suitability shows "none of the above", or each category and its detail', () => {
  const none = sectionHtml(render(), 'ads')
  assert.deepEqual(facts(none), [
    ['None of the above', 'Yes'],
    ['Categories', 'None'],
    ['Notes', `<span class="notes">${NOTES}</span>`],
  ])

  const found = sectionHtml(
    render((pkg) => {
      pkg.monetization.adSuitability = {
        noneOfTheAbove: false,
        categories: [
          {
            name: 'Inappropriate language',
            detail: 'one mild swear word at 04:12',
          },
        ],
        notes: 'One mild swear word.',
      }
    }),
    'ads',
  )
  const [noneOfTheAbove, , notes] = facts(found)
  assert.deepEqual(noneOfTheAbove, ['None of the above', 'No'])
  assert.deepEqual(listItems(found), [
    '<strong>Inappropriate language</strong>: one mild swear word at 04:12',
  ])
  assert.deepEqual(notes, [
    'Notes',
    '<span class="notes">One mild swear word.</span>',
  ])
})

test('the publish time shows "now", or the scheduled date and time', () => {
  const cases = [
    ['now', '<strong>Now.</strong>'],
    [
      '2026-12-03T17:00:00+01:00',
      '<strong>Thursday 3 December 2026 at 17:00 (UTC+01:00).</strong>',
    ],
    [
      '2026-12-03T16:00Z',
      '<strong>Thursday 3 December 2026 at 16:00 (UTC).</strong>',
    ],
    // Not a real day, so the page shows the value as it is in the file.
    ['2027-02-30T17:00:00Z', '<p>2027-02-30T17:00:00Z</p>'],
  ]
  for (const [publishAt, expected] of cases) {
    const html = render((pkg) => Object.assign(pkg, { publishAt }))
    assert.ok(sectionHtml(html, 'publish-time').includes(expected), publishAt)
  }
})

test('a package with missing or wrong fields still gives a full page', () => {
  const html = renderReview(
    {
      version: 1,
      pairs: 'none',
      tags: [42],
      monetization: null,
      cards: 'some',
    },
    { errors: ['pairs must be a list of 3 title and thumbnail pairs'] },
  )
  assert.equal(headings(html).length, 13)
  assert.match(sectionHtml(html, 'video'), /The package has no video file\./)
  assert.match(
    sectionHtml(html, 'pairs'),
    /The package has no title and thumbnail pairs\./,
  )
  assert.deepEqual(listItems(sectionHtml(html, 'tags')), ['42'])
  assert.match(sectionHtml(html, 'ads'), /Not filled in yet\./)
  assert.deepEqual(facts(sectionHtml(html, 'end-screen')), [
    ['End screen', 'Not set'],
    ['Cards', 'some'],
  ])
})

test('CLI writes review.html in a folder with a space and prints its path', (t) => {
  const out = outputFolder(t)
  const result = run(out)
  assert.equal(result.status, 0, result.stderr)
  const file = path.join(out, 'review.html')
  assert.equal(result.stdout.trim(), file)
  assert.equal(result.stderr, '')
  const html = fs.readFileSync(file, 'utf8')
  assert.equal(headings(html)[0], 'Ready to publish')
  assert.ok(html.includes('👍  If this helped, hit Like.'))
})

test('CLI still writes the page with exit code 0 when the package has errors', (t) => {
  const out = outputFolder(t)
  fs.rmSync(path.join(out, 'thumbnail-3.png'))
  const result = run(out)
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stderr, /the package has 1 error\./)
  const html = fs.readFileSync(path.join(out, 'review.html'), 'utf8')
  assert.deepEqual(listItems(sectionHtml(html, 'status')), [
    'thumbnail 3 &quot;thumbnail-3.png&quot; is missing',
  ])
})

test('CLI exits with code 1 and writes no page when publish.json is missing', (t) => {
  const out = outputFolder(t)
  fs.rmSync(path.join(out, 'publish.json'))
  const result = run(out)
  assert.equal(result.status, 1)
  assert.equal(result.stdout, '')
  assert.ok(result.stderr.includes(`publish.json is missing in ${out}`))
  assert.equal(fs.existsSync(path.join(out, 'review.html')), false)
})
