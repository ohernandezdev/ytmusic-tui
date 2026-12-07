import type { FeatureStore } from "./features.ts"
import { artistsOf, type Taste } from "./taste.ts"
import { normalizeName, type Track, type YTMusic } from "./ytmusic.ts"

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
  // The sidebar's moods (DESIGN.md §8.1): Focus above, then Coding, Gaming, Workout, Travel.
  { name: "coding", energy: 0.55, vocals: "low", category: "Focus", seeds: ["electronic", "downtempo", "instrumental"] },
  { name: "gaming", energy: 0.8, vocals: "yes", category: "Energize", seeds: ["electronic", "synthwave", "upbeat"] },
  { name: "workout", energy: 0.9, vocals: "yes", category: "Workout", seeds: ["upbeat", "dance"] },
  { name: "travel", energy: 0.6, vocals: "yes", category: "Feel good", seeds: ["road trip", "indie"] },
]

/** The words of a §6.13 reason: the measured energy and the vocals, in English (the TUI translates them). */
export function energyWord(e: number): "calm" | "steady" | "lively" | "intense" {
  return e < 0.3 ? "calm" : e < 0.55 ? "steady" : e < 0.75 ? "lively" : "intense"
}

export function findMood(name: string): Mood | undefined {
  return MOODS.find((m) => m.name === name.toLowerCase())
}

export interface MoodContext {
  music: YTMusic
  taste: Taste | null
  /** Ids to leave out: played in the last 7 days, disliked, the current track. */
  exclude: Set<string>
  /**
   * Songs whose other versions stay out too (QA r3 Now Playing M2: the playing "Get Lucky" came
   * back as its Radio Edit): the playing song, by artist and title without the brackets.
   */
  avoid?: Track[]
  /** The mood before this one, for celebrate. */
  previous: string | null
  /** Audio energy and lyrics, measured and cached per video id. */
  features: FeatureStore
  /** Progress lines, for logs and tests. */
  log?: (line: string) => void
  /** How long the resolution may take, in ms (MOOD_BUDGET_MS by default). */
  budgetMs?: number
}

const WANT = 12

/**
 * The first of `hits` measured within the mood's energy cap, measuring them all at once; null when
 * none fits or `timeoutMs` passes. Mixes aren't songs. Signed out a measurement needs yt-dlp's URL
 * (~3 s): waiting 2.5 s for all four found nothing on a fresh signed-out `ytm mood`.
 */
export function firstWithinCap<T extends { id: string; duration: number }>(mood: Mood, hits: T[], measure: (id: string) => Promise<{ energy: number } | null>, timeoutMs: number): Promise<T | null> {
  const songs = hits.filter((t) => !isMix(t))
  if (!songs.length) return Promise.resolve(null)
  return new Promise((resolve) => {
    let left = songs.length
    let done = false
    const finish = (t: T | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      resolve(t)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
    timer.unref?.()
    for (const t of songs) {
      void measure(t.id)
        .catch(() => null)
        .then((f) => {
          if (withinCap(mood, f?.energy)) finish(t)
          else if (--left === 0) finish(null)
        })
    }
  })
}

/** A DJ mix or a compilation (over 15 min): not a song a mood plays. */
export function isMix(t: { duration: number }): boolean {
  return t.duration > 15 * 60
}

/**
 * The mood's energy is a cap (its energy + 0.2, README): a song plays in a mood only measured at
 * or under it. Unmeasured songs don't (QA r2 M7), and none fill in when the cap leaves fewer than
 * 12: a shorter queue instead.
 */
export function withinCap(mood: Mood, energy: number | undefined): boolean {
  return energy !== undefined && Number.isFinite(energy) && energy <= mood.energy + 0.2
}
/**
 * An agent's ytm_set_mood waits for the whole resolution, and MCP clients give a request 60 s:
 * past this budget nothing more is asked of YouTube, the tracks rank on what's measured. A healthy
 * resolution takes 21–35 s (measured); a stalled request used to hold it until it answered.
 */
export const MOOD_BUDGET_MS = 45_000
/** One request (a page, or a URL plus 20 s of decoded audio): 0.2–2.5 s healthy (measured). */
const CALL_MS = 10_000
/** At least this share of a queue is by his artists or artists like them. */
export const QUALITY = 0.7

/** Content-farm channels and titles: never queued unless the song is in his own library. */
const FARM = /\b(sleep(ing)?|baby|babies|lullab(y|ies)|relaxing music|relaxation|study music|white noise|brown noise|pink noise|rain sounds?|nature sounds|music for|meditation music|spa music|yoga music|asmr|binaural|hz\b|\d+\s*(hours?|hrs?|horas?)\b|full album mix|no copyright|copyright free|royalty free|8d audio|slowed\s*\+?\s*reverb|sped up)\b/i
/** Artist names that are farms, not artists: never used as taste seeds. */
const FARM_ARTIST = /\b(music group|sleep|relax|rain|baby|lullab|meditation|study|white noise|spa\b|nature sounds|ambient music|instrumental queen|moodmode|qdmedia)\b/i

/** Why a track can't be queued, or "" when it can. */
export function blocked(track: Track, taste: Taste | null): string {
  if (track.duration && track.duration < 60) return "under 60 s"
  if (track.duration && track.duration > 720) return "over 12 min"
  const text = `${track.title} ${track.artists} ${track.album}`
  if (FARM.test(text) && !(taste?.libraryIds ?? []).includes(track.id)) return "content farm"
  if (FARM_ARTIST.test(track.artists) && !(taste?.libraryIds ?? []).includes(track.id)) return "content farm"
  return ""
}

interface Candidate {
  track: Track
  reason: string
  /** Whose music it is: his (taste), similar (related), or neither. */
  match: "taste" | "related" | "other"
  base: number
  score: number
  energy?: number
  vocals?: boolean
}

const primary = (t: Track) => normalizeName(artistsOf(t.artists)[0] ?? t.artists)
export const dedupeKey = (t: Track) => `${primary(t)}|${normalizeName(t.title.replace(/\s*[([].*?[)\]]/g, ""))}`

/** Keyword fit to a mood: instrumental, acoustic, live, remix… in the title or album. */
function keywordFit(t: Track, mood: Mood): number {
  const text = `${t.title} ${t.album}`.toLowerCase()
  const has = (re: RegExp) => re.test(text)
  let k = 0
  const calm = has(/instrumental|acoustic|ac[uú]stic|unplugged|desenchufado|piano|ambient|lo-?fi|orchestral|sinf[oó]nic|symphon|strings|guitar version/)
  const lively = has(/remix|club|dance|extended|mix\b|edit\b|vip\b|rework/)
  if (mood.vocals === "no") k += (has(/instrumental/) ? 0.5 : 0) + (calm ? 0.25 : 0)
  if (mood.vocals === "low") k += calm ? 0.25 : 0
  if (mood.energy <= 0.45) k += (calm ? 0.25 : 0) - (lively ? 0.3 : 0)
  if (mood.energy >= 0.7) k += (lively ? 0.25 : 0) + (has(/live|en vivo|ao vivo/) ? 0.1 : 0) - (calm ? 0.35 : 0)
  if (has(/karaoke|cover|tribute|tributo|originally performed|in the style of/)) k -= 1
  return k
}

function official(t: Track): number {
  if (t.videoType === "MUSIC_VIDEO_TYPE_ATV") return 0.2
  if (t.videoType === "MUSIC_VIDEO_TYPE_OMV") return 0.12
  if (t.videoType === "MUSIC_VIDEO_TYPE_UGC") return -0.3
  return 0
}

/** Picks `n` names weighted by weight^0.8, without replacement. */
function weightedPick(items: { name: string; weight: number }[], n: number): string[] {
  const pool = items.map((a) => ({ ...a, w: Math.pow(Math.max(1, a.weight), 0.8) }))
  const out: string[] = []
  while (out.length < n && pool.length) {
    const total = pool.reduce((s, a) => s + a.w, 0)
    let r = Math.random() * total
    let i = 0
    while (i < pool.length - 1 && (r -= pool[i]!.w) > 0) i++
    out.push(pool[i]!.name)
    pool.splice(i, 1)
  }
  return out
}

async function limited<T, R>(items: T[], n: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i]!)
      }
    }),
  )
  return out
}

/**
 * Builds the 12 tracks a mood plays next, from his taste: his artists' songs, artists similar to
 * them (only when they're also in his library or their own similar artists overlap his), radio
 * from his liked songs; filtered by mood (keywords, lyrics, measured audio energy), with
 * content farms blocked and at least 70 % by his or similar artists. Each track says why.
 */
export async function resolveMood(mood: Mood, ctx: MoodContext): Promise<Track[]> {
  const { music, taste } = ctx
  const log = ctx.log ?? (() => undefined)
  const deadline = performance.now() + (ctx.budgetMs ?? MOOD_BUDGET_MS)
  const left = () => deadline - performance.now()
  /** `job`'s answer, or `fallback` once it outlasts CALL_MS or the budget (it isn't waited for). */
  const bounded = <T>(job: () => Promise<T>, fallback: T): Promise<T> => {
    const wait = Math.min(CALL_MS, left())
    if (wait <= 0) return Promise.resolve(fallback)
    return new Promise<T>((resolve) => {
      const timer = setTimeout(() => resolve(fallback), wait)
      job().then(
        (value) => {
          clearTimeout(timer)
          resolve(value)
        },
        () => {
          clearTimeout(timer)
          resolve(fallback)
        },
      )
    })
  }
  const tasteArtists = (taste?.artists ?? []).filter((a) => !FARM_ARTIST.test(a.name))
  const known = new Set([...(taste?.known ?? []), ...tasteArtists.map((a) => normalizeName(a.name))])
  const tasteNames = new Set(tasteArtists.map((a) => normalizeName(a.name)))

  if (mood.name === "break") {
    // His liked songs, measured like any mood's (four at a time) until 12 fit the cap.
    const avoid = new Set((ctx.avoid ?? []).map(dedupeKey))
    const liked = shuffle((taste?.liked ?? []).map((l) => ({ ...l, album: "", thumb: "", year: "" }) as Track)).filter((t) => !ctx.exclude.has(t.id) && !avoid.has(dedupeKey(t)) && !blocked(t, taste))
    const out: Track[] = []
    for (let i = 0; i < liked.length && out.length < WANT && left() > 0; i += 4) {
      const batch = liked.slice(i, i + 4)
      const measured = await Promise.all(batch.map((t) => bounded(() => ctx.features.audio(t.id), null)))
      batch.forEach((t, k) => {
        const f = measured[k]
        if (out.length < WANT && f && withinCap(mood, f.energy)) out.push({ ...t, reason: `from your liked songs · ${energyWord(f.energy)}` })
      })
    }
    ctx.features.save()
    return out
  }

  const pool = new Map<string, Candidate>()
  const seen = new Set<string>((ctx.avoid ?? []).map(dedupeKey))
  const relatedOk = new Map<string, string>() // normalized related name → the seed it's like
  const relatedNames: string[] = []
  const add = (t: Track, reason: string, match: Candidate["match"], base: number, rank: number) => {
    if (ctx.exclude.has(t.id) || pool.has(t.id) || blocked(t, taste) || isMix(t)) return
    const key = dedupeKey(t)
    if (seen.has(key)) return
    seen.add(key)
    pool.set(t.id, { track: t, reason, match, base: base - 0.015 * rank + official(t), score: 0 })
  }
  const matchOf = (t: Track): Candidate["match"] => {
    const names = artistsOf(t.artists).map(normalizeName)
    if (names.some((n) => tasteNames.has(n) || known.has(n))) return "taste"
    if (names.some((n) => relatedOk.has(n))) return "related"
    return "other"
  }

  const usedSeeds = new Set<string>()
  const gather = async (n: number) => {
    const seeds = weightedPick(tasteArtists.filter((a) => !usedSeeds.has(a.name)), n)
    for (const s of seeds) usedSeeds.add(s)
    log(`seeds: ${seeds.join(", ")}`)
    // 1. His artists: their songs, and who's like them.
    // Two artist pages at a time: each parsed page is several MB of youtubei.js nodes in the
    // daemon (four at once spiked its heap by ~30 MB, over its memory budget).
    const pages = await limited(seeds, 2, async (name) => {
      const id = await bounded(() => music.artistId(name), null)
      return id ? await bounded(() => music.artist(id, 25), null) : null
    })
    const relatedTodo: { id: string; name: string; seed: string }[] = []
    pages.forEach((page, i) => {
      if (!page) return
      const seed = seeds[i]!
      page.songs.forEach((t, rank) => {
        // A seed's page lists collaborations too: the reason names whose song it is.
        const own = artistsOf(t.artists).some((a) => normalizeName(a) === normalizeName(seed) || normalizeName(a) === normalizeName(page.name))
        if (own) add(t, `taste: ${seed}`, "taste", 1, rank)
        else if (matchOf(t) === "taste") add(t, `taste: ${artistsOf(t.artists)[0]}`, "taste", 0.95, rank)
        else add(t, `with ${seed}`, "related", 0.85, rank)
      })
      for (const r of page.related.slice(0, 4)) {
        const key = normalizeName(r.name)
        if (!relatedOk.has(key) && !relatedTodo.some((x) => x.id === r.id)) relatedTodo.push({ ...r, seed })
      }
    })
    // Similar artists count only when they're his too, or their own similar artists overlap his.
    const relatedPages = await limited(relatedTodo.slice(0, 12), 2, async (r) => ({ r, page: await bounded(() => music.artist(r.id, 10), null) }))
    for (const { r, page } of relatedPages) {
      if (!page) continue
      const key = normalizeName(r.name)
      const his = known.has(key)
      const overlap = page.related.some((x) => known.has(normalizeName(x.name)) || tasteNames.has(normalizeName(x.name)))
      if (!his && !overlap) {
        log(`similar rejected: ${r.name}`)
        continue
      }
      relatedOk.set(key, r.seed)
      relatedNames.push(page.name || r.name)
      page.songs.forEach((t, rank) => {
        const own = artistsOf(t.artists).some((a) => normalizeName(a) === key || normalizeName(a) === normalizeName(page.name))
        if (!own) {
          if (matchOf(t) === "taste") add(t, `taste: ${artistsOf(t.artists)[0]}`, "taste", 0.9, rank)
          return
        }
        add(t, his ? `taste: ${page.name || r.name}` : `similar to ${r.seed}`, his ? "taste" : "related", his ? 0.95 : 0.8, rank)
      })
    }
  }

  // His and similar artists' instrumental or acoustic versions: the calm songs a low cap needs,
  // before anything generic, and cheap (one search an artist). Each artist once.
  const versioned = new Set<string>()
  /** Searches them; what it returns adds them to the pool (after the pages searched meanwhile). */
  const versions = async (): Promise<() => void> => {
    const names = [...usedSeeds, ...relatedNames].filter((n) => !versioned.has(n)).slice(0, 6)
    for (const n of names) versioned.add(n)
    if (!names.length) return () => undefined
    log(`instrumental and acoustic versions: ${names.join(", ")}`)
    // Added in the names' order, not as the answers come: the same answers, the same queue.
    const found = await limited(names, 4, (name) => bounded(() => music.search(`${name} ${mood.vocals === "no" ? "instrumental" : mood.energy <= 0.45 ? "acústico" : "acoustic"}`), [] as Track[]))
    return () => names.forEach((name, i) => {
      found[i]!.slice(0, 6).forEach((t, rank) => {
        const m = matchOf(t)
        const kind = /instrumental/i.test(t.title) ? " (instrumental)" : /ac[uú]stic|unplugged/i.test(t.title) ? " (acoustic)" : ""
        const who = artistsOf(t.artists)[0] ?? name
        const like = relatedOk.get(normalizeName(who))
        if (m === "taste") add(t, `taste: ${who}${kind}`, m, 0.7, rank)
        else if (m === "related") add(t, `similar to ${like ?? name}${kind}`, m, 0.65, rank)
      })
    })
  }
  // Calm or quiet moods need those versions most: searched while the artist pages load.
  if (mood.vocals !== "yes" || mood.energy <= 0.45) {
    const [, addVersions] = await Promise.all([gather(6), versions()])
    addVersions()
  } else await gather(6)

  // No taste (signed out, nothing played yet): the mood's own searches, so it still gets a queue
  // (a fresh signed-out `ytm mood` queued nothing past its first song). Measured like any other.
  if (!tasteArtists.length) {
    const queries = [mood.seeds.join(" "), ...mood.seeds.map((seed) => `${seed} music`)]
    log(`no taste: searching ${queries.join(" | ")}`)
    await limited(queries, 3, async (q) => {
      const hits = await bounded(() => music.search(q), [] as Track[])
      hits.slice(0, 10).forEach((t, rank) => add(t, `search: ${q}`, "other", 0.6, rank))
    })
  }

  // 2. Radio from two of his liked songs that fit the mood.
  const liked = (taste?.liked ?? []).filter((l) => tasteNames.has(primary({ artists: l.artists } as Track)) || known.has(primary({ artists: l.artists } as Track)))
  const likedFit = liked
    .map((l) => ({ l, k: keywordFit({ ...l, album: "", thumb: "", year: "" }, mood) + Math.random() * 0.3 }))
    .sort((a, b) => b.k - a.k)
    .slice(0, 2)
  const radios = await limited(likedFit, 2, ({ l }) => bounded(() => music.upNext(l.id), [] as Track[]))
  likedFit.forEach(({ l }, i) => {
    radios[i]!.slice(0, 20).forEach((t, rank) => {
      const m = matchOf(t)
      add(t, `radio from ${l.title}`, m, m === "other" ? 0.1 : 0.75, rank)
    })
  })

  // 3. Mood fit: keywords first, then lyrics and measured energy for the 30 best.
  const rank = async (size = 30) => {
    const all = [...pool.values()]
    // Keywords can't lift what isn't his: they count a third for other artists.
    for (const c of all) c.score = c.base + keywordFit(c.track, mood) * (c.match === "other" ? 0.33 : 1)
    all.sort((a, b) => b.score - a.score)
    const perArtist = new Map<string, number>()
    const shortlist: Candidate[] = []
    for (const c of all) {
      // Already measured over the cap: it can't be picked, so it takes no slot from a new one.
      const known = ctx.features.known(c.track.id)
      if (known && Number.isFinite(known.energy) && !withinCap(mood, known.energy)) continue
      const a = primary(c.track)
      if ((perArtist.get(a) ?? 0) >= 4) continue
      perArtist.set(a, (perArtist.get(a) ?? 0) + 1)
      shortlist.push(c)
      if (shortlist.length >= size) break
    }
    // Six at a time: each one an ffmpeg and a 441 kB PCM buffer in the daemon (the memory budget
    // holds: test/memory.test.ts); the cap keeps only measured songs, so measuring is the pace.
    await limited(shortlist, 6, async (c) => {
      // Measured before (this resolution or an earlier one): read, even past the budget.
      const cached = ctx.features.known(c.track.id)
      const f = cached && Number.isFinite(cached.energy) ? cached : await bounded(() => ctx.features.audio(c.track.id), null)
      if (f) c.energy = f.energy
      if (f) {
        if (!c.track.duration) c.track.duration = f.duration
        // Measured energy outweighs every keyword.
        c.score += 2 * (1 - Math.min(1, Math.abs(f.energy - mood.energy) * 2.5))
      }
      if (mood.vocals !== "yes") {
        // An "(Instrumental)" title wins over the lyrics YT Music maps from the original song.
        const vocals = /instrumental/i.test(c.track.title) ? false : (cached?.vocals ?? (await bounded(() => ctx.features.vocals(c.track.id), null)))
        // Unknown (the lyrics didn't come in time): no signal either way.
        if (vocals === null) return
        c.vocals = vocals === true
        // Lyrics are missing for many songs on YT Music: a weak signal, under the measured energy.
        if (vocals) c.score -= mood.vocals === "no" ? 0.5 : 0.2
        else c.score += mood.vocals === "no" ? 0.1 : 0.05
      }
      if (blocked(c.track, taste)) c.score = -Infinity
    })
    ctx.features.save()
    return shortlist.filter((c) => c.score > -Infinity).sort((a, b) => b.score - a.score)
  }

  /** A11: the mood is a rule, not a hint, once enough candidates follow it. */
  const instrumental = (c: Candidate) => !c.vocals && /instrumental|piano|acoustic|ac[uú]stic|lo-?fi|ambient|orchestral|unplugged/i.test(`${c.track.title} ${c.track.album}`)
  const enforce = (ranked: Candidate[]): Candidate[] => {
    // Only songs measured within the energy cap (withinCap): never one above it, nor unmeasured.
    let list = ranked.filter((c) => withinCap(mood, c.energy))
    if (mood.vocals === "no") {
      // A11: no lyrics is a weak signal on YT Music ("Lose Yourself" has none): it takes a marker too.
      const quiet = (c: Candidate) => !c.vocals && instrumental(c)
      const quietOnes = list.filter(quiet)
      // Enough songs without vocals: only those; at least 6: those first.
      if (quietOnes.length >= WANT) list = quietOnes
      else if (quietOnes.length >= 6) list = [...quietOnes, ...list.filter((c) => !quiet(c))]
    }
    return list
  }

  const pick = (all: Candidate[]): Candidate[] => {
    const ranked = enforce(all)
    const perArtist = new Map<string, number>()
    const perReason = new Map<string, number>()
    const out: Candidate[] = []
    for (const c of ranked) {
      const a = primary(c.track)
      // At most 2 by one artist and 3 from one seed: "Sandy" and "Sandy e Junior" are one seed.
      if ((perArtist.get(a) ?? 0) >= 2 || (perReason.get(c.reason) ?? 0) >= 3) continue
      perArtist.set(a, (perArtist.get(a) ?? 0) + 1)
      perReason.set(c.reason, (perReason.get(c.reason) ?? 0) + 1)
      out.push(c)
      if (out.length >= WANT) break
    }
    return out
  }

  let chosen = pick(await rank())
  const goodShare = (list: Candidate[]) => list.filter((c) => c.match !== "other").length / Math.max(1, list.length)
  const quiet = (list: Candidate[]) => list.filter((c) => ctx.features.known(c.track.id)?.vocals === false).length
  const short = () => chosen.length < WANT || goodShare(chosen) < QUALITY
  /** A later round never leaves fewer songs (one cut short by the budget measures fewer). */
  const better = (was: Candidate[], now: Candidate[]) => (now.length >= was.length ? now : was)
  // 5. Quality gate: the versions first, then wider taste seeds (and their versions), measured.
  if (short() || (mood.vocals !== "yes" && quiet(chosen) < WANT / 2)) {
    ;(await versions())()
    chosen = better(chosen, pick(await rank(60)))
  }
  for (let round = 0; short() && round < 2 && left() > 0; round++) {
    log(`quality ${Math.round(goodShare(chosen) * 100)} % with ${chosen.length} tracks within the energy cap: widening the seeds`)
    await gather(6)
    ;(await versions())()
    chosen = better(chosen, pick(await rank(60)))
  }

  if (mood.name === "celebrate") {
    const one = chosen[0]
    const back = ctx.previous && ctx.previous !== "celebrate" ? findMood(ctx.previous) : undefined
    const rest = back ? await resolveMood(back, { ...ctx, budgetMs: Math.max(0, left()), exclude: new Set([...ctx.exclude, ...(one ? [one.track.id] : [])]) }) : chosen.slice(1).map(toTrack)
    return [...(one ? [toTrack(one)] : []), ...rest].slice(0, WANT)
  }
  log(`queued ${chosen.length}, ${Math.round(goodShare(chosen) * 100)} % his or similar`)
  return chosen.map(toTrack)
}

function toTrack(c: Candidate): Track {
  // §6.13 / C5: provenance · energy · vocals.
  const parts = [c.reason]
  if (c.energy !== undefined) parts.push(energyWord(c.energy))
  if (c.vocals !== undefined) parts.push(c.vocals ? "vocals" : "no vocals")
  return { ...c.track, reason: parts.join(" · "), match: c.match } as Track
}

function shuffle<T>(list: T[]): T[] {
  const copy = list.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
  }
  return copy
}
