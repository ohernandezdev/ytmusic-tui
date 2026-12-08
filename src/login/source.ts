/**
 * Where the sign-in came from (docs/qa-round/login-picker.md §2.3): a browser profile, ytm's own
 * window, or a cookies.txt. Kept beside the cookies; Settings › Account and `ytm doctor` say it.
 */
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { configDir, writePrivate } from "../config.ts"
import { encodeProfile } from "./model.ts"

/** The sign-in's source: a browser profile, ytm's own window, or a cookies.txt (a file or pasted). */
export type LoginSource = { kind: "browser"; browser: string; profile: string; name: string } | { kind: "window"; browser: string } | { kind: "file" }

export const sourceFile = () => join(configDir(), "login-source.json")

export function saveSource(source: LoginSource): void {
  writePrivate(sourceFile(), JSON.stringify(source) + "\n")
  // `ytm doctor` offers to sign in again from this profile (as `--browser` takes it, never a path).
  // As --browser takes it, safe in any shell (model.ts profileId; red-team N3).
  if (source.kind === "browser") writePrivate(join(configDir(), "login-browser"), source.profile ? `${source.browser}:${encodeProfile(source.profile)}` : source.browser)
}

/** The saved sign-in's source, or null (none, or signed in before ytm kept it). */
export function loginSource(): LoginSource | null {
  try {
    const s = JSON.parse(readFileSync(sourceFile(), "utf8")) as LoginSource
    return s && typeof s === "object" && "kind" in s ? s : null
  } catch {
    return null
  }
}

