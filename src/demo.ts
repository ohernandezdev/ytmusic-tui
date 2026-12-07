import { YTMusic, type PlaylistSummary, type PlaylistView, type Track } from "./ytmusic.ts"

/**
 * `YTM_DEMO=1`: a made-up signed-in account for screenshots and trying ytm without signing in.
 * The library is fixed (invented playlist names, well-known public songs); search, home, radio,
 * artist pages and playback are real, without cookies. Likes stay in memory.
 */
export const DEMO = /^(1|true|yes)$/i.test(process.env.YTM_DEMO ?? "")

export const DEMO_ACCOUNT = "Demo Listener"

type Row = [id: string, title: string, artists: string, album: string, duration: number]

// Resolved once from YouTube Music search, signed out. "VLLM" is Liked Music, as on a real account.
const PLAYLISTS: { id: string; name: string; tracks: Row[] }[] = [
  {
    id: "VLLM",
    name: "Liked Music",
    tracks: [
      ["4D7u5KF7SP8", "Get Lucky (feat. Pharrell Williams and Nile Rodgers)", "Daft Punk, Pharrell Williams, Nile Rodgers", "Random Access Memories", 370],
      ["tDcA7m8IyNk", "Overnight", "Parcels", "Overnight", 220],
      ["GieQq3eWSnE", "Virtual Insanity", "Jamiroquai", "Travelling Without Moving", 341],
      ["NxxjLD2pmlk", "Feel Good Inc.", "Gorillaz, De La Soul", "Demon Days", 223],
      ["7CTJcHjkq0E", "Billie Jean", "Michael Jackson", "HIStory: PAST, PRESENT AND FUTURE, BOOK I", 294],
      ["OsfAnsMY21M", "Levitating", "Dua Lipa", "Future Nostalgia", 204],
      ["B2mmDEv0OEk", "September", "Earth, Wind & Fire", "Feel Good Friday", 218],
      ["b72gdhV_rXM", "Another One Bites The Dust", "Queen", "The Game (Deluxe Edition)", 215],
    ],
  },
  {
    id: "VLdemo-night-drive",
    name: "Night Drive",
    tracks: [
      ["J7p4bzqLvCw", "Blinding Lights", "The Weeknd", "Blinding Lights", 202],
      ["LfgNorryffc", "Nightcall", "Kavinsky", "OutRun", 258],
      ["K8v_DaCcORQ", "Midnight City", "M83", "Hurry up, We're Dreaming", 244],
      ["khnokW3Mw24", "Instant Crush (feat. Julian Casablancas)", "Daft Punk, Julian Casablancas", "Random Access Memories", 338],
      ["PvM79DJ2PmM", "The Less I Know The Better", "Tame Impala", "Currents", 217],
      ["2Hwp0tA7IAM", "Shadow", "Chromatics", "Shadow", 225],
    ],
  },
  {
    id: "VLdemo-coffee-code",
    name: "Coffee & Code",
    tracks: [
      ["sbygyYTKzVE", "Kerala", "Bonobo", "Migration", 238],
      ["dm4tkSNKfFI", "Awake", "Tycho", "Awake", 284],
      ["5Y0da_fSK8I", "Time (You and I)", "Khruangbin", "Mordechai", 343],
      ["qYcoJpqCha4", "aruarian dance", "Nujabes", "samurai champloo music record departure", 251],
      ["XvG7Iukpq78", "Soon It Will Be Cold Enough to Build Fires", "Emancipator", "Soon It Will Be Cold Enough", 181],
      ["BhvEtB5m7yM", "Baby", "Four Tet", "Sixteen Oceans", 265],
    ],
  },
  {
    id: "VLdemo-sunday-morning",
    name: "Sunday Morning",
    tracks: [
      ["swJOIjjW69U", "Dreams (2004 Remaster)", "Fleetwood Mac", "Rumours", 258],
      ["QCgeitX5xg0", "Lovely Day", "Bill Withers", "Menagerie", 255],
      ["GtOcxj3NDBI", "Don't Know Why", "Norah Jones", "Come Away With Me", 187],
      ["YdgoG8hTMUw", "Banana Pancakes", "Jack Johnson", "In Between Dreams", 192],
      ["ETFvmkIA6S4", "Sir Duke", "Stevie Wonder", "The Definitive Collection (Deluxe Edition)", 233],
      ["rJpBhVWDdPs", "Back Pocket (feat. Theo Katzman, Christine Hucal & Mark Dover)", "Vulfpeck", "Thrill of the Arts", 182],
    ],
  },
  {
    id: "VLdemo-gym-bangers",
    name: "Gym Bangers",
    tracks: [
      ["JhulBGMA7G4", "Harder, Better, Faster, Stronger", "Daft Punk", "Discovery", 227],
      ["P0Nryn0YZ-A", "D.A.N.C.E.", "Justice", "Cross", 243],
      ["WwgAUyjtgIQ", "Breathe", "The Prodigy", "The Fat of the Land", 337],
      ["GZEJmjmgJjQ", "Right Here, Right Now", "Fatboy Slim", "You've Come a Long Way Baby (10th Anniversary Edition)", 388],
      ["TXUZwNRYJYo", "Galvanize (feat. Q-Tip)", "The Chemical Brothers", "Push The Button", 394],
      ["Nh_bdvA8cVM", "Feel So Close (Radio Edit)", "Calvin Harris", "Feel So Close", 208],
    ],
  },
]

function trackOf([id, title, artists, album, duration]: Row): Track {
  return { id, title, artists, album, duration, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, year: "" }
}

export class DemoMusic extends YTMusic {
  /** Liked Music, newest first. */
  private liked: Track[] = PLAYLISTS[0]!.tracks.map(trackOf)

  constructor(lang = "en") {
    super("", true, lang)
  }

  override async accountName(): Promise<string> {
    return DEMO_ACCOUNT
  }

  override async library(): Promise<PlaylistSummary[]> {
    // A new playlist is empty (no first song's art).
    return PLAYLISTS.map((p) => ({ id: p.id, name: p.name, count: `${p.id === "VLLM" ? this.liked.length : p.tracks.length} songs`, thumb: p.tracks[0] ? trackOf(p.tracks[0]).thumb : "" }))
  }

  override async playlist(id: string, kind: "playlist" | "album" = "playlist", limit = 500): Promise<PlaylistView> {
    const found = PLAYLISTS.find((p) => p.id === id || p.id === `VL${id}`)
    if (!found) return super.playlist(id, kind, limit)
    const all = found.id === "VLLM" ? this.liked : found.tracks.map(trackOf)
    const tracks = all.slice(0, limit)
    return { name: found.name, count: String(all.length), owner: DEMO_ACCOUNT, kind: "playlist", thumb: tracks[0]?.thumb ?? "", tracks }
  }

  /** A new demo playlist in memory. */
  override async createPlaylist(title: string, videoIds: string[]): Promise<string> {
    const id = `VLPLdemo${PLAYLISTS.length}`
    PLAYLISTS.push({ id, name: title, tracks: videoIds.map((v) => [v, v, "", "", 0]) } as (typeof PLAYLISTS)[number])
    return id
  }

  /** Deletes a demo playlist from memory. */
  override async deletePlaylist(playlistId: string): Promise<void> {
    const i = PLAYLISTS.findIndex((p) => p.id === playlistId || p.id === `VL${playlistId}`)
    if (i < 0) throw new Error(`no playlist ${playlistId}`)
    PLAYLISTS.splice(i, 1)
  }

  /** Adds to a demo playlist in memory (the end of the list). */
  override async addToPlaylist(playlistId: string, videoId: string): Promise<void> {
    const found = PLAYLISTS.find((p) => p.id === playlistId || p.id === `VL${playlistId}`)
    if (!found) throw new Error(`no playlist ${playlistId}`)
    if (!found.tracks.some((t) => t[0] === videoId)) found.tracks.push([videoId, videoId, "", "", 0])
  }

  /** Likes and un-likes in memory (newest first in Liked Music). */
  override async rate(id: string, like: boolean, track?: Track): Promise<void> {
    if (!like) this.liked = this.liked.filter((t) => t.id !== id)
    else if (!this.liked.some((t) => t.id === id)) this.liked.unshift(track ?? trackOf([id, id, "", "", 0]))
  }
}

/**
 * Tests only (`YTM_OFFLINE=1` with `YTM_TEST_CLOCK=1` and `YTM_DEMO=1`): the demo account with an
 * offline catalog made of the demo library, so a test daemon never asks YouTube for anything.
 * Search matches words in a song's title or artists; a song's radio is the rest of the catalog in
 * order; artists and albums are named by slugs (`UCoffline-daft-punk`, `MPREoffline-discovery`).
 * Streams come from `YTM_TEST_STREAM_URL` (src/stream.ts).
 */
export const OFFLINE = DEMO && process.env.YTM_TEST_CLOCK === "1" && /^(1|true|yes)$/i.test(process.env.YTM_OFFLINE ?? "")

const slug = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")

/** A catalog song: its first artist's and its album's offline ids. */
function catalogTrack(row: Row): Track {
  const t = trackOf(row)
  return { ...t, thumb: "", artistId: `UCoffline-${slug(t.artists.split(",")[0]!.trim())}`, albumId: `MPREoffline-${slug(t.album)}` }
}

export class OfflineMusic extends DemoMusic {
  private catalog(): Track[] {
    const seen = new Set<string>()
    const out: Track[] = []
    for (const p of PLAYLISTS) {
      for (const row of p.tracks) {
        if (seen.has(row[0]) || !row[2]) continue
        seen.add(row[0])
        out.push(catalogTrack(row))
      }
    }
    return out
  }

  override async accountName(): Promise<string> {
    return DEMO_ACCOUNT
  }

  override async audioItags(): Promise<{ itag: number; bitrate: number }[]> {
    return []
  }

  override async premiumOffered(): Promise<boolean> {
    return false
  }

  override async hasLyrics(): Promise<boolean> {
    return false
  }

  override async suggestions(): Promise<string[]> {
    return []
  }

  override async search(query: string): Promise<Track[]> {
    const words = slug(query).split("-").filter(Boolean)
    if (!words.length) return []
    const score = (t: Track) => words.filter((w) => slug(`${t.title} ${t.artists} ${t.album}`).split("-").includes(w)).length
    return this.catalog()
      .map((t) => ({ t, s: score(t) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .map((x) => x.t)
  }

  override async searchGroups(query: string): Promise<import("./ytmusic.ts").SearchGroups> {
    const songs = await this.search(query)
    const albums = [...new Map(songs.map((t) => [t.albumId!, { id: t.albumId!, title: t.album, artist: t.artists.split(",")[0]!.trim(), year: "", thumb: "" }])).values()]
    const artists = [...new Map(songs.map((t) => [t.artistId!, { id: t.artistId!, name: t.artists.split(",")[0]!.trim(), thumb: "" }])).values()]
    return { songs, albums: albums.slice(0, 6), artists: artists.slice(0, 4) }
  }

  override async radio(id: string): Promise<{ self: Track | null; rest: Track[] }> {
    const all = this.catalog()
    const at = all.findIndex((t) => t.id === id)
    const self = at >= 0 ? all[at]! : null
    return { self, rest: [...all.slice(at + 1), ...all.slice(0, Math.max(0, at))].slice(0, 12) }
  }

  override async artistId(name: string): Promise<string | null> {
    const key = slug(name)
    return this.catalog().some((t) => t.artists.split(",").some((a) => slug(a) === key)) ? `UCoffline-${key}` : null
  }

  override async artist(id: string, limit = 25): Promise<import("./ytmusic.ts").ArtistPage> {
    const songs = this.catalog().filter((t) => t.artists.split(",").some((a) => `UCoffline-${slug(a)}` === id))
    const name = songs[0]?.artists.split(",").find((a) => `UCoffline-${slug(a)}` === id)?.trim() ?? id
    const albums = [...new Map(songs.map((t) => [t.albumId!, { id: t.albumId!, title: t.album, artist: name, year: "", thumb: "" }])).values()]
    return { id, name, related: [], songs: songs.slice(0, limit), albums, thumb: "" }
  }

  override async albumByQuery(query: string): Promise<string | null> {
    const [top] = await this.search(query)
    return top?.albumId ?? null
  }

  override async playlist(id: string, kind: "playlist" | "album" = "playlist", limit = 500): Promise<PlaylistView> {
    if (id.startsWith("MPREoffline-")) {
      const tracks = this.catalog().filter((t) => t.albumId === id)
      return { name: tracks[0]?.album ?? id, count: String(tracks.length), owner: tracks[0]?.artists.split(",")[0]!.trim() ?? "", kind: "album", thumb: "", tracks: tracks.slice(0, limit) }
    }
    const view = await super.playlist(id, kind, limit)
    return { ...view, thumb: "", tracks: view.tracks.map((t) => ({ ...t, thumb: "" })) }
  }

  override async library(): Promise<PlaylistSummary[]> {
    return (await super.library()).map((p) => ({ ...p, thumb: "" }))
  }

  override async home(): Promise<import("./ytmusic.ts").HomeSection[]> {
    return PLAYLISTS.slice(1, 3).map((p) => ({
      title: p.name,
      items: p.tracks.map((row) => {
        const t = catalogTrack(row)
        return { kind: "song" as const, id: t.id, title: t.title, subtitle: t.artists, artist: t.artists, thumb: "", track: t }
      }),
    }))
  }

  override async moodsAndGenres(): Promise<{ title: string; section: string; browseId: string; params: string }[]> {
    return []
  }

  override async categoryPlaylists(): Promise<{ id: string; title: string }[]> {
    return []
  }
}
