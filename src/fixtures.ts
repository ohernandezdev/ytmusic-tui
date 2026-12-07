/**
 * Recorded HTTP for the deterministic tests (`npm test`): with YTM_FIXTURES=record every request
 * the app makes (YouTube Music's InnerTube, thumbnails) is answered by the network and saved under
 * YTM_FIXTURES_DIR; with YTM_FIXTURES=replay it is answered from there and never reaches the
 * network. A request with no recording fails, and its key goes to `misses.log` beside the
 * recordings (re-record: `npm run fixtures:record`). Off (the default), nothing changes.
 *
 * Recordings are made signed out, with the demo account for everything account-shaped: no cookie
 * and no one's library is ever in them.
 */
import { createHash } from "node:crypto"
import { appendFileSync, createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Readable } from "node:stream"
import { createGunzip, gzipSync } from "node:zlib"

type Mode = "record" | "replay"

/** Body fields that change from request to request for the same answer. */
const VOLATILE = new Set(["context", "playbackContext", "cpn", "serviceIntegrityDimensions", "attestationRequest", "racyCheckOk", "contentCheckOk"])
/** Query parameters that don't change the answer. */
const VOLATILE_PARAMS = new Set(["prettyPrint", "alt", "key", "t", "cpn", "rn"])

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .filter((k) => !VOLATILE.has(k))
        .sort()
        .map((k) => [k, sorted((value as Record<string, unknown>)[k])]),
    )
  }
  return value
}

/** What identifies a request's answer: method, host, path, stable parameters and body. */
export function fixtureKey(method: string, url: string, body: string): string {
  const u = new URL(url)
  const params = [...u.searchParams.entries()].filter(([k]) => !VOLATILE_PARAMS.has(k)).sort(([a], [b]) => a.localeCompare(b))
  let payload = body
  if (body.startsWith("{")) {
    try {
      payload = JSON.stringify(sorted(JSON.parse(body)))
    } catch {
      // Not JSON after all: the text as it is.
    }
  }
  return `${method.toUpperCase()} ${u.host}${u.pathname}${params.length ? `?${new URLSearchParams(params)}` : ""}${payload ? ` ${payload}` : ""}`
}

/** A recording: `<hash>.json` (key, status, headers) and `<hash>.gz`, the body's bytes gzipped. */
interface Meta {
  key: string
  status: number
  headers: Record<string, string>
}

/** What only a signed-in answer holds: the account menu, the account list, a session cookie. */
const ACCOUNT = /"accountName"|"activeAccountHeaderRenderer"|"accountItem"|SAPISID|__Secure-3PSID/

const KEPT_HEADERS = ["content-type", "content-encoding-original"]

function fileOf(dir: string, key: string): string {
  return join(dir, createHash("sha256").update(key).digest("hex").slice(0, 24))
}

async function bodyText(input: RequestInfo | URL, init?: RequestInit): Promise<string> {
  const body = init?.body ?? (input instanceof Request ? await input.clone().text() : undefined)
  if (body === undefined || body === null) return ""
  if (typeof body === "string") return body
  if (body instanceof URLSearchParams) return body.toString()
  if (body instanceof ArrayBuffer || ArrayBuffer.isView(body)) return Buffer.from(body as ArrayBuffer).toString("utf8")
  return String(body)
}

let installed = false

/** Wraps globalThis.fetch per YTM_FIXTURES (once a process; nothing when it isn't set). */
export function installFixtures(env: NodeJS.ProcessEnv = process.env): void {
  const mode = env.YTM_FIXTURES as Mode | undefined
  if (installed || (mode !== "record" && mode !== "replay")) return
  // The checkout's test/fixtures/http unless a test names another.
  const dir = env.YTM_FIXTURES_DIR || join(import.meta.dirname, "..", "test", "fixtures", "http")
  installed = true
  // The same choices every run (a mood's seed artists, a shuffle): the same requests to answer.
  let seed = Number(env.YTM_FIXTURES_SEED ?? 1) >>> 0
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) >>> 0
    let t = seed
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const real = globalThis.fetch.bind(globalThis)
  mkdirSync(dir, { recursive: true })
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input)
    // The tests' own local servers (songs, fonts) are theirs to answer.
    if (/^https?:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) return real(input, init)
    // Signed in, nothing is recorded or replayed: a recording must never hold an account's data.
    const sent = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    if (sent.has("cookie") || sent.has("authorization")) throw new Error(`a signed-in request under YTM_FIXTURES (recordings are signed out): ${url.slice(0, 120)}`)
    const method = init?.method ?? (input instanceof Request ? input.method : "GET")
    const key = fixtureKey(method, url, await bodyText(input, init))
    const file = fileOf(dir, key)
    if (mode === "replay" || existsSync(`${file}.json`)) {
      if (!existsSync(`${file}.json`)) {
        try {
          appendFileSync(join(dir, "..", "misses.log"), `${key.slice(0, 2000)}\n`)
        } catch {
          // Reported by the error below anyway.
        }
        throw new Error(`no recording for ${key.slice(0, 300)} (npm run fixtures:record)`)
      }
      // A network's pace (100 ms an answer unless YTM_FIXTURES_DELAY says otherwise): answers that
      // all landed at once made the TUI's memory peak 20 MB over what the real network gives (126
      // against 105 MB; 101 MB with 150 ms).
      await new Promise((r) => setTimeout(r, Number(env.YTM_FIXTURES_DELAY ?? 100)))
      const meta = JSON.parse(readFileSync(`${file}.json`, "utf8")) as Meta
      // Streamed as the network streams it (one whole buffer per answer cost the daemon 30–60 MB).
      const body = meta.status === 204 || meta.status === 304 ? null : (Readable.toWeb(createReadStream(`${file}.gz`).pipe(createGunzip())) as ReadableStream)
      return new Response(body, { status: meta.status, headers: meta.headers })
    }
    const response = await real(input, init)
    const bytes = Buffer.from(await response.arrayBuffer())
    const headers: Record<string, string> = {}
    for (const h of KEPT_HEADERS) {
      const v = response.headers.get(h)
      if (v) headers[h] = v
    }
    // Belt and braces: anything account-shaped is refused, never written.
    if (/\/account\//.test(key) || ACCOUNT.test(bytes.toString("latin1"))) throw new Error(`an account's data in a recording, refused: ${key.slice(0, 120)}`)
    const meta: Meta = { key, status: response.status, headers }
    writeFileSync(`${file}.gz`, gzipSync(bytes, { level: 9 }))
    writeFileSync(`${file}.json`, `${JSON.stringify(meta)}\n`)
    return new Response(response.status === 204 || response.status === 304 ? null : bytes, { status: response.status, headers })
  }
}
