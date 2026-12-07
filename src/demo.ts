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
    return PLAYLISTS.map((p) => ({ id: p.id, name: p.name, count: `${p.id === "VLLM" ? this.liked.length : p.tracks.length} songs`, thumb: trackOf(p.tracks[0]!).thumb }))
  }

  override async playlist(id: string, kind: "playlist" | "album" = "playlist", limit = 500): Promise<PlaylistView> {
    const found = PLAYLISTS.find((p) => p.id === id || p.id === `VL${id}`)
    if (!found) return super.playlist(id, kind, limit)
    const tracks = (found.id === "VLLM" ? this.liked : found.tracks.map(trackOf)).slice(0, limit)
    return { name: found.name, count: String(tracks.length), owner: DEMO_ACCOUNT, kind: "playlist", thumb: tracks[0]?.thumb ?? "", tracks }
  }

  /** A new demo playlist in memory. */
  override async createPlaylist(title: string, videoIds: string[]): Promise<string> {
    const id = `VLPLdemo${PLAYLISTS.length}`
    PLAYLISTS.push({ id, name: title, tracks: videoIds.map((v) => [v, v, "", "", 0]) } as (typeof PLAYLISTS)[number])
    return id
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
