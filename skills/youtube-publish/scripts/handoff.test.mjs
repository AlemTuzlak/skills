import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import {
  buildWebhookBody,
  checkSpace,
  hostOf,
  resolveOneDriveDir,
  sha256File,
} from './handoff.mjs'

const SCRIPT = path.join(import.meta.dirname, 'handoff.mjs')
const ID = '2026-12-01-agent-harness'
const GIB = 1024 ** 3
const SECRET_HEADER = 'X-Webhook-Secret'
const SECRET = 'hdr-s3cr3t-value'
// The path and the query of a webhook URL are secret too.
const HOOK_PATH = '/hooks/s3cr3t-path?token=q-s3cr3t'
// Each secret above has this text, so one search finds a leak of any of them.
const LEAK = 's3cr3t'
const AD_ANSWERS = {
  noneOfTheAbove: true,
  categories: [],
  notes: 'No swearing, violence, drugs or adult content in the transcript.',
}

// A 1280x720 PNG header, then some text, so each thumbnail has other bytes.
// package.mjs reads only the header.
function thumbnail(text) {
  const header = Buffer.alloc(33)
  header.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  header.writeUInt32BE(13, 8)
  header.write('IHDR', 12, 'latin1')
  header.writeUInt32BE(1280, 16)
  header.writeUInt32BE(720, 20)
  return Buffer.concat([header, Buffer.from(text)])
}

// The files of the test package: the path in publish.json, the flat name in
// the OneDrive folder, and the bytes.
const SOURCES = [
  {
    source: 'final.mp4',
    name: 'video.mp4',
    content: Buffer.from('video bytes for the handoff test'),
  },
  {
    source: 'transcript.srt',
    name: 'captions.srt',
    content: Buffer.from('1\n00:00:00,000 --> 00:00:02,000\nHello\n'),
  },
  {
    source: 'thumbnail-1.png',
    name: 'thumbnail-1.png',
    content: thumbnail('first'),
  },
  {
    source: 'thumbs/second thumb.png',
    name: 'thumbnail-2.png',
    content: thumbnail('second thumbnail'),
  },
  {
    source: 'thumbnail-3.png',
    name: 'thumbnail-3.png',
    content: thumbnail('third'),
  },
]

// What Grok Bot gets for the files above. The sizes and the SHA-256 values
// are literals.
const FILES = [
  {
    name: 'video.mp4',
    bytes: 32,
    sha256: '7485d53fe7be719f42df4be9a6fb6a65409d5d2f2905a16085f0639feccf529e',
  },
  {
    name: 'captions.srt',
    bytes: 38,
    sha256: '3f367285b29a84ed7a0a0c41ae816267d4d4b2d5dcb1c7af1289f270084d9895',
  },
  {
    name: 'thumbnail-1.png',
    bytes: 38,
    sha256: '940b8de2956b205dceb5be25c623acf19be2098a4be23247d2497d12a498ab9c',
  },
  {
    name: 'thumbnail-2.png',
    bytes: 49,
    sha256: 'cbf26115e45db42b0c3d69675d21a702c9deff9dd2faa584c658a880666510d5',
  },
  {
    name: 'thumbnail-3.png',
    bytes: 38,
    sha256: '5ba6305512f8d7ffbb6054414a105551aceb0db1d429f59c6b739cdd8be8ad9f',
  },
]

const BODY = {
  id: ID,
  folder: 'YouTube Publish/2026-12-01-agent-harness',
  manifest: 'publish.json',
  files: FILES,
}

const TITLES = [
  'What Is an Agent Harness?',
  'T3 Code Is Not an Agent Harness 👍',
  'How an Agent Harness Runs Tools',
]

// A valid publish.json for the files above.
function packageFile() {
  return {
    version: 1,
    id: ID,
    video: 'final.mp4',
    captions: { file: 'transcript.srt', language: 'en' },
    pairs: [
      { title: TITLES[0], thumbnail: 'thumbnail-1.png' },
      { title: TITLES[1], thumbnail: 'thumbs/second thumb.png' },
      { title: TITLES[2], thumbnail: 'thumbnail-3.png' },
    ],
    description: 'An agent harness runs the model loop. 👍 Like and subscribe.',
    tags: ['agent harness', 'ai agents'],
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

// publish.json in the OneDrive folder: the flat names and the files list.
const FLAT_MANIFEST = {
  ...packageFile(),
  video: 'video.mp4',
  captions: { file: 'captions.srt', language: 'en' },
  pairs: [
    { title: TITLES[0], thumbnail: 'thumbnail-1.png' },
    { title: TITLES[1], thumbnail: 'thumbnail-2.png' },
    { title: TITLES[2], thumbnail: 'thumbnail-3.png' },
  ],
  files: FILES,
}

// A temp folder for one test. Its name has a space, like the OneDrive folder
// "C:\Users\Alem Tuzlak\OneDrive".
function tempFolder(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'youtube handoff '))
  t.after(() =>
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }),
  )
  return root
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, content)
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

// The folders of one test. Each name has a space.
// - out: the output folder with the package. `change` edits its publish.json.
// - oneDrive: an empty OneDrive folder.
// - home: the home folder of the child process.
// - config: the path of the webhook config. writeConfig() makes the file.
// - target: the folder in OneDrive for the package.
function setup(t, { change = () => {} } = {}) {
  const root = tempFolder(t)
  const out = path.join(root, 'out folder')
  for (const { source, content } of SOURCES) {
    write(path.join(out, source), content)
  }
  const pkg = packageFile()
  change(pkg)
  write(path.join(out, 'publish.json'), JSON.stringify(pkg, null, 2))
  const oneDrive = path.join(root, 'One Drive')
  const home = path.join(root, 'home dir')
  fs.mkdirSync(oneDrive)
  fs.mkdirSync(home)
  return {
    root,
    out,
    oneDrive,
    home,
    config: path.join(root, 'config dir', 'webhook.json'),
    target: path.join(oneDrive, 'YouTube Publish', ID),
  }
}

// Writes the webhook config with the secret header. The file starts with a
// UTF-8 BOM, as PowerShell writes it.
function writeConfig(ctx, fields) {
  const config = { headers: { [SECRET_HEADER]: SECRET }, ...fields }
  const bom = Buffer.from([0xef, 0xbb, 0xbf])
  write(ctx.config, Buffer.concat([bom, Buffer.from(JSON.stringify(config))]))
}

// The arguments of a normal run.
function runArgs(ctx) {
  return [ctx.out, '--onedrive', ctx.oneDrive, '--config', ctx.config]
}

function hasPublishFolder(ctx) {
  return fs.existsSync(path.join(ctx.oneDrive, 'YouTube Publish'))
}

// Environment variables that a child process never gets from this process.
const HIDDEN = new Set([
  'home',
  'userprofile',
  'onedrive',
  'onedriveconsumer',
  'onedrivecommercial',
])

// Runs handoff.mjs in a child process. The child gets the temp home folder
// and no OneDrive variables (only the ones in `env`), so a test never reads
// the real webhook config and never copies into the real OneDrive folder.
function handoff(ctx, args, env = {}) {
  const kept = Object.entries(process.env).filter(
    ([name]) => !HIDDEN.has(name.toLowerCase()),
  )
  const childEnv = {
    ...Object.fromEntries(kept),
    HOME: ctx.home,
    USERPROFILE: ctx.home,
    ...env,
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: childEnv,
      timeout: 60_000,
    })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (text) => (stdout += text))
    child.stderr.setEncoding('utf8').on('data', (text) => (stderr += text))
    child.on('error', reject)
    child.on('close', (status) => resolve({ status, stdout, stderr }))
  })
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
}

function stop(server) {
  server.closeAllConnections()
  return new Promise((resolve) => server.close(resolve))
}

// A webhook on 127.0.0.1. It keeps each request and replies with `status`
// and `headers`. It stops after the test.
async function webhook(t, { status = 200, headers = {} } = {}) {
  const requests = []
  const server = http.createServer((request, response) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => {
      requests.push({
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      })
      response.writeHead(status, headers).end('{"received":true}')
    })
  })
  await listen(server)
  t.after(() => stop(server))
  const host = `127.0.0.1:${server.address().port}`
  return { requests, host, url: `http://${host}${HOOK_PATH}` }
}

// A webhook URL on 127.0.0.1 with a port that nothing listens on.
async function refusedWebhook() {
  const server = http.createServer()
  await listen(server)
  const host = `127.0.0.1:${server.address().port}`
  await stop(server)
  return { host, url: `http://${host}${HOOK_PATH}` }
}

function assertNoLeak({ stdout, stderr }) {
  const output = `${stdout}\n${stderr}`
  assert.equal(output.includes(LEAK), false, `a secret is in:\n${output}`)
}

// A package that one run handed off, through the OneDrive environment
// variable. Then video.mp4 in OneDrive gets other bytes of the same size, so
// a test sees when a later run copies it again.
async function handedOff(t) {
  const hook = await webhook(t)
  const ctx = setup(t)
  writeConfig(ctx, { url: hook.url })
  const run = (...flags) =>
    handoff(ctx, [ctx.out, '--config', ctx.config, ...flags], {
      OneDrive: ctx.oneDrive,
    })
  const first = await run()
  assert.equal(first.status, 0, first.stderr)
  const video = path.join(ctx.target, 'video.mp4')
  const marker = Buffer.alloc(SOURCES[0].content.length, 'x')
  fs.writeFileSync(video, marker)
  return { hook, ctx, run, video, marker }
}

test('resolveOneDriveDir takes --onedrive, then the config, then the environment', () => {
  const all = {
    flag: 'E:\\flag dir',
    config: { oneDriveDir: 'D:\\config dir' },
    env: {
      OneDrive: 'C:\\Users\\Alem Tuzlak\\OneDrive',
      OneDriveConsumer: 'C:\\consumer',
      OneDriveCommercial: 'C:\\commercial',
    },
  }
  assert.equal(resolveOneDriveDir(all), 'E:\\flag dir')
  assert.equal(
    resolveOneDriveDir({ ...all, flag: undefined }),
    'D:\\config dir',
  )
  assert.equal(
    resolveOneDriveDir({ ...all, flag: undefined, config: null }),
    'C:\\Users\\Alem Tuzlak\\OneDrive',
  )
  const consumer = {
    OneDriveConsumer: 'C:\\consumer',
    OneDriveCommercial: 'C:\\commercial',
  }
  assert.equal(
    resolveOneDriveDir({ flag: undefined, config: {}, env: consumer }),
    'C:\\consumer',
  )
  const commercial = { OneDriveCommercial: 'C:\\commercial' }
  assert.equal(
    resolveOneDriveDir({ flag: undefined, config: {}, env: commercial }),
    'C:\\commercial',
  )
})

test('resolveOneDriveDir skips empty values and gives null when none is set', () => {
  const empty = {
    flag: '',
    config: { oneDriveDir: '  ' },
    env: { OneDrive: '', OneDriveConsumer: '' },
  }
  const env = { ...empty.env, OneDriveCommercial: 'C:\\commercial' }
  assert.equal(resolveOneDriveDir({ ...empty, env }), 'C:\\commercial')
  assert.equal(resolveOneDriveDir(empty), null)
  assert.equal(
    resolveOneDriveDir({ flag: undefined, config: null, env: {} }),
    null,
  )
})

test('hostOf gives only the host, never the path, the query or a password', () => {
  assert.equal(
    hostOf('https://api.example.com/hooks/s3cr3t-path?token=q-s3cr3t'),
    'api.example.com',
  )
  assert.equal(
    hostOf('http://127.0.0.1:8123/hooks/s3cr3t-path'),
    '127.0.0.1:8123',
  )
  assert.equal(
    hostOf('https://user:s3cr3t@hooks.example.com/path'),
    'hooks.example.com',
  )
})

test('hostOf gives a placeholder for text that is not a URL with a host', () => {
  assert.equal(hostOf('hooks.example.com/s3cr3t-path'), '(invalid URL)')
  assert.equal(hostOf('mailto:s3cr3t@example.com'), '(invalid URL)')
})

test('buildWebhookBody lists the files with flat names in a fixed order', () => {
  const pkg = {
    id: ID,
    video: 'renders/final cut.mp4',
    captions: { file: 'transcript.srt', language: 'en' },
    pairs: [
      { title: 'One', thumbnail: 'thumbnail-1.png' },
      { title: 'Two', thumbnail: 'art/cover.jpg' },
      { title: 'Three', thumbnail: 'thumbnail-3.png' },
    ],
  }
  // Not in the order of the package, and with publish.json in it.
  const files = {
    'thumbnail-3.png': { bytes: 30, sha256: 'c'.repeat(64) },
    'publish.json': { bytes: 900, sha256: 'f'.repeat(64) },
    'art/cover.jpg': { bytes: 20, sha256: 'b'.repeat(64) },
    'transcript.srt': { bytes: 400, sha256: 'd'.repeat(64) },
    'thumbnail-1.png': { bytes: 10, sha256: 'a'.repeat(64) },
    'renders/final cut.mp4': { bytes: 5_000_000_000, sha256: 'e'.repeat(64) },
  }
  assert.deepEqual(buildWebhookBody(pkg, files), {
    id: ID,
    folder: 'YouTube Publish/2026-12-01-agent-harness',
    manifest: 'publish.json',
    files: [
      { name: 'video.mp4', bytes: 5_000_000_000, sha256: 'e'.repeat(64) },
      { name: 'captions.srt', bytes: 400, sha256: 'd'.repeat(64) },
      { name: 'thumbnail-1.png', bytes: 10, sha256: 'a'.repeat(64) },
      { name: 'thumbnail-2.jpg', bytes: 20, sha256: 'b'.repeat(64) },
      { name: 'thumbnail-3.png', bytes: 30, sha256: 'c'.repeat(64) },
    ],
  })
})

test('sha256File streams a file and gives its SHA-256', async (t) => {
  const root = tempFolder(t)
  const small = path.join(root, 'three bytes.txt')
  fs.writeFileSync(small, 'abc')
  // One million "a" bytes: many read chunks (a chunk is 64 KiB).
  const large = path.join(root, 'one million.bin')
  fs.writeFileSync(large, Buffer.alloc(1_000_000, 'a'))
  // The SHA-256 test vectors of FIPS 180-2.
  assert.equal(
    await sha256File(small),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  )
  assert.equal(
    await sha256File(large),
    'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0',
  )
})

test('checkSpace needs the size of the files plus 1 GiB', () => {
  assert.deepEqual(checkSpace({ bytes: 2 * GIB, free: 3 * GIB }), {
    neededGB: 3,
    freeGB: 3,
    enough: true,
  })
  assert.deepEqual(checkSpace({ bytes: 2 * GIB, free: 3 * GIB - 1 }), {
    neededGB: 3,
    freeGB: 3,
    enough: false,
  })
  assert.deepEqual(checkSpace({ bytes: 10.5 * GIB, free: 11.02 * GIB }), {
    neededGB: 11.5,
    freeGB: 11.02,
    enough: false,
  })
})

test('a run with spaces in the folder names copies the package and sends the webhook', async (t) => {
  const hook = await webhook(t)
  const ctx = setup(t)
  writeConfig(ctx, { url: hook.url })
  const result = await handoff(ctx, runArgs(ctx))
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), {
    ok: true,
    status: 200,
    folder: ctx.target,
    host: hook.host,
  })
  assertNoLeak(result)

  assert.equal(hook.requests.length, 1)
  const [request] = hook.requests
  assert.equal(request.method, 'POST')
  assert.equal(request.url, HOOK_PATH)
  assert.equal(request.headers['x-webhook-secret'], SECRET)
  assert.equal(request.headers['content-type'], 'application/json')
  assert.deepEqual(JSON.parse(request.body), BODY)

  assert.deepEqual(fs.readdirSync(ctx.target).sort(), [
    'captions.srt',
    'publish.json',
    'thumbnail-1.png',
    'thumbnail-2.png',
    'thumbnail-3.png',
    'video.mp4',
  ])
  for (const { name, content } of SOURCES) {
    assert.deepEqual(fs.readFileSync(path.join(ctx.target, name)), content)
  }
  const manifest = readJson(path.join(ctx.target, 'publish.json'))
  assert.deepEqual(manifest, FLAT_MANIFEST)
})

test('--dry-run prints the plan, and copies and sends nothing', async (t) => {
  const hook = await webhook(t)
  const ctx = setup(t)
  // This run finds the OneDrive folder through "oneDriveDir" in the config.
  writeConfig(ctx, { url: hook.url, oneDriveDir: ctx.oneDrive })
  const args = [ctx.out, '--dry-run', '--config', ctx.config]
  const result = await handoff(ctx, args)
  assert.equal(result.status, 0, result.stderr)
  const plan = JSON.parse(result.stdout)
  assert.equal(typeof plan.space.freeGB, 'number')
  assert.deepEqual(plan, {
    ok: true,
    dryRun: true,
    folder: ctx.target,
    copy: true,
    files: SOURCES.map(({ source, name, content }) => ({
      source: path.join(ctx.out, source),
      name,
      bytes: content.length,
    })),
    space: { neededGB: 1, freeGB: plan.space.freeGB, enough: true },
    host: hook.host,
    body: BODY,
  })
  assert.equal(hook.requests.length, 0)
  assert.equal(hasPublishFolder(ctx), false)
  assertNoLeak(result)
})

test('--dry-run with no config names the default config path', async (t) => {
  const ctx = setup(t)
  const args = [ctx.out, '--dry-run', '--onedrive', ctx.oneDrive]
  const result = await handoff(ctx, args)
  assert.equal(result.status, 0, result.stderr)
  const file = path.join(ctx.home, '.config', 'youtube-publish', 'webhook.json')
  const message = `there is no webhook config at ${file}. The real run needs it.`
  assert.ok(result.stderr.includes(message), result.stderr)
  const plan = JSON.parse(result.stdout)
  assert.equal(plan.host, null)
  assert.deepEqual(plan.body, BODY)
  assert.equal(hasPublishFolder(ctx), false)
})

test('a run with no config stops with exit code 1 and names the path', async (t) => {
  const ctx = setup(t)
  const result = await handoff(ctx, runArgs(ctx))
  assert.equal(result.status, 1, result.stdout)
  const message = `there is no webhook config at ${ctx.config}.`
  assert.ok(result.stderr.includes(message), result.stderr)
  const shape = '"headers": { "<Header-Name>": "<secret>" }'
  assert.ok(result.stderr.includes(shape), result.stderr)
  assert.equal(hasPublishFolder(ctx), false)
})

// Each URL has the .invalid domain, which never resolves.
const BAD_CONFIGS = [
  {
    name: 'text that is not JSON',
    // The secret has no quotes. JSON.parse puts this part of the text in its
    // error message.
    text: `{ "url": "https://hooks.example.invalid${HOOK_PATH}", "headers": { "${SECRET_HEADER}": ${SECRET} } }`,
    problem: 'it is not valid JSON',
  },
  {
    name: 'an http:// URL to another computer',
    text: JSON.stringify({
      url: `http://hooks.example.invalid${HOOK_PATH}`,
      headers: { [SECRET_HEADER]: SECRET },
    }),
    problem: '"url" must be an https:// URL (http:// only for localhost)',
  },
  {
    name: 'a header value with a line break',
    text: JSON.stringify({
      url: `https://hooks.example.invalid${HOOK_PATH}`,
      headers: { [SECRET_HEADER]: `${SECRET}\r\nX-Other: 1` },
    }),
    problem:
      '"headers" must map each header name to a text value (a name has no spaces, a value has no line breaks)',
  },
]

for (const { name, text, problem } of BAD_CONFIGS) {
  test(`a config with ${name} stops with exit code 1 and shows no secret`, async (t) => {
    const ctx = setup(t)
    write(ctx.config, text)
    // A dry run sends nothing, also if the config check has a bug.
    const result = await handoff(ctx, [...runArgs(ctx), '--dry-run'])
    assert.equal(result.status, 1, result.stdout)
    const message = `the webhook config ${ctx.config} is not valid: ${problem}.`
    assert.ok(result.stderr.includes(message), result.stderr)
    assertNoLeak(result)
  })
}

test('a package with errors stops with exit code 1 before the copy', async (t) => {
  const hook = await webhook(t)
  const ctx = setup(t, {
    change: (pkg) => Object.assign(pkg.monetization, { adSuitability: null }),
  })
  writeConfig(ctx, { url: hook.url })
  const result = await handoff(ctx, runArgs(ctx))
  assert.equal(result.status, 1, result.stdout)
  const error = '- monetization.adSuitability is not filled in'
  assert.ok(result.stderr.includes(error), result.stderr)
  assert.equal(hook.requests.length, 0)
  assert.equal(hasPublishFolder(ctx), false)
})

const NO_ONEDRIVE = [
  {
    name: 'no OneDrive folder',
    args: (ctx) => [ctx.out, '--config', ctx.config],
    message: () => 'there is no OneDrive folder. Give it with --onedrive <dir>',
  },
  {
    name: 'a OneDrive folder that does not exist',
    args: (ctx) => [...runArgs(ctx), '--onedrive', path.join(ctx.root, 'gone')],
    message: (ctx) =>
      `the OneDrive folder ${path.join(ctx.root, 'gone')} does not exist`,
  },
]

for (const { name, args, message } of NO_ONEDRIVE) {
  test(`a run with ${name} stops with exit code 1`, async (t) => {
    const hook = await webhook(t)
    const ctx = setup(t)
    writeConfig(ctx, { url: hook.url })
    const result = await handoff(ctx, args(ctx))
    assert.equal(result.status, 1, result.stdout)
    assert.ok(result.stderr.includes(message(ctx)), result.stderr)
    assert.equal(hook.requests.length, 0)
  })
}

test('a failed copy leaves no publish.json in OneDrive and sends nothing', async (t) => {
  const hook = await webhook(t)
  const ctx = setup(t)
  writeConfig(ctx, { url: hook.url })
  // publish.json from an earlier run, and a folder in the place of
  // thumbnail 3, so that its copy fails.
  write(path.join(ctx.target, 'publish.json'), '{ "old": true }')
  fs.mkdirSync(path.join(ctx.target, 'thumbnail-3.png'))
  const result = await handoff(ctx, runArgs(ctx))
  assert.equal(result.status, 1, result.stdout)
  assert.equal(fs.existsSync(path.join(ctx.target, 'publish.json')), false)
  assert.equal(hook.requests.length, 0)
})

test('--resend skips the copy when the OneDrive folder is complete', async (t) => {
  const { hook, ctx, run, video, marker } = await handedOff(t)
  const result = await run('--resend')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(JSON.parse(result.stdout), {
    ok: true,
    status: 200,
    folder: ctx.target,
    host: hook.host,
  })
  assert.match(result.stderr, /the copy is skipped/)
  assert.deepEqual(fs.readFileSync(video), marker)
  assert.equal(hook.requests.length, 2)
  assert.deepEqual(JSON.parse(hook.requests[1].body), BODY)
})

test('--resend copies again when a file in the OneDrive folder is missing', async (t) => {
  const { hook, ctx, run, video } = await handedOff(t)
  const thumbnail3 = path.join(ctx.target, 'thumbnail-3.png')
  fs.rmSync(thumbnail3)
  const result = await run('--resend')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(fs.readFileSync(video), SOURCES[0].content)
  assert.deepEqual(fs.readFileSync(thumbnail3), SOURCES[4].content)
  assert.equal(hook.requests.length, 2)
})

const SEND_FAILURES = [
  {
    name: 'a 500 reply',
    start: (t) => webhook(t, { status: 500 }),
    status: 500,
    failure: 'replied with status 500',
  },
  {
    name: 'a refused connection',
    start: () => refusedWebhook(),
    status: null,
    failure: 'failed (ECONNREFUSED)',
  },
]

for (const { name, start, status, failure } of SEND_FAILURES) {
  test(`${name} gives exit code 2 and shows no secret`, async (t) => {
    const hook = await start(t)
    const ctx = setup(t)
    writeConfig(ctx, { url: hook.url })
    const result = await handoff(ctx, runArgs(ctx))
    assert.equal(result.status, 2, result.stderr)
    assert.deepEqual(JSON.parse(result.stdout), {
      ok: false,
      status,
      folder: ctx.target,
      host: hook.host,
    })
    assert.ok(result.stderr.includes(`${hook.host} ${failure}`), result.stderr)
    assert.match(result.stderr, /run again with --resend/)
    assertNoLeak(result)
  })
}

test('a redirect gives exit code 2, and the secret header does not move on', async (t) => {
  const other = await webhook(t)
  const hook = await webhook(t, {
    status: 307,
    headers: { location: other.url },
  })
  const ctx = setup(t)
  writeConfig(ctx, { url: hook.url })
  const result = await handoff(ctx, runArgs(ctx))
  assert.equal(result.status, 2, result.stderr)
  assert.equal(JSON.parse(result.stdout).status, 307)
  assert.equal(hook.requests.length, 1)
  assert.equal(other.requests.length, 0)
})
