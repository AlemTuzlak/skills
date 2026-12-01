#!/usr/bin/env node
// Hand the YouTube publish package to Grok Bot. The script copies the files
// of <OUT>/publish.json to a OneDrive folder. Then it sends a POST to the
// webhook of the Grok Bot routine. No dependencies: Node 22 or later.
//
// Usage:
//   node handoff.mjs <OUT> [--dry-run] [--resend] [--onedrive <dir>] [--config <file>]
//
// Steps:
//   1. Check <OUT>/publish.json with the checks of `package.mjs check`.
//   2. Read the webhook config from --config <file>, or by default from
//      ~/.config/youtube-publish/webhook.json. The file holds:
//      { "url": "https://...", "headers": { "<Header-Name>": "<secret>" }, "oneDriveDir": "optional" }
//   3. Find the OneDrive folder: --onedrive, then "oneDriveDir" in the config,
//      then the environment variables OneDrive, OneDriveConsumer and
//      OneDriveCommercial. The files go to <OneDrive>/YouTube Publish/<id>/.
//   4. Make sure that the drive has the size of the files plus 1 GiB free.
//   5. Hash each file with SHA-256.
//   6. Copy the files with flat names: video.mp4, captions.srt, and
//      thumbnail-1 to thumbnail-3 (each thumbnail keeps its extension). Then
//      write publish.json with the flat names and a "files" list. publish.json
//      comes last, so Grok Bot never sees it before the files.
//   7. Send { "id", "folder", "manifest", "files" } to the webhook. Then print
//      { "ok", "status", "folder", "host" }.
//
// --dry-run  No copy and no POST. Print the plan and the webhook body. A dry
//            run works without the config file.
// --resend   If the target folder has publish.json and each file with the
//            right size, skip the copy. Then send the POST again.
//
// The output never shows the full webhook URL or a header value. It shows
// only the host of the URL.
//
// Exit codes: 0 the webhook replied with a 2xx status, or the dry run printed
// its plan. 1 an error in the input, the config or the package. 2 a webhook
// error: a reply that is not 2xx, a network error, or no reply in 30 s.
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync, statSync, statfsSync } from 'node:fs'
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { isObject, loadPackage } from './package.mjs'

const FOLDER_ROOT = 'YouTube Publish'
const MANIFEST = 'publish.json'
const VIDEO_NAME = 'video.mp4'
const CAPTIONS_NAME = 'captions.srt'
const GIB = 1024 ** 3
// The copy leaves at least this much space free on the drive.
const SPARE_BYTES = GIB
const TIMEOUT_MS = 30_000
const NO_HOST = '(invalid URL)'
const ONEDRIVE_VARIABLES = [
  'OneDrive',
  'OneDriveConsumer',
  'OneDriveCommercial',
]
// http:// is only for a test webhook on this computer. A secret header goes
// to another computer only over https://.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
// PowerShell writes a byte order mark (U+FEFF) at the start of a UTF-8 file.
const BOM = 0xfeff
// An error code from Node, for example ECONNREFUSED. It has no URL in it.
const ERROR_CODE = /^[A-Z0-9_]+$/
const CLI_OPTIONS = {
  'dry-run': { type: 'boolean', default: false },
  resend: { type: 'boolean', default: false },
  onedrive: { type: 'string' },
  config: { type: 'string' },
}
const CONFIG_SHAPE = `The config file holds JSON in this shape:
{
  "url": "https://...",
  "headers": { "<Header-Name>": "<secret>" },
  "oneDriveDir": "optional: the OneDrive folder"
}`
const USAGE = `Usage:
  node handoff.mjs <OUT> [--dry-run] [--resend] [--onedrive <dir>] [--config <file>]`

/**
 * Finds the OneDrive folder for the handoff. The order is: `flag` (the value
 * of --onedrive), then `config.oneDriveDir`, then the environment variables
 * `OneDrive`, `OneDriveConsumer` and `OneDriveCommercial`. An empty value, or
 * a value of only spaces, does not count. The result is the first folder
 * path, or null when no source has one.
 *
 * @example
 * resolveOneDriveDir({ flag: undefined, config, env: process.env })
 *
 * @param {object} sources
 * @param {string | undefined} sources.flag The value of --onedrive.
 * @param {{ oneDriveDir?: string | null } | null} sources.config The webhook config, or null when there is no config.
 * @param {Record<string, string | undefined>} sources.env The environment variables, for example `process.env`.
 */
export function resolveOneDriveDir({ flag, config, env }) {
  const values = [
    flag,
    config?.oneDriveDir,
    ...ONEDRIVE_VARIABLES.map((name) => env[name]),
  ]
  return values.find(hasText) ?? null
}

/**
 * Gives only the host of a URL, with the port when the URL has one: for
 * example `api.example.com` or `127.0.0.1:8080`. The path, the query, the
 * user name and the password never show. For text that is not a URL with a
 * host, the result is `(invalid URL)`, never the text.
 *
 * @example
 * hostOf('https://api.example.com/hooks/abc?token=xyz') // 'api.example.com'
 *
 * @param {string} url The webhook URL.
 */
export function hostOf(url) {
  return parseUrl(url)?.host || NO_HOST
}

/**
 * Builds the JSON body of the webhook POST. Grok Bot reads it:
 *
 * - `id`: the package id.
 * - `folder`: the folder in OneDrive, `YouTube Publish/<id>`, with a forward
 *   slash on each system.
 * - `manifest`: `publish.json`, the package file in that folder.
 * - `files`: `{ name, bytes, sha256 }` of each file with its flat name, in
 *   this order: `video.mp4`, `captions.srt`, then `thumbnail-1` to
 *   `thumbnail-3`, each with the extension of its source file. The list does
 *   not have publish.json.
 *
 * @example
 * buildWebhookBody(pkg, {
 *   'final.mp4': { bytes: 734003200, sha256: '9f86d0...' },
 *   'transcript.srt': { bytes: 18234, sha256: '60303a...' },
 *   // and one entry for each thumbnail
 * })
 *
 * @param {object} pkg The package from <OUT>/publish.json.
 * @param {Record<string, { bytes: number, sha256: string }>} files The size and the SHA-256 of each file, by its path in publish.json.
 */
export function buildWebhookBody(pkg, files) {
  return {
    id: pkg.id,
    folder: `${FOLDER_ROOT}/${pkg.id}`,
    manifest: MANIFEST,
    files: fileList(pkg, files),
  }
}

/**
 * Gives the SHA-256 of a file as hex text. The file streams in chunks, so a
 * video of several GB never goes into memory at one time.
 *
 * @example
 * await sha256File('C:\\Videos\\out\\final.mp4')
 *
 * @param {string} file The path of the file.
 */
export async function sha256File(file) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}

/**
 * Compares the free space on a drive with the space that the copy needs: the
 * size of the files plus 1 GiB. The result has the 2 sizes in GB (1024^3
 * bytes, as Windows shows them) with 2 decimals, and `enough`.
 *
 * @example
 * checkSpace({ bytes: 5_000_000_000, free: 11_800_000_000 })
 * // { neededGB: 5.66, freeGB: 10.99, enough: true }
 *
 * @param {object} space
 * @param {number} space.bytes The size of all the files, in bytes.
 * @param {number} space.free The free bytes on the drive.
 */
export function checkSpace({ bytes, free }) {
  const needed = bytes + SPARE_BYTES
  return {
    neededGB: gigabytes(needed),
    freeGB: gigabytes(free),
    enough: free >= needed,
  }
}

// Each file of the package and its flat name in the OneDrive folder, in the
// order for Grok Bot: the video, the captions, then thumbnails 1 to 3.
function flatFiles(pkg) {
  const thumbnails = pkg.pairs.map((pair, i) => ({
    source: pair.thumbnail,
    name: `thumbnail-${i + 1}${path.extname(pair.thumbnail)}`,
  }))
  return [
    { source: pkg.video, name: VIDEO_NAME },
    { source: pkg.captions.file, name: CAPTIONS_NAME },
    ...thumbnails,
  ]
}

// The "files" list for Grok Bot: the flat name, the size and the SHA-256 of
// each file.
function fileList(pkg, files) {
  return flatFiles(pkg).map(({ source, name }) => ({
    name,
    bytes: files[source].bytes,
    sha256: files[source].sha256,
  }))
}

// publish.json for the OneDrive folder: the package with the flat names, and
// the "files" list at the end.
function flatPackage(pkg, files) {
  const [video, captions, ...thumbnails] = flatFiles(pkg)
  return {
    ...pkg,
    video: video.name,
    captions: { ...pkg.captions, file: captions.name },
    pairs: pkg.pairs.map((pair, i) => ({
      ...pair,
      thumbnail: thumbnails[i].name,
    })),
    files: fileList(pkg, files),
  }
}

function gigabytes(bytes) {
  return Math.round((bytes / GIB) * 100) / 100
}

function hasText(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function parseUrl(text) {
  try {
    return new URL(text)
  } catch {
    return null
  }
}

function withoutBom(text) {
  return text.charCodeAt(0) === BOM ? text.slice(1) : text
}

// The default place of the webhook config, outside of each repo.
function defaultConfigFile() {
  return path.join(os.homedir(), '.config', 'youtube-publish', 'webhook.json')
}

// Reads the webhook config file. The result is { config }, { missing: true }
// when there is no file, or { problem } for a bad file. A problem names a
// field, never text from the file, because the file holds secrets.
// (JSON.parse puts the bad text in its error message.)
function readConfig(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return { missing: true }
    return { problem: `it cannot be read (${error.code})` }
  }
  let config
  try {
    config = JSON.parse(withoutBom(text))
  } catch {
    return { problem: 'it is not valid JSON' }
  }
  const problem = configProblem(config)
  return problem === null ? { config } : { problem }
}

// What is wrong with the config, or null when it is good.
function configProblem(config) {
  if (!isObject(config)) return 'it must hold a JSON object'
  if (!isWebhookUrl(config.url)) {
    return '"url" must be an https:// URL (http:// only for localhost)'
  }
  if (!isHeaderMap(config.headers)) {
    return '"headers" must map each header name to a text value (a name has no spaces, a value has no line breaks)'
  }
  const folder = config.oneDriveDir
  const isFolderOk =
    folder === undefined || folder === null || typeof folder === 'string'
  if (!isFolderOk) return '"oneDriveDir" must be the path of a folder'
  return null
}

function isWebhookUrl(text) {
  const url = parseUrl(text)
  if (url === null) return false
  const isLocalHttp = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname)
  return url.protocol === 'https:' || isLocalHttp
}

// Headers checks each name and value as fetch does. Its error message has
// the bad value in it, so this check gives only true or false.
function isHeaderMap(headers) {
  const hasTextValues =
    isObject(headers) &&
    Object.values(headers).every((value) => typeof value === 'string')
  if (!hasTextValues) return false
  try {
    new Headers(headers)
    return true
  } catch {
    return false
  }
}

// The webhook config, or null when a dry run has no config file. It stops
// for a bad config, and for a missing config in a real run.
function webhookConfig(file, { dryRun }) {
  const read = readConfig(file)
  if (read.problem !== undefined) {
    fail(
      `the webhook config ${file} is not valid: ${read.problem}.\n${CONFIG_SHAPE}`,
    )
  }
  if (!read.missing) return read.config
  if (!dryRun) fail(`there is no webhook config at ${file}.\n${CONFIG_SHAPE}`)
  note(
    `there is no webhook config at ${file}. The real run needs it.\n${CONFIG_SHAPE}`,
  )
  return null
}

// The package from <OUT>/publish.json. It stops when the package has errors.
function readyPackage(out) {
  const { pkg, errors } = loadPackage(out)
  if (errors.length > 0) {
    const list = errors.map((error) => `- ${error}`).join('\n')
    fail(
      `publish.json in ${out} is not ready. Fix these errors, then run again:\n${list}`,
    )
  }
  return pkg
}

// The OneDrive folder. It stops when no source gives a folder, or when the
// folder does not exist.
function oneDriveFolder({ flag, config, configFile }) {
  const folder = resolveOneDriveDir({ flag, config, env: process.env })
  if (folder === null) {
    fail(
      `there is no OneDrive folder. Give it with --onedrive <dir>, with "oneDriveDir" in ${configFile}, or with the OneDrive environment variable.`,
    )
  }
  if (!isFolder(folder)) fail(`the OneDrive folder ${folder} does not exist`)
  return folder
}

function isFolder(folder) {
  try {
    return statSync(folder).isDirectory()
  } catch {
    return false
  }
}

// The size of a file in bytes, or null when there is no file.
function fileSize(file) {
  try {
    const stats = statSync(file)
    return stats.isFile() ? stats.size : null
  } catch {
    return null
  }
}

// The free bytes on the drive of the folder, for the current user.
function freeBytes(folder) {
  const stats = statfsSync(folder)
  return stats.bavail * stats.bsize
}

// The files to copy: the path in publish.json, the full path, the flat name
// and the size.
function measure(out, pkg) {
  return flatFiles(pkg).map(({ source, name }) => {
    const file = path.resolve(out, source)
    return { source, file, name, bytes: statSync(file).size }
  })
}

// The size and the SHA-256 of each file, by its path in publish.json. The
// files go one at a time, so the disk reads one stream.
async function hashFiles(entries) {
  const hashes = []
  for (const { source, file, bytes } of entries) {
    hashes.push([source, { bytes, sha256: await sha256File(file) }])
  }
  return Object.fromEntries(hashes)
}

// True when the target folder has publish.json and each file with its size.
function isComplete(target, entries) {
  const hasManifest = fileSize(path.join(target, MANIFEST)) !== null
  const hasFiles = entries.every(
    ({ name, bytes }) => fileSize(path.join(target, name)) === bytes,
  )
  return hasManifest && hasFiles
}

// Copies the files with their flat names, then writes publish.json. An old
// publish.json goes away first, so the folder never shows a manifest before
// its files are complete.
async function copyPackage({ target, entries, manifest }) {
  await mkdir(target, { recursive: true })
  await rm(path.join(target, MANIFEST), { force: true })
  for (const { file, name } of entries) {
    await copyFile(file, path.join(target, name))
  }
  const text = `${JSON.stringify(manifest, null, 2)}\n`
  await writeFile(path.join(target, MANIFEST), text)
}

// Sends the body to the webhook. The result is { status } for a reply, or
// { status: null, reason } when no reply came. The reason is an error code
// or a timeout, never an error message: fetch puts the URL in some of them.
async function send({ url, headers }, body) {
  const request = new Headers(headers)
  request.set('content-type', 'application/json')
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: request,
      body: JSON.stringify(body),
      // A redirect never takes the secret header to another place.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (error) {
    return { status: null, reason: failureReason(error) }
  }
  // The text of the reply is not necessary. Cancel it, so that the connection
  // closes and the process can stop. A failed cancel changes nothing.
  await response.body?.cancel().catch(() => {})
  return { status: response.status }
}

function failureReason(error) {
  if (error.name === 'TimeoutError') {
    return `no reply in ${TIMEOUT_MS / 1000} s`
  }
  const code = error.cause?.code
  const isCode = typeof code === 'string' && ERROR_CODE.test(code)
  return isCode ? code : 'network error'
}

function print(value) {
  console.log(JSON.stringify(value, null, 2))
}

function note(message) {
  console.error(`[handoff] ${message}`)
}

// Stops the run. main() shows the message and exits with code 1.
function fail(message) {
  throw new Error(message)
}

function cliOptions(argv) {
  let parsed
  try {
    parsed = parseArgs({
      args: argv,
      options: CLI_OPTIONS,
      allowPositionals: true,
    })
  } catch (error) {
    fail(`${error.message}\n${USAGE}`)
  }
  const { values, positionals } = parsed
  if (positionals.length !== 1) fail(`give one output folder\n${USAGE}`)
  return {
    out: positionals[0],
    dryRun: values['dry-run'],
    resend: values.resend,
    onedrive: values.onedrive,
    config: values.config,
  }
}

async function main() {
  const o = cliOptions(process.argv.slice(2))
  const pkg = readyPackage(o.out)
  const configFile = path.resolve(o.config ?? defaultConfigFile())
  const config = webhookConfig(configFile, { dryRun: o.dryRun })
  const oneDrive = oneDriveFolder({ flag: o.onedrive, config, configFile })
  const target = path.join(oneDrive, FOLDER_ROOT, pkg.id)

  const entries = measure(o.out, pkg)
  const copy = !(o.resend && isComplete(target, entries))
  const total = entries.reduce((sum, entry) => sum + entry.bytes, 0)
  const space = checkSpace({ bytes: total, free: freeBytes(oneDrive) })
  if (copy && !space.enough) {
    fail(
      `there is not enough free space for the copy to ${oneDrive}. The copy needs ${space.neededGB.toFixed(2)} GB (the files plus 1 GB), and the drive has ${space.freeGB.toFixed(2)} GB free. Make space on the drive, then run again.`,
    )
  }

  const files = await hashFiles(entries)
  const body = buildWebhookBody(pkg, files)
  const host = config === null ? null : hostOf(config.url)
  if (o.dryRun) {
    const plan = entries.map(({ file, name, bytes }) => ({
      source: file,
      name,
      bytes,
    }))
    print({
      ok: true,
      dryRun: true,
      folder: target,
      copy,
      files: plan,
      space,
      host,
      body,
    })
    return
  }

  if (copy) {
    await copyPackage({ target, entries, manifest: flatPackage(pkg, files) })
  } else {
    note(`${target} has each file with the right size, so the copy is skipped`)
  }
  const reply = await send(config, body)
  const isSent =
    reply.status !== null && reply.status >= 200 && reply.status < 300
  print({ ok: isSent, status: reply.status, folder: target, host })
  if (isSent) return
  const failure =
    reply.status === null
      ? `the POST to the webhook at ${host} failed (${reply.reason})`
      : `the webhook at ${host} replied with status ${reply.status}`
  note(
    `${failure}. The files are in ${target}. To send the webhook again, run again with --resend.`,
  )
  process.exitCode = 2
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename)
) {
  main().catch((error) => {
    note(error.message)
    process.exitCode = 1
  })
}
