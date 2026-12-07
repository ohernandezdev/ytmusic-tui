/**
 * Arcade's local file, ${XDG_STATE_HOME:-~/.local/state}/ytm/arcade.json: the calibration offset,
 * the last difficulty, and each song's best result (by videoId).
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { stateDir } from "../paths.ts"
import type { Difficulty } from "./game.ts"

export interface Best {
  title: string
  artists: string
  score: number
  maxCombo: number
  accuracy: number
  grade: "S" | "A" | "B" | "C"
  difficulty: Difficulty
  at: string
}

export interface ArcadeFile {
  offsetMs: number
  difficulty: Difficulty
  /** The lanes' keys, low to high (Mobile's 3 lanes take the first three). */
  keys: string
  best: Record<string, Best>
}

export const DEFAULT_KEYS = "dfjk"

/** Four different printable characters (letters, digits, punctuation), lower-cased. */
export function validKeys(keys: string): string | null {
  const k = [...keys.toLowerCase()]
  return k.length === 4 && new Set(k).size === 4 && k.every((c) => /^[\x21-\x7e]$/.test(c) && c !== " ") ? k.join("") : null
}

const path = () => join(stateDir(), "arcade.json")

export function loadArcade(): ArcadeFile {
  try {
    const raw = JSON.parse(readFileSync(path(), "utf8")) as Partial<ArcadeFile>
    return { offsetMs: Number(raw.offsetMs) || 0, difficulty: raw.difficulty === "easy" || raw.difficulty === "hard" ? raw.difficulty : "normal", keys: validKeys(String(raw.keys ?? "")) ?? DEFAULT_KEYS, best: raw.best && typeof raw.best === "object" ? raw.best : {} }
  } catch {
    return { offsetMs: 0, difficulty: "normal", keys: DEFAULT_KEYS, best: {} }
  }
}

function save(file: ArcadeFile): void {
  const p = path()
  writeFileSync(`${p}.tmp`, JSON.stringify(file, null, 2), { mode: 0o600 })
  renameSync(`${p}.tmp`, p)
}

/** Records a result; true when it's the song's new best (a higher score). */
export function recordResult(id: string, best: Best): boolean {
  const file = loadArcade()
  const old = file.best[id]
  if (old && old.score >= best.score) return false
  file.best[id] = best
  save(file)
  return true
}

export function saveArcadeSettings(patch: Partial<Pick<ArcadeFile, "offsetMs" | "difficulty" | "keys">>): void {
  save({ ...loadArcade(), ...patch })
}

/** The bests, highest score first. */
export function bestScores(): (Best & { id: string })[] {
  return Object.entries(loadArcade().best)
    .map(([id, b]) => ({ id, ...b }))
    .sort((a, b) => b.score - a.score)
}
