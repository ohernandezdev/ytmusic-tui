/**
 * Who owns a sign-in's leftovers (red-team N5): a window's profile, a private temp dir. A bare pid
 * isn't enough (a crashed owner's pid gets reused, and the dir is never swept). Each ytm process
 * that owns one listens on a socket (a named pipe on Windows) under a random name, and the dir's
 * `.ytm-owner` file names it. The OS closes it when the process dies, however it dies: a sweep
 * that can't connect knows the owner is gone, pid reused or not.
 */
import { randomBytes } from "node:crypto"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { connect, createServer, type Server } from "node:net"
import { join } from "node:path"
import { PIPE_DIR, runtimeDir, socketFits } from "../paths.ts"

export const OWNER_FILE = ".ytm-owner"

let server: Server | null = null
let mine = ""

/** This process's owner token (its socket's path), listening from now until the process ends. */
export function ownerToken(): string {
  if (mine) return mine
  const name = `ytm-own-${process.pid}-${randomBytes(6).toString("hex")}`
  const inRun = join(runtimeDir(), `${name}.sock`)
  mine = process.platform === "win32" ? `${PIPE_DIR}${name}` : socketFits(inRun) ? inRun : join("/tmp", `${name}.sock`)
  server = createServer((s) => s.destroy())
  // A pipe binds as listen() is called: connectable at once. It never keeps the process alive.
  server.listen(mine)
  server.unref()
  if (process.platform !== "win32") process.once("exit", () => rmSync(mine, { force: true }))
  return mine
}

/** Marks `dir` as this process's. */
export function claim(dir: string): void {
  writeFileSync(join(dir, OWNER_FILE), ownerToken(), { mode: 0o600 })
}

/** Whether the process that claimed `dir` still runs ("none": nobody claimed it). */
export function ownerOf(dir: string): Promise<"mine" | "alive" | "gone" | "none"> {
  let token = ""
  try {
    token = readFileSync(join(dir, OWNER_FILE), "utf8").trim()
  } catch {
    return Promise.resolve("none")
  }
  if (!token) return Promise.resolve("none")
  if (token === mine) return Promise.resolve("mine")
  if (!token.startsWith(PIPE_DIR) && !token.endsWith(".sock")) return Promise.resolve("gone")
  return new Promise((done) => {
    const s = connect(token)
    const timer = setTimeout(() => {
      s.destroy()
      done("alive")
    }, 1000)
    s.once("connect", () => {
      clearTimeout(timer)
      s.destroy()
      done("alive")
    })
    s.once("error", () => {
      clearTimeout(timer)
      done("gone")
    })
  })
}

/**
 * The owner sockets SIGKILLed ytm processes left (their exit hook never ran): files in the runtime
 * dir, which lasts on macOS (C3). One nobody answers on is gone: removed. Windows' pipes go with
 * their process.
 */
export async function sweepOwnerSockets(): Promise<number> {
  if (process.platform === "win32") return 0
  const { readdirSync } = await import("node:fs")
  let n = 0
  for (const dir of [runtimeDir(), "/tmp"]) {
    let entries: string[] = []
    try {
      entries = readdirSync(dir).filter((e) => /^ytm-own-\d+-[0-9a-f]+\.sock$/.test(e))
    } catch {
      continue
    }
    for (const e of entries) {
      const path = join(dir, e)
      if (path === mine) continue
      const answered = await new Promise<boolean>((done) => {
        const s = connect(path)
        const timer = setTimeout(() => (s.destroy(), done(true)), 1000)
        s.once("connect", () => (clearTimeout(timer), s.destroy(), done(true)))
        s.once("error", () => (clearTimeout(timer), done(false)))
      })
      if (!answered) {
        try {
          rmSync(path, { force: true })
          n++
        } catch {
          // Another user's (/tmp): not ours to remove.
        }
      }
    }
  }
  return n
}
