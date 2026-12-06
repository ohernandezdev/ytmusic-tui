import { appendFileSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { stateDir } from "./paths.ts"
import { normalizeName, type Track, type YTMusic } from "./ytmusic.ts"

export interface HistoryEntry {
  id: string
  title: string
  artists: string
  album: string
  duration: number
  /** ISO times. */
  start: string
  end: string
  /** Seconds heard. */
  played: number
  skipped: boolean
  source: "user" | "agent"
}

export interface Taste {
  updatedAt: string
  artists: { name: string; weight: number }[]
  disliked: string[]
  recent: { id: string; title: string; artists: string }[]
  /** Every artist in the library, likes and history (normalized names): who counts as "his". */
  known?: string[]
  /** The ids of the songs in his liked songs and playlists. */
  libraryIds?: string[]
  /** His liked songs (the first 300), for radio seeds. */
  liked?: { id: string; title: string; artists: string; duration: number }[]
  /** His library playlists' names. */
  playlists?: string[]
}

const DAY = 86_400_000

function historyPath(): string {
  return join(stateDir(), "history.jsonl")
}

function tastePath(): string {
  return join(stateDir(), "taste.json")
}

export function appendHistory(entry: HistoryEntry): void {
  try {
    appendFileSync(historyPath(), JSON.stringify(entry) + "\n", { mode: 0o600 })
  } catch {
    // History is best effort.
  }
}

export function readHistory(): HistoryEntry[] {
  try {
    return readFileSync(historyPath(), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        try {
          return JSON.parse(line) as HistoryEntry
        } catch {
          return null
        }
      })
      .filter((e): e is HistoryEntry => e !== null)
  } catch {
    return []
  }
}

/** Each artist of a track's `artists` text ("A, B & C"). */
export function artistsOf(text: string): string[] {
  return text
    .split(/,|&| and | feat\.? | ft\.? | x /i)
    .map((a) => a.trim())
    .filter((a) => a && a.length < 80)
}

export function loadTaste(): Taste | null {
  try {
    return JSON.parse(readFileSync(tastePath(), "utf8")) as Taste
  } catch {
    return null
  }
}

export function tasteIsStale(taste: Taste | null): boolean {
  return !taste || !taste.known || Date.now() - Date.parse(taste.updatedAt) > DAY
}

/** Track ids skipped under 30 s at least twice. */
export function dislikedIds(history: HistoryEntry[]): string[] {
  const counts = new Map<string, number>()
  for (const e of history) if (e.skipped && e.played < 30) counts.set(e.id, (counts.get(e.id) ?? 0) + 1)
  return [...counts].filter(([, n]) => n >= 2).map(([id]) => id)
}

/**
 * Builds the taste from the library and local history: liked songs ×3, library playlists ×1,
 * local plays in the last 90 days ×2, a skip under 30 s −1. Kept local, never sent anywhere.
 */
export async function buildTaste(music: YTMusic | null): Promise<Taste> {
  const weights = new Map<string, number>()
  const known = new Set<string>()
  const libraryIds = new Set<string>()
  const liked: NonNullable<Taste["liked"]> = []
  const playlistNames: string[] = []
  const add = (artists: string, weight: number) => {
    for (const name of artistsOf(artists)) {
      weights.set(name, (weights.get(name) ?? 0) + weight)
      known.add(normalizeName(name))
    }
  }
  if (music?.signedIn) {
    try {
      const view = await music.playlist("VLLM", "playlist", 300)
      for (const t of view.tracks) {
        add(t.artists, 3)
        libraryIds.add(t.id)
        liked.push({ id: t.id, title: t.title, artists: t.artists, duration: t.duration })
      }
    } catch {
      // No liked songs.
    }
    try {
      const playlists = (await music.library()).filter((p) => p.id !== "VLLM").slice(0, 12)
      for (const p of playlists) {
        playlistNames.push(p.name)
        try {
          const view = await music.playlist(p.id, "playlist", 100)
          for (const t of view.tracks) {
            add(t.artists, 1)
            libraryIds.add(t.id)
          }
        } catch {
          // Skip this playlist.
        }
      }
    } catch {
      // No library.
    }
  }
  const history = readHistory()
  const since = Date.now() - 90 * DAY
  for (const e of history) {
    if (Date.parse(e.start) < since) continue
    add(e.artists, e.skipped && e.played < 30 ? -1 : 2)
  }
  const artists = [...weights]
    .filter(([, w]) => w > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 20)
    .map(([name, weight]) => ({ name, weight }))
  const recent = history
    .slice(-20)
    .reverse()
    .map((e) => ({ id: e.id, title: e.title, artists: e.artists }))
  for (const e of history) for (const name of artistsOf(e.artists)) known.add(normalizeName(name))
  const taste: Taste = {
    updatedAt: new Date().toISOString(),
    artists,
    disliked: dislikedIds(history),
    recent,
    known: [...known],
    libraryIds: [...libraryIds],
    liked,
    playlists: playlistNames,
  }
  try {
    writeFileSync(tastePath(), JSON.stringify(taste, null, 2) + "\n", { mode: 0o600 })
  } catch {
    // Kept in memory only.
  }
  return taste
}

/** Ids played in the last `days` days. */
export function playedSince(history: HistoryEntry[], days: number): Set<string> {
  const since = Date.now() - days * DAY
  return new Set(history.filter((e) => Date.parse(e.start) >= since).map((e) => e.id))
}

export function toEntry(track: Track, start: number, end: number, played: number, skipped: boolean, source: "user" | "agent"): HistoryEntry {
  return {
    id: track.id,
    title: track.title,
    artists: track.artists,
    album: track.album,
    duration: track.duration,
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    played: Math.round(played),
    skipped,
    source,
  }
}
