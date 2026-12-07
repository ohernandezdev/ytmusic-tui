import { createHash } from "node:crypto"
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { Innertube, Log, Parser, Platform, UniversalCache } from "youtubei.js"
import { rememberArtists } from "./artists.ts"
import { cacheDir } from "./paths.ts"

// youtubei.js prints parser warnings to the console, which would draw over the screen.
Log.setLevel(Log.Level.NONE)

// Deciphering stream URLs runs the player's own code: youtubei.js leaves the evaluator to the host.
;(Platform.shim as { eval: unknown }).eval = (data: { output: string }, env: Record<string, unknown>) => {
  const names = Object.keys(env)
  return new Function(...names, data.output)(...names.map((k) => env[k]))
}

export interface Track {
  id: string
  title: string
  artists: string
  album: string
  /** Seconds, 0 when unknown. */
  duration: number
  /** A thumbnail URL, or "". */
  thumb: string
  year: string
  /** Who queued it: an agent (its mood) or the user (queue add / play next), not the automix. */
  by?: "agent" | "user"
  /** An agent's add the user asked for (userAsked): it queues like the user's own picks. */
  asked?: boolean
  /** The album's browse id (MPRE…), when known: "Go to album". */
  albumId?: string
  /** The first artist's channel id, when known: "Go to artist". */
  artistId?: string
  /** Why the DJ picked it: "taste: Daft Punk", "similar to Justice", "radio from …". */
  reason?: string
  /** MUSIC_VIDEO_TYPE_ATV (official audio), _OMV (official video), _UGC… when known. */
  videoType?: string
  /** For DJ picks: his artist, a similar one, or neither. */
  match?: "taste" | "related" | "other"
}

export interface AlbumSummary {
  id: string
  title: string
  artist: string
  year: string
  thumb: string
}

export interface ArtistSummary {
  id: string
  name: string
  thumb: string
}

export interface SearchGroups {
  songs: Track[]
  albums: AlbumSummary[]
  artists: ArtistSummary[]
}

export interface ArtistPage {
  id: string
  name: string
  related: { id: string; name: string }[]
  /** Its songs, most played first. */
  songs: Track[]
  albums?: AlbumSummary[]
  thumb?: string
}

export interface ListEntry {
  kind: "song" | "playlist" | "album"
  id: string
  title: string
  subtitle: string
  /** The artist (or owner) from the subtitle, skipping its "Album"/"Playlist"/"Single" kind (A33). */
  artist: string
  thumb: string
  track?: Track
}

export interface HomeSection {
  title: string
  items: ListEntry[]
}

export interface PlaylistSummary {
  id: string
  name: string
  count: string
  thumb: string
}

export interface PlaylistView {
  name: string
  /** The song count the page states, or "". */
  count: string
  owner: string
  kind: "playlist" | "album" | "artist"
  thumb: string
  tracks: Track[]
}

// youtubei.js nodes are loosely typed: read them through this.
type Node = Record<string, any>

function str(value: unknown): string {
  if (value === undefined || value === null) return ""
  if (typeof value === "string") return value === "N/A" ? "" : value
  const text = (value as Node).text
  if (typeof text === "string") return text === "N/A" ? "" : text
  const s = String(value)
  return s === "[object Object]" || s === "N/A" || s === "undefined" ? "" : s
}

function names(list: unknown): string {
  return Array.isArray(list) ? list.map((a: Node) => str(a.name)).filter(Boolean).join(", ") : ""
}

/** The largest thumbnail URL of a node. */
export function thumbOf(item: Node): string {
  const list = item?.thumbnail?.contents ?? item?.thumbnails ?? item?.thumbnail
  if (!Array.isArray(list) || !list.length) return ""
  let best = list[0]
  for (const t of list) if ((t?.width ?? 0) > (best?.width ?? 0)) best = t
  return str(best?.url)
}

export function trackOf(raw: Node): Track | null {
  const item = raw?.type === "PlaylistPanelVideoWrapper" ? raw.primary : raw
  if (!item) return null
  const id = str(item.id ?? item.video_id)
  if (!id || (item.item_type && !["song", "video"].includes(item.item_type))) return null
  const artists = names(item.artists) || names(item.authors) || str(item.author?.name ?? item.author)
  // QA r2 H1: a name YouTube gives as one artist stays one ("Earth, Wind & Fire").
  for (const list of [item.artists, item.authors]) if (Array.isArray(list)) rememberArtists(list.map((a: Node) => str(a.name)))
  const config = (item.endpoint?.payload ?? item.overlay?.content?.endpoint?.payload)?.watchEndpointMusicSupportedConfigs?.watchEndpointMusicConfig
  const track: Track = {
    id,
    title: str(item.title) || str(item.name) || id,
    artists,
    album: str(item.album?.name ?? item.album),
    duration: Number(item.duration?.seconds ?? 0) || 0,
    thumb: thumbOf(item),
    year: str(item.year),
  }
  const videoType = str(config?.musicVideoType)
  if (videoType) track.videoType = videoType
  const firstArtist = Array.isArray(item.artists) ? item.artists[0] : Array.isArray(item.authors) ? item.authors[0] : item.author
  const artistId = str(firstArtist?.channel_id ?? firstArtist?.id ?? firstArtist?.endpoint?.payload?.browseId)
  if (/^UC/.test(artistId)) track.artistId = artistId
  const albumId = str(item.album?.id ?? item.album?.endpoint?.payload?.browseId)
  if (/^MPRE/.test(albumId)) track.albumId = albumId
  return track
}

/**
 * youtubei.js's cache on disk: the player's deciphering code, analysed once per player version.
 * Analysing it parses ~2.5 MB of YouTube's JavaScript (about 200 MB of garbage, which grows the
 * daemon's heap for good), so it happens once, not at every start.
 */
function innertubeCache(cookie: string): UniversalCache | undefined {
  // youtubei.js keeps the session (visitor data) there too: one directory per account, so a signed
  // out session never stands in for a signed-in one (search ranks differently). The name is a
  // one-way hash of the cookie, never the cookie.
  const who = cookie ? createHash("sha256").update(cookie).digest("hex").slice(0, 12) : "anon"
  const dir = join(cacheDir(), "innertube", who)
  try {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    return new UniversalCache(true, dir)
  } catch {
    return undefined
  }
}

export class YTMusic {
  /** The one youtubei.js client; with the player (for deciphering) only once streams need it. */
  private client: Promise<Innertube>
  private hasPlayer = false
  readonly signedIn: boolean
  /** YouTube's interface language (shelf names, moods): the UI's (F12). */
  private lang = "en"

  private cookie: string

  /** `signedIn` defaults to having cookies; the demo library says it's signed in without any. */
  constructor(cookie: string, signedIn = cookie !== "", lang = "en") {
    this.signedIn = signedIn
    this.cookie = cookie
    this.lang = lang
    // Signed in, streams are deciphered here: the client loads the player from the start.
    this.client = this.create(cookie !== "")
  }

  private create(player: boolean): Promise<Innertube> {
    this.hasPlayer = player
    const client = Innertube.create({
      cookie: this.cookie || undefined,
      retrieve_player: player,
      generate_session_locally: true,
      lang: this.lang,
      // The fetch of the moment (tests replace it with recordings: src/fixtures.ts).
      fetch: (input, init) => globalThis.fetch(input, init),
      // The cache is for the player's analysed code only: a cached session (visitor data) changes
      // how YouTube ranks a signed-in search, so every client starts a session of its own.
      ...(player ? { cache: innertubeCache(this.cookie), enable_session_cache: false } : {}),
    })
    client.catch(() => undefined)
    return client
  }

  /** A new language for YouTube's own texts (Home's shelves): a new client. */
  setLang(lang: string): void {
    if (lang === this.lang) return
    this.lang = lang
    this.client = this.create(this.hasPlayer)
  }

  /**
   * The client with the player loaded, for deciphering stream URLs (about 0.9 s the first time,
   * then from the cache). Signed out it's only needed when something deciphers here.
   */
  warmPlayer(): Promise<Innertube> {
    if (!this.hasPlayer) this.client = this.create(true)
    const client = this.client
    client.catch(() => {
      // A failed player load: the next call tries again.
      if (this.client === client) this.hasPlayer = false
    })
    return client
  }

  /** An artist's channel id by name: the best exact match among artist results, else the first. */
  async artistId(name: string): Promise<string | null> {
    const yt = await this.client
    const result = (await yt.music.search(name, { type: "artist" })) as Node
    const items = (result.contents ?? []).flatMap((c: Node) => (c.type === "MusicShelf" ? (c.contents ?? []) : [])) as Node[]
    const artists = items.filter((i) => i.item_type === "artist" && i.id)
    const key = normalizeName(name)
    const exact = artists.find((a) => normalizeName(str(a.name ?? a.title)) === key)
    return str((exact ?? artists[0])?.id) || null
  }

  /** An artist's page: its songs (most played first, up to `limit`) and "Fans might also like". */
  async artist(id: string, limit = 25): Promise<ArtistPage> {
    const yt = await this.client
    const page = (await yt.music.getArtist(id)) as Node
    const name = str(page.header?.title)
    const sections = (page.sections ?? []) as Node[]
    const related: { id: string; name: string }[] = []
    for (const section of sections) {
      if (!/fans might also like|similar|also like/i.test(str(section.header?.title))) continue
      for (const item of section.contents ?? []) if (item.item_type === "artist" && item.id) related.push({ id: str(item.id), name: str(item.title ?? item.name) })
    }
    let songs: Track[] = []
    try {
      const all = (await page.getAllSongs()) as Node | undefined
      songs = ((all?.contents ?? []) as Node[]).map((i) => trackOf(i)).filter((t): t is Track => t !== null)
    } catch {
      // Only the top songs below.
    }
    if (!songs.length) {
      const top = sections.find((x) => x.type === "MusicShelf")
      songs = ((top?.contents ?? []) as Node[]).map((i) => trackOf(i)).filter((t): t is Track => t !== null)
    }
    for (const t of songs) t.artists ||= name
    const albums: AlbumSummary[] = []
    for (const section of sections) {
      if (!/albums|singles|álbumes|sencillos/i.test(str(section.header?.title))) continue
      for (const item of section.contents ?? []) {
        const aid = str(item.id ?? item.endpoint?.payload?.browseId)
        if (/^MPRE/.test(aid)) albums.push({ id: aid, title: str(item.title), artist: name, year: str(item.year ?? item.subtitle).match(/\d{4}/)?.[0] ?? "", thumb: thumbOf(item) })
      }
    }
    return { id, name, related, songs: songs.slice(0, limit), albums, thumb: thumbOf(page.header ?? {}) }
  }

  /** Whether YT Music has lyrics for a song: a vocals signal. */
  async hasLyrics(id: string): Promise<boolean> {
    const yt = await this.client
    try {
      const lyrics = (await yt.music.getLyrics(id)) as Node | undefined
      return str(lyrics?.description).trim().length > 40
    } catch {
      return false
    }
  }

  /** A song's duration and best audio URL, deciphered here. */
  async stream(id: string): Promise<{ url: string; duration: number }> {
    const yt = await this.warmPlayer()
    const info = (await yt.music.getInfo(id)) as Node
    const format = info.chooseFormat({ type: "audio", quality: "best" })
    const url = String(await format.decipher(yt.session.player))
    if (!url.startsWith("http")) throw new Error("no stream URL")
    return { url, duration: Number(info.basic_info?.duration ?? 0) || 0 }
  }

  /**
   * The audio stream's direct URL, deciphered here: ~0.2 s, against yt-dlp's 2–3 s. The first of
   * `prefer` (itags) that's offered wins, else the best audio.
   */
  async streamUrl(id: string, prefer: number[] = []): Promise<string> {
    const yt = await this.warmPlayer()
    const info = (await yt.music.getInfo(id)) as Node
    const offered = new Set(audioFormats(info).map((f) => f.itag))
    const itag = prefer.find((i) => offered.has(i))
    const format = itag ? info.chooseFormat({ type: "audio", quality: "best", itag }) : info.chooseFormat({ type: "audio", quality: "best" })
    const url = String(await format.decipher(yt.session.player))
    if (!url.startsWith("http")) throw new Error("no stream URL")
    return url
  }

  async accountName(): Promise<string> {
    const yt = await this.client
    const info = (await yt.account.getInfo()) as Node
    const accounts = (info.contents?.contents ?? []) as Node[]
    const chosen = accounts.find((item) => item.is_selected) ?? accounts[0]
    const name = str(chosen?.account_name)
    if (!name) throw new Error("no account")
    return name
  }

  /** The audio-only formats offered for a song to this account: itag and bitrate. */
  async audioItags(id: string): Promise<{ itag: number; bitrate: number }[]> {
    const yt = await this.client
    return audioFormats((await yt.music.getInfo(id)) as Node)
  }

  /** Whether the account menu offers YouTube Music Premium (it does to Free accounts and signed out). */
  async premiumOffered(): Promise<boolean> {
    const yt = await this.client
    const menu = await yt.actions.execute("/account/account_menu", { client: "YTMUSIC" })
    return JSON.stringify(menu.data).includes('"browseId":"SPunlimited"')
  }

  /** Likes or un-likes a song on the account. */
  /** Likes or unlikes a song (A6: `interact.like` sends a body YouTube Music rejects with 400). */
  async rate(id: string, like: boolean, _track?: Track): Promise<void> {
    const yt = await this.client
    await yt.actions.execute(like ? "/like/like" : "/like/removelike", { target: { videoId: id }, client: "YTMUSIC" })
  }

  /** Adds a song to one of the account's playlists (`VL…` library ids are accepted). */
  /** A new private playlist on the account (with these songs); its id. */
  async createPlaylist(title: string, videoIds: string[]): Promise<string> {
    const yt = await this.client
    const r = await yt.playlist.create(title, videoIds, "PRIVATE")
    if (!r.playlist_id) throw new Error("YouTube Music didn't create the playlist")
    return r.playlist_id
  }

  /** Deletes one of the account's playlists (U right after creating one). */
  async deletePlaylist(playlistId: string): Promise<void> {
    const yt = await this.client
    await yt.playlist.delete(playlistId.replace(/^VL/, ""))
  }

  async addToPlaylist(playlistId: string, videoId: string): Promise<void> {
    const yt = await this.client
    await yt.playlist.addVideos(playlistId.replace(/^VL/, ""), [videoId])
  }

  async suggestions(query: string): Promise<string[]> {
    const yt = await this.client
    const sections = (await yt.music.getSearchSuggestions(query)) as Node[]
    const out: string[] = []
    for (const section of sections) {
      for (const item of section.contents ?? []) {
        const text = str(item.suggestion) || str(item.endpoint?.payload?.query)
        if (text && !out.includes(text) && (item.type === "SearchSuggestion" || item.type === "HistorySuggestion")) out.push(text)
      }
    }
    return out.slice(0, 6)
  }

  async search(query: string): Promise<Track[]> {
    const yt = await this.client
    const result = (await yt.music.search(query, { type: "song" })) as Node
    const tracks: Track[] = []
    for (const shelf of result.contents ?? []) {
      if (shelf.type !== "MusicShelf") continue
      for (const item of shelf.contents ?? []) {
        const track = trackOf(item)
        if (track) tracks.push(track)
      }
    }
    return tracks
  }

  /** Songs, albums and artists for a query (A32): the songs search plus the album and artist shelves. */
  async searchGroups(query: string): Promise<SearchGroups> {
    const yt = await this.client
    const [songs, all] = await Promise.all([this.search(query), yt.music.search(query).catch(() => null) as Promise<Node | null>])
    const albums: AlbumSummary[] = []
    const artists: ArtistSummary[] = []
    const visit = (item: Node) => {
      const id = str(item.id ?? item.endpoint?.payload?.browseId)
      if (item.item_type === "album" && /^MPRE/.test(id) && !albums.some((a) => a.id === id)) {
        albums.push({ id, title: str(item.title ?? item.name), artist: names(item.artists) || str(item.author?.name ?? item.author), year: str(item.year), thumb: thumbOf(item) })
      } else if (item.item_type === "artist" && /^UC/.test(id) && !artists.some((a) => a.id === id)) {
        artists.push({ id, name: str(item.name ?? item.title), thumb: thumbOf(item) })
      }
    }
    for (const shelf of all?.contents ?? []) {
      if (shelf.type === "MusicCardShelf") visit({ ...shelf, item_type: shelf.title?.endpoint?.payload?.browseId?.startsWith?.("UC") ? "artist" : shelf.subtitle?.runs?.[0]?.text === "Album" ? "album" : "", id: shelf.title?.endpoint?.payload?.browseId, name: str(shelf.title) })
      for (const item of shelf.contents ?? []) visit(item)
    }
    return { songs, albums: albums.slice(0, 6), artists: artists.slice(0, 4) }
  }

  /** An album by id, or the first album a search finds. */
  async albumByQuery(query: string): Promise<string | null> {
    const yt = await this.client
    const result = (await yt.music.search(query, { type: "album" })) as Node
    for (const shelf of result.contents ?? []) for (const item of shelf.contents ?? []) if (item.item_type === "album" && /^MPRE/.test(str(item.id))) return str(item.id)
    return null
  }

  /** The automix after a song, without the song itself. */
  async upNext(id: string): Promise<Track[]> {
    return (await this.radio(id)).rest
  }

  /** A song's automix: the song itself (with its metadata) and what follows it. */
  async radio(id: string): Promise<{ self: Track | null; rest: Track[] }> {
    const yt = await this.client
    const panel = (await yt.music.getUpNext(id, true)) as Node
    let self: Track | null = null
    const rest: Track[] = []
    for (const item of panel.contents ?? []) {
      const track = trackOf(item)
      if (!track) continue
      if (track.id === id) self ??= track
      else if (!rest.some((t) => t.id === track.id)) rest.push(track)
    }
    return { self, rest }
  }

  /** YT Music's "Moods & genres" buttons, by section ("Moods & moments", "Genres"…). */
  async moodsAndGenres(): Promise<{ title: string; section: string; browseId: string; params: string }[]> {
    const yt = await this.client
    const res = await yt.actions.execute("/browse", { browseId: "FEmusic_moods_and_genres", client: "YTMUSIC" })
    const page = Parser.parseResponse(res.data as never) as Node
    const list = page.contents?.item()?.tabs?.[0]?.content
    const out: { title: string; section: string; browseId: string; params: string }[] = []
    for (const grid of list?.contents ?? []) {
      const section = str(grid.header?.title)
      for (const button of grid.contents ?? []) {
        const title = str(button.button_text ?? button.title)
        const browseId = str(button.endpoint?.payload?.browseId)
        const params = str(button.endpoint?.payload?.params)
        if (title && browseId && !out.some((o) => o.title === title)) out.push({ title, section, browseId, params })
      }
    }
    return out
  }

  /** The playlists of a "Moods & genres" category. */
  async categoryPlaylists(browseId: string, params: string): Promise<{ id: string; title: string }[]> {
    const yt = await this.client
    const res = await yt.actions.execute("/browse", { browseId, params, client: "YTMUSIC" })
    const page = Parser.parseResponse(res.data as never) as Node
    const list = page.contents?.item()?.tabs?.[0]?.content
    const out: { id: string; title: string }[] = []
    for (const shelf of list?.contents ?? []) {
      for (const item of shelf.contents ?? []) {
        if (item.item_type === "playlist" && item.id) out.push({ id: str(item.id), title: str(item.title) })
      }
    }
    return out
  }

  /**
   * The home feed's shelves. youtubei.js' `getHomeFeed` throws on shelf types it doesn't know
   * (`MusicGridCarouselShelfView`, signed in), so the page is parsed here and those are skipped.
   */
  async home(): Promise<HomeSection[]> {
    const yt = await this.client
    const sections: HomeSection[] = []
    const first = await yt.actions.execute("/browse", { browseId: "FEmusic_home", client: "YTMUSIC" })
    const page = Parser.parseResponse(first.data as never) as Node
    const list = page.contents?.item()?.tabs?.find((tab: Node) => tab.selected)?.content
    collectShelves(list?.contents ?? [], sections)
    let continuation = list?.continuation
    for (let more = 0; more < 2 && continuation; more++) {
      const next = await yt.actions.execute("/browse", { client: "YTMUSIC", continuation })
      const parsed = Parser.parseResponse(next.data as never) as Node
      const contents = parsed.continuation_contents
      collectShelves(contents?.contents ?? [], sections)
      continuation = contents?.continuation
    }
    return sections
  }

  async library(): Promise<PlaylistSummary[]> {
    const yt = await this.client
    const library = (await yt.music.getLibrary()) as Node
    const out: PlaylistSummary[] = []
    for (const section of library.contents ?? []) {
      for (const item of section.items ?? section.contents ?? []) {
        if (item.item_type !== "playlist") continue
        const id = str(item.id)
        const name = str(item.title)
        if (!id || !name) continue
        out.push({ id, name, count: songCount(item), thumb: thumbOf(item) })
      }
    }
    // A36: Liked Music's shelf item has no count; its page header does.
    const liked = out.find((p) => p.id === "VLLM" && !p.count)
    if (liked) {
      try {
        const page = (await yt.music.getPlaylist("VLLM")) as Node
        liked.count = (str(page.header?.second_subtitle).match(/([\d.,]+)\s*(songs?|canciones?|tracks?)/i) ?? [])[1] ?? ""
      } catch {
        // Shown without a count.
      }
    }
    return out
  }

  async playlist(id: string, kind: "playlist" | "album" = "playlist", limit = 500): Promise<PlaylistView> {
    const yt = await this.client
    if (kind === "album") {
      const album = (await yt.music.getAlbum(id)) as Node
      const header = album.header ?? {}
      const name = str(header.title)
      const owner = str(header.strapline_text_one) || names(header.author ? [header.author] : [])
      const year = (str(header.subtitle).match(/\b(19|20)\d{2}\b/) ?? [""])[0]
      const thumb = thumbOf(header) || thumbOf(album.background ?? {})
      const tracks: Track[] = []
      for (const item of album.contents ?? []) {
        const track = trackOf(item)
        if (!track) continue
        track.album ||= name
        track.artists ||= owner
        track.thumb ||= thumb
        track.year ||= year
        tracks.push(track)
      }
      return { name, count: String(tracks.length), owner, kind, thumb, tracks }
    }
    let page = (await yt.music.getPlaylist(id)) as Node
    const header = page.header ?? {}
    const name = str(header.title)
    const parts = str(header.subtitle).split("•").map((part) => part.trim()).filter(Boolean)
    const owner =
      str(header.strapline_text_one) ||
      str(header.author?.name) ||
      parts.find((part) => !/playlist|^(private|public|unlisted)$/i.test(part) && !/^\d{4}$/.test(part)) ||
      parts[0] ||
      ""
    const thumb = thumbOf(header) || thumbOf(page.background ?? {})
    const tracks: Track[] = []
    for (;;) {
      for (const item of page.contents ?? []) {
        const track = trackOf(item)
        if (track) tracks.push(track)
      }
      if (!page.has_continuation || tracks.length >= limit) break
      page = await page.getContinuation()
    }
    const count = (str(header.second_subtitle).match(/([\d.,]+)\s*(songs?|canciones?|tracks?)/i) ?? [])[1] ?? ""
    return { name, count, owner, kind, thumb, tracks }
  }
}

function audioFormats(info: Node): { itag: number; bitrate: number }[] {
  const list = (info.streaming_data?.adaptive_formats ?? []) as Node[]
  return list.filter((f) => f.has_audio && !f.has_video).map((f) => ({ itag: Number(f.itag), bitrate: Number(f.bitrate) || 0 }))
}

/** A name for matching: lowercase, no accents, no punctuation. */
/**
 * The song a query names, from the first five songs YouTube Music found: the one whose title (its
 * name, without the "(feat. …)" or "- Remastered" parts) is most in the query; YouTube's order on
 * a tie. Its ranking moves from search to search: "get lucky daft punk pharrell" once put "Lose
 * Yourself to Dance" first, "Get Lucky" second.
 */
export function bestMatch<T extends { title: string }>(query: string, songs: T[]): T | undefined {
  const words = new Set(normalizeName(query).split(" ").filter(Boolean))
  const score = (t: T) => {
    const name = normalizeName(t.title.replace(/\s*[([].*$/, "").replace(/\s+-\s+.*$/, "")).split(" ").filter(Boolean)
    return name.length ? name.filter((w) => words.has(w)).length / name.length : 0
  }
  let best: T | undefined
  let bestScore = -1
  for (const t of songs.slice(0, 5)) {
    const s = score(t)
    if (s > bestScore) [best, bestScore] = [t, s]
  }
  return best
}

export function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

function songCount(item: Node): string {
  const text = [str(item.song_count), str(item.item_count), str(item.subtitle)].join(" • ")
  const match = text.match(/([\d.,]+)\s*(songs?|canciones?|tracks?)/i)
  return match?.[1] ?? ""
}

function collectShelves(contents: Node[], sections: HomeSection[]): void {
  for (const shelf of contents) {
    if (shelf?.type !== "MusicCarouselShelf") continue
    const title = str(shelf.header?.title)
    const items: ListEntry[] = []
    for (const item of shelf.contents ?? []) {
      const entry = entryOf(item)
      if (entry) items.push(entry)
    }
    if (title && items.length) sections.push({ title, items })
  }
}

const KINDS = /^(album|álbum|playlist|lista|single|sencillo|ep|song|canción|video|vídeo)$/i

/** A33: "Album • Daft Punk • 2013" → "Daft Punk". */
export function subtitleArtist(subtitle: string): string {
  const parts = subtitle.split("•").map((p) => p.trim()).filter(Boolean)
  return parts.find((p) => !KINDS.test(p) && !/^\d{4}$/.test(p) && !/^[\d.,]+\s*(songs?|canciones?|views?|reproducciones)/i.test(p)) ?? ""
}

function entryOf(item: Node): ListEntry | null {
  const title = str(item.title)
  const itemType = str(item.item_type)
  const subtitle = str(item.subtitle) || names(item.artists) || names(item.authors)
  const thumb = thumbOf(item)
  if (itemType === "song" || itemType === "video") {
    const track = trackOf(item)
    if (!track) return null
    if (!track.artists) track.artists = subtitleArtist(subtitle)
    return { kind: "song", id: track.id, title: track.title, subtitle, artist: track.artists, thumb, track }
  }
  if (itemType === "playlist" || itemType === "album") {
    const id = str(item.id)
    if (!id) return null
    return { kind: itemType, id, title, subtitle, artist: subtitleArtist(subtitle), thumb }
  }
  return null
}
