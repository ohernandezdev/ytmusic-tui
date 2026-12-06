import { artistsOf, type Taste } from "./taste.ts"
import type { Track, YTMusic } from "./ytmusic.ts"

export interface Mood {
  name: string
  energy: number
  vocals: "yes" | "low" | "no"
  /** The YT Music "Moods & genres" category it matches. */
  category: string
  seeds: string[]
}

export const MOODS: Mood[] = [
  { name: "focus", energy: 0.5, vocals: "low", category: "Focus", seeds: ["focus", "instrumental", "electronic"] },
  { name: "deep-work", energy: 0.55, vocals: "no", category: "Focus", seeds: ["deep focus", "instrumental", "downtempo"] },
  { name: "debugging", energy: 0.3, vocals: "no", category: "Chill", seeds: ["calm", "ambient", "lo-fi"] },
  { name: "refactor", energy: 0.4, vocals: "no", category: "Chill", seeds: ["lo-fi beats", "chillhop"] },
  { name: "writing", energy: 0.35, vocals: "low", category: "Chill", seeds: ["acoustic", "piano", "chill"] },
  { name: "shipping", energy: 0.75, vocals: "yes", category: "Energize", seeds: ["upbeat", "indie electronic"] },
  { name: "celebrate", energy: 0.9, vocals: "yes", category: "Party", seeds: ["upbeat"] },
  { name: "late-night", energy: 0.35, vocals: "low", category: "Chill", seeds: ["late night", "synthwave", "chill"] },
  { name: "incident", energy: 0.15, vocals: "no", category: "Sleep", seeds: ["ambient", "drone"] },
  { name: "break", energy: 0.7, vocals: "yes", category: "Feel good", seeds: ["favorites"] },
]

export function findMood(name: string): Mood | undefined {
  return MOODS.find((m) => m.name === name.toLowerCase())
}

export interface MoodContext {
  music: YTMusic
  taste: Taste | null
  /** Ids to leave out: played in the last 7 days, disliked, the current track. */
  exclude: Set<string>
  /** The mood before this one, for celebrate. */
  previous: string | null
}

const WANT = 12
const CALM_WORDS = [
  "instrumental", "lofi", "lo-fi", "lo fi", "ambient", "piano", "chill", "calm", "beats", "acoustic", "study", "focus",
  "relax", "downtempo", "synthwave", "drone", "meditation", "sleep", "jazz", "classical", "soundtrack", "score",
]

/**
 * Whether a track from a taste or radio source fits a mood: any track for moods with vocals; for
 * low-vocal or instrumental moods, only tracks whose title, album or artist says so, since
 * "<artist> calm" mostly finds that artist's usual songs.
 */
export function fits(track: Track, mood: Mood): boolean {
  if (mood.vocals === "yes") return true
  const text = `${track.title} ${track.album} ${track.artists}`.toLowerCase()
  const words = [...CALM_WORDS, ...mood.seeds.map((s) => s.toLowerCase())]
  return words.some((w) => text.includes(w))
}

/**
 * Builds the 12 tracks a mood plays next. Sources: taste artists × the mood's seeds (song search),
 * the matching "Moods & genres" playlist, and the radio of a top taste track that fits. Deduped,
 * filtered, then interleaved by taste weight.
 */
export async function resolveMood(mood: Mood, ctx: MoodContext): Promise<Track[]> {
  const { music, taste } = ctx
  const weightOf = (track: Track) => {
    let w = 0
    for (const name of artistsOf(track.artists)) {
      const found = taste?.artists.find((a) => a.name.toLowerCase() === name.toLowerCase())
      if (found) w = Math.max(w, found.weight)
    }
    return w
  }
  const topArtists = (taste?.artists ?? []).slice(0, 4).map((a) => a.name)

  if (mood.name === "break") {
    const liked = await music.playlist("VLLM", "playlist", 200).then((p) => p.tracks).catch(() => [] as Track[])
    return pick([shuffle(liked)], ctx.exclude, weightOf)
  }

  const sources: Track[][] = []
  const tasks: Promise<void>[] = []
  // Taste artists × seeds.
  const seeds = mood.seeds.slice(0, 2)
  for (const artist of topArtists.slice(0, 3)) {
    for (const seed of seeds.slice(0, 1)) {
      tasks.push(
        music
          .search(`${artist} ${seed}`)
          .then((list) => void sources.push(list.filter((t) => fits(t, mood)).slice(0, 6)))
          .catch(() => undefined),
      )
    }
  }
  // Seeds alone, so a mood works without taste.
  for (const seed of seeds) {
    tasks.push(
      music
        .search(`${seed} ${mood.vocals === "no" ? "instrumental" : ""}`.trim())
        .then((list) => void sources.push(list.slice(0, 8)))
        .catch(() => undefined),
    )
  }
  // The matching YT Music mood playlist.
  tasks.push(
    (async () => {
      const categories = await music.moodsAndGenres()
      const category = categories.find((c) => c.title.toLowerCase() === mood.category.toLowerCase())
      if (!category) return
      const playlists = await music.categoryPlaylists(category.browseId, category.params)
      const chosen = playlists[Math.floor(Math.random() * Math.min(4, playlists.length))]
      if (!chosen) return
      const view = await music.playlist(chosen.id, "playlist", 60)
      sources.push(shuffle(view.tracks).slice(0, 15))
    })().catch(() => undefined),
  )
  // The radio of a top taste track that fits.
  if (topArtists[0]) {
    tasks.push(
      (async () => {
        const hits = await music.search(`${topArtists[0]} ${mood.seeds[0] ?? ""}`.trim())
        const seed = hits.find((t) => !ctx.exclude.has(t.id) && fits(t, mood))
        if (!seed) return
        const radio = await music.upNext(seed.id)
        sources.push(radio.filter((t) => fits(t, mood)).slice(0, 12))
      })().catch(() => undefined),
    )
  }
  await Promise.all(tasks)

  if (mood.name === "celebrate") {
    const upbeat = sources.flat().filter((t) => weightOf(t) > 0 && !ctx.exclude.has(t.id))
    const one = upbeat[0] ?? sources.flat().find((t) => !ctx.exclude.has(t.id))
    const back = ctx.previous && ctx.previous !== "celebrate" ? findMood(ctx.previous) : undefined
    const rest = back ? await resolveMood(back, { ...ctx, exclude: new Set([...ctx.exclude, ...(one ? [one.id] : [])]) }) : []
    return [...(one ? [one] : []), ...rest].slice(0, WANT)
  }
  return pick(sources, ctx.exclude, weightOf)
}

/** Deduped and filtered, each source sorted by taste weight, then taken in turns. */
function pick(sources: Track[][], exclude: Set<string>, weightOf: (t: Track) => number): Track[] {
  const seen = new Set<string>()
  const lists = sources
    .map((list) =>
      list
        .filter((t) => t.duration === 0 || (t.duration >= 60 && t.duration <= 900))
        .sort((a, b) => weightOf(b) - weightOf(a)),
    )
    .sort((a, b) => (b[0] ? weightOf(b[0]) : 0) - (a[0] ? weightOf(a[0]) : 0))
  const out: Track[] = []
  for (let round = 0; out.length < WANT && lists.some((l) => l.length > round); round++) {
    for (const list of lists) {
      const track = list[round]
      if (!track || seen.has(track.id) || exclude.has(track.id)) continue
      seen.add(track.id)
      out.push(track)
      if (out.length >= WANT) break
    }
  }
  return out
}

function shuffle<T>(list: T[]): T[] {
  const copy = list.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
  }
  return copy
}
