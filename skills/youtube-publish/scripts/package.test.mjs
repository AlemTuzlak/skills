import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  buildPackage,
  defaultId,
  imageSize,
  loadPackage,
  tagsLength,
  validatePackage,
} from './package.mjs'

const SCRIPT = path.join(import.meta.dirname, 'package.mjs')
const NOW = new Date('2026-12-01T12:00:00Z')
const IMAGE_OK = { width: 1280, height: 720, bytes: 412_000 }
const AD_ANSWERS = {
  noneOfTheAbove: true,
  categories: [],
  notes: 'No swearing, violence, drugs or adult content in the transcript.',
}
const AD_ERROR =
  'monetization.adSuitability is not filled in (it needs noneOfTheAbove, categories and notes)'

// The start of a PNG file: the signature and the IHDR chunk.
function pngHeader(width, height) {
  const buffer = Buffer.alloc(33)
  buffer.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  buffer.writeUInt32BE(13, 8)
  buffer.write('IHDR', 12, 'latin1')
  buffer.writeUInt32BE(width, 16)
  buffer.writeUInt32BE(height, 20)
  return buffer
}

// One JPEG segment: 0xFF, the marker code, a 2-byte length and the payload.
function segment(marker, payload) {
  const length = payload.length + 2
  return Buffer.from([0xff, marker, length >> 8, length & 0xff, ...payload])
}

const SOI = Buffer.from([0xff, 0xd8])
// APP0: the JFIF id, version 1.1, no density unit, density 1 by 1, no preview.
const JFIF = [...Buffer.from('JFIF\0', 'latin1')]
const APP0 = segment(0xe0, [...JFIF, 1, 1, 0, 0, 1, 0, 1, 0, 0])
const SOS = segment(0xda, [1, 1, 0, 0, 0x3f, 0])
const EOI = Buffer.from([0xff, 0xd9])

// The start of a JPEG file: APP0, a DHT (its code 0xC4 is in the SOF range),
// a fill byte, then a progressive frame header (SOF2) with the size.
function jpegHeader(width, height) {
  const dht = segment(0xc4, [0, 0, 0])
  // SOF2: precision 8, the height and the width, then 3 color components.
  const size = [height >> 8, height & 0xff, width >> 8, width & 0xff]
  const components = [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]
  const sof2 = segment(0xc2, [8, ...size, ...components])
  return Buffer.concat([SOI, APP0, dht, Buffer.from([0xff]), sof2, SOS, EOI])
}

function validPackage() {
  return {
    version: 1,
    id: '2026-12-01-agent-harness',
    video: 'final.mp4',
    captions: { file: 'transcript.srt', language: 'en' },
    pairs: [
      {
        title: 'What Is an Agent Harness? (And Why T3 Code Is Not One)',
        thumbnail: 'thumbnail-1.png',
      },
      {
        title: 'I Read the Code: T3 Code Is Not an Agent Harness',
        thumbnail: 'thumbnail-2.png',
      },
      {
        title: 'Agent Harness vs Agent Client, Explained in 10 Minutes',
        thumbnail: 'thumbnail-3.jpg',
      },
    ],
    description:
      'An agent harness runs the model loop and the tools.\n\n👍  If this helped, hit Like.',
    tags: ['agent harness', 'ai agents', 't3code'],
    madeForKids: false,
    alteredContent: false,
    paidPromotion: false,
    categoryAndLanguage: 'copy-from-newest-long-video',
    monetization: {
      enabled: true,
      midRolls: 'youtube-places',
      adSuitability: AD_ANSWERS,
    },
    endScreen: 'import-from-newest-long-video',
    cards: 'none',
    publishAt: 'now',
  }
}

// File access for validatePackage with no real files. Every file exists and
// is a good 1280x720 image, unless `missing` or `images` says otherwise.
function fakeFiles({ missing = [], images = {} } = {}) {
  return {
    fileExists: (rel) => !missing.includes(rel),
    imageSize: (rel) => (Object.hasOwn(images, rel) ? images[rel] : IMAGE_OK),
    now: NOW,
  }
}

function errorsFor({ change = () => {}, files } = {}) {
  const pkg = validPackage()
  change(pkg)
  return validatePackage(pkg, fakeFiles(files))
}

function run(...args) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
}

// A temp output folder with every build input. The folder name has a space,
// like the OneDrive folder. youtube.json starts with a UTF-8 BOM, as
// PowerShell writes it.
function outputFolder(t) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'youtube publish '))
  t.after(() => fs.rmSync(out, { recursive: true, force: true }))
  const copy = {
    version: 1,
    titles: [
      { text: 'What Is an Agent Harness?', angle: 'main keyword question' },
      { text: 'T3 Code Is Not an Agent Harness', angle: 'contrarian' },
      { text: 'How an Agent Harness Runs Tools', angle: 'how it works' },
    ],
    description: 'An agent harness runs the model loop. 👍 Like and subscribe.',
    tags: ['agent harness', 'ai agents'],
    chapters: [{ start: '00:00', title: 'Intro' }],
  }
  const bom = Buffer.from([0xef, 0xbb, 0xbf])
  const files = {
    'youtube.json': Buffer.concat([bom, Buffer.from(JSON.stringify(copy))]),
    'thumbnail-1.png': pngHeader(1280, 720),
    'thumbnail-2.jpg': jpegHeader(1280, 720),
    'thumbnail-3.png': pngHeader(1280, 720),
    'final.mp4': 'video bytes',
    'transcript.srt': '1\n00:00:00,000 --> 00:00:02,000\nHello\n',
  }
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(out, name), content)
  }
  return out
}

test('imageSize reads the size from the IHDR chunk of a PNG', () => {
  assert.deepEqual(imageSize(pngHeader(1280, 720)), {
    type: 'png',
    width: 1280,
    height: 720,
  })
})

test('imageSize walks the JPEG markers to the first frame header', () => {
  assert.deepEqual(imageSize(jpegHeader(1280, 720)), {
    type: 'jpeg',
    width: 1280,
    height: 720,
  })
})

test('imageSize returns null for other formats and cut-off headers', () => {
  assert.equal(imageSize(Buffer.from('GIF89a', 'latin1')), null)
  assert.equal(imageSize(pngHeader(1280, 720).subarray(0, 20)), null)
  assert.equal(imageSize(Buffer.concat([SOI, APP0, SOS, EOI])), null)
})

test('tagsLength counts the characters plus 1 for each comma', () => {
  assert.equal(tagsLength(['react', 'tanstack', 'vite']), 19)
  assert.equal(tagsLength([]), 0)
})

test('tagsLength counts 2 more for each tag with a space (the quotes)', () => {
  assert.equal(tagsLength(['agent harness', 'ai']), 18)
})

test('validatePackage gives no errors for a valid package', () => {
  assert.deepEqual(errorsFor(), [])
})

const FAILURES = [
  {
    name: 'a version other than 1',
    change: (pkg) => Object.assign(pkg, { version: 2 }),
    errors: ['version must be 1 (found 2)'],
  },
  {
    name: 'an id without the date',
    change: (pkg) => Object.assign(pkg, { id: 'agent-harness' }),
    errors: [
      'id "agent-harness" must look like YYYY-MM-DD-slug (lowercase letters, digits and "-" only)',
    ],
  },
  {
    name: 'a missing video',
    files: { missing: ['final.mp4'] },
    errors: ['video file "final.mp4" is missing'],
  },
  {
    name: 'a video that is not .mp4',
    change: (pkg) => Object.assign(pkg, { video: 'final.mov' }),
    errors: ['video file "final.mov" must be an .mp4 file'],
  },
  {
    name: 'a missing captions file',
    files: { missing: ['transcript.srt'] },
    errors: ['captions file "transcript.srt" is missing'],
  },
  {
    name: 'captions that are not .srt',
    change: (pkg) => Object.assign(pkg.captions, { file: 'transcript.vtt' }),
    errors: ['captions file "transcript.vtt" must be an .srt file'],
  },
  {
    name: '2 pairs',
    change: (pkg) => pkg.pairs.pop(),
    errors: ['pairs must have exactly 3 entries (found 2)'],
  },
  {
    name: 'a package with no pairs list',
    change: (pkg) => delete pkg.pairs,
    errors: ['pairs must be a list of 3 title and thumbnail pairs'],
  },
  {
    name: 'a duplicate title',
    change: (pkg) => Object.assign(pkg.pairs[2], { title: pkg.pairs[0].title }),
    errors: ['title 3 is the same as title 1'],
  },
  {
    name: 'an empty title',
    change: (pkg) => Object.assign(pkg.pairs[1], { title: ' ' }),
    errors: ['title 2 is empty'],
  },
  {
    name: 'a 101-character title',
    change: (pkg) => Object.assign(pkg.pairs[1], { title: 'a'.repeat(101) }),
    errors: ['title 2 has 101 characters (maximum 100)'],
  },
  {
    name: 'a missing thumbnail',
    files: { missing: ['thumbnail-2.png'] },
    errors: ['thumbnail 2 "thumbnail-2.png" is missing'],
  },
  {
    name: 'a thumbnail that is not a PNG or JPEG',
    files: { images: { 'thumbnail-2.png': null } },
    errors: ['thumbnail 2 "thumbnail-2.png" is not a PNG or JPEG image'],
  },
  {
    name: 'a 1920x1080 thumbnail',
    files: {
      images: {
        'thumbnail-1.png': { width: 1920, height: 1080, bytes: 412_000 },
      },
    },
    errors: [
      'thumbnail 1 "thumbnail-1.png" is 1920x1080 (it must be 1280x720)',
    ],
  },
  {
    name: 'a thumbnail of exactly 2 MB',
    files: {
      images: {
        'thumbnail-3.jpg': { width: 1280, height: 720, bytes: 2_097_152 },
      },
    },
    errors: [
      'thumbnail 3 "thumbnail-3.jpg" is 2.00 MB (it must be less than 2 MB)',
    ],
  },
  {
    name: 'a 5001-character description',
    change: (pkg) => Object.assign(pkg, { description: 'a'.repeat(5001) }),
    errors: ['description has 5001 characters (maximum 5000)'],
  },
  {
    name: 'tags over 500 characters',
    change: (pkg) =>
      Object.assign(pkg, { tags: ['a'.repeat(250), 'b'.repeat(250)] }),
    errors: [
      'tags have 501 characters in total (maximum 500, with quotes and commas)',
    ],
  },
  {
    name: '< in the description',
    change: (pkg) =>
      Object.assign(pkg, { description: 'Wrap it in <Suspense>.' }),
    errors: ['description has a "<" or ">" (YouTube rejects them)'],
  },
  {
    name: '> in a tag',
    change: (pkg) => Object.assign(pkg, { tags: ['react', 'a>b'] }),
    errors: ['tag "a>b" has a "<" or ">" (YouTube rejects them)'],
  },
  {
    name: 'an em dash in a title',
    change: (pkg) =>
      Object.assign(pkg.pairs[0], { title: 'Agent Harness \u2014 Explained' }),
    errors: [
      'title 1 has an em dash or an en dash (use a hyphen, a comma or a colon)',
    ],
  },
  {
    name: 'an en dash in the description',
    change: (pkg) =>
      Object.assign(pkg, { description: 'From 2024 \u2013 2026.' }),
    errors: [
      'description has an em dash or an en dash (use a hyphen, a comma or a colon)',
    ],
  },
  {
    name: 'adSuitability null',
    change: (pkg) => Object.assign(pkg.monetization, { adSuitability: null }),
    errors: [AD_ERROR],
  },
  {
    name: 'adSuitability without notes',
    change: (pkg) =>
      Object.assign(pkg.monetization, {
        adSuitability: { noneOfTheAbove: true, categories: [] },
      }),
    errors: ['monetization.adSuitability.notes must be text, not undefined'],
  },
  {
    // Windows PowerShell ConvertTo-Json (default depth 2) writes [] as "".
    name: 'adSuitability categories written as an empty string',
    change: (pkg) =>
      Object.assign(pkg.monetization, {
        adSuitability: { noneOfTheAbove: true, categories: '', notes: 'ok' },
      }),
    errors: [
      'monetization.adSuitability.categories must be a list (use [] when there is no finding), not ""',
    ],
  },
  {
    name: 'adSuitability that is not an object',
    change: (pkg) => Object.assign(pkg.monetization, { adSuitability: 'none' }),
    errors: [
      'monetization.adSuitability must be an object with noneOfTheAbove, categories and notes, not "none"',
    ],
  },
  {
    name: 'publishAt in the past',
    change: (pkg) =>
      Object.assign(pkg, { publishAt: '2026-11-30T17:00:00+01:00' }),
    errors: ['publishAt "2026-11-30T17:00:00+01:00" is not in the future'],
  },
  {
    name: 'publishAt without an offset',
    change: (pkg) => Object.assign(pkg, { publishAt: '2026-12-03T17:00:00' }),
    errors: [
      'publishAt must be "now" or an ISO 8601 date and time with an offset, for example "2026-12-03T17:00:00+01:00" (found "2026-12-03T17:00:00")',
    ],
  },
  {
    name: 'publishAt on a day that does not exist',
    change: (pkg) => Object.assign(pkg, { publishAt: '2027-02-30T17:00:00Z' }),
    errors: ['publishAt "2027-02-30T17:00:00Z" is not a real date and time'],
  },
]

for (const { name, change, files, errors } of FAILURES) {
  test(`validatePackage rejects ${name}`, () => {
    assert.deepEqual(errorsFor({ change, files }), errors)
  })
}

test('validatePackage accepts a future publishAt with an offset or Z', () => {
  const times = ['2026-12-03T17:00:00+01:00', '2026-12-03T16:00Z']
  for (const publishAt of times) {
    const change = (pkg) => Object.assign(pkg, { publishAt })
    assert.deepEqual(errorsFor({ change }), [])
  }
})

test('validatePackage needs a JSON object', () => {
  assert.deepEqual(validatePackage(null, fakeFiles()), [
    'publish.json must hold a JSON object',
  ])
})

test('an emoji counts as one character', () => {
  const atLimits = (pkg) => {
    pkg.pairs[0].title = '🚀'.repeat(100)
    pkg.description = '👍'.repeat(5000)
  }
  assert.deepEqual(errorsFor({ change: atLimits }), [])
  const overLimit = (pkg) =>
    Object.assign(pkg.pairs[0], { title: '🚀'.repeat(101) })
  assert.deepEqual(errorsFor({ change: overLimit }), [
    'title 1 has 101 characters (maximum 100)',
  ])
  assert.equal(tagsLength(['🚀🚀', 'ai']), 5)
})

test('buildPackage pairs title N with thumbnail N and sets the defaults', () => {
  const copy = {
    version: 1,
    titles: [
      { text: 'Title one', angle: 'main keyword' },
      { text: 'Title two', angle: 'contrarian' },
      { text: 'Title three', angle: 'how it works' },
    ],
    description: 'The description 👍',
    tags: ['agent harness', 'ai agents'],
    chapters: [{ start: '00:00', title: 'Intro' }],
  }
  const pkg = buildPackage({
    copy,
    id: '2026-12-01-title-one',
    video: 'final.mp4',
    captions: 'transcript.srt',
    thumbnails: ['thumbnail-1.png', 'thumbnail-2.jpg', 'thumbnail-3.png'],
  })
  assert.deepEqual(pkg, {
    version: 1,
    id: '2026-12-01-title-one',
    video: 'final.mp4',
    captions: { file: 'transcript.srt', language: 'en' },
    pairs: [
      { title: 'Title one', thumbnail: 'thumbnail-1.png' },
      { title: 'Title two', thumbnail: 'thumbnail-2.jpg' },
      { title: 'Title three', thumbnail: 'thumbnail-3.png' },
    ],
    description: 'The description 👍',
    tags: ['agent harness', 'ai agents'],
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
  })
})

test('defaultId joins the local date and a slug of up to 40 characters', () => {
  // 00:30 local time on December 1 is still November 30 in UTC east of
  // Greenwich, so this pins the local date.
  const now = new Date(2026, 11, 1, 0, 30)
  const title = 'What Is an Agent Harness? (And Why T3 Code Is Not One)'
  assert.equal(
    defaultId(title, now),
    '2026-12-01-what-is-an-agent-harness-and-why-t3-code',
  )
  assert.equal(defaultId('  ...Hello, World!  ', now), '2026-12-01-hello-world')
  assert.equal(
    defaultId(`${'x'.repeat(39)} tail`, now),
    `2026-12-01-${'x'.repeat(39)}`,
  )
})

test('defaultId returns null when the title has no letters or digits', () => {
  assert.equal(defaultId('🚀 ?!', new Date(2026, 11, 1)), null)
})

test('CLI build writes publish.json, and check passes after the ad answers', (t) => {
  const out = outputFolder(t)
  const built = run('build', out)
  assert.equal(built.status, 0, built.stderr)
  const file = path.join(out, 'publish.json')
  assert.equal(built.stdout.trim(), file)
  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.match(pkg.id, /^\d{4}-\d{2}-\d{2}-what-is-an-agent-harness$/)
  assert.deepEqual(
    pkg.pairs.map((pair) => pair.thumbnail),
    ['thumbnail-1.png', 'thumbnail-2.jpg', 'thumbnail-3.png'],
  )

  const first = run('check', out)
  assert.equal(first.status, 1)
  assert.deepEqual(JSON.parse(first.stdout), { ok: false, errors: [AD_ERROR] })

  pkg.monetization.adSuitability = AD_ANSWERS
  fs.writeFileSync(file, JSON.stringify(pkg, null, 2))
  const second = run('check', out)
  assert.equal(second.status, 0, second.stdout)
  assert.deepEqual(JSON.parse(second.stdout), { ok: true, errors: [] })
})

test('CLI build stops with exit code 1 and names the missing inputs', (t) => {
  const out = outputFolder(t)
  fs.rmSync(path.join(out, 'thumbnail-2.jpg'))
  fs.rmSync(path.join(out, 'transcript.srt'))
  const result = run('build', out)
  assert.equal(result.status, 1)
  assert.match(result.stderr, /thumbnail-2\.png \(or \.jpg\), transcript\.srt/)
  assert.equal(fs.existsSync(path.join(out, 'publish.json')), false)
})

test('loadPackage reports a missing publish.json with no package', (t) => {
  const out = outputFolder(t)
  assert.deepEqual(loadPackage(out), {
    pkg: null,
    errors: [`publish.json is missing in ${out}`],
  })
})

test('loadPackage reports publish.json that is not JSON', (t) => {
  const out = outputFolder(t)
  fs.writeFileSync(path.join(out, 'publish.json'), '{ "version": 1,')
  const { pkg, errors } = loadPackage(out)
  assert.equal(pkg, null)
  assert.equal(errors.length, 1)
  assert.match(errors[0], /^publish\.json is not valid JSON: /)
})

test('loadPackage returns the package and checks it against the folder', (t) => {
  const out = outputFolder(t)
  assert.equal(run('build', out).status, 0)
  const file = path.join(out, 'publish.json')

  const built = loadPackage(out)
  assert.equal(built.pkg.video, 'final.mp4')
  assert.deepEqual(built.errors, [AD_ERROR])

  const pkg = JSON.parse(fs.readFileSync(file, 'utf8'))
  pkg.monetization.adSuitability = AD_ANSWERS
  const bom = Buffer.from([0xef, 0xbb, 0xbf])
  fs.writeFileSync(file, Buffer.concat([bom, Buffer.from(JSON.stringify(pkg))]))
  fs.rmSync(path.join(out, 'thumbnail-3.png'))
  const { pkg: loaded, errors } = loadPackage(out)
  assert.deepEqual(loaded.monetization.adSuitability, AD_ANSWERS)
  assert.deepEqual(errors, ['thumbnail 3 "thumbnail-3.png" is missing'])
})
