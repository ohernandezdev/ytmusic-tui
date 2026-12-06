/**
 * Keyboard media keys on Linux: the daemon is an MPRIS2 player on the session bus
 * (org.mpris.MediaPlayer2.ytm), so GNOME, KDE and playerctl send it play/pause, stop, next and
 * previous, and show it in their media controls. Every call acts as the user (it's the owner's
 * own keyboard): the 20-minute agent lock starts as if he pressed the key in the player.
 *
 * platform-only: linux (loaded by the daemon only there; macOS and Windows get the keys through
 * mpv, docs/PLATFORMS.md §6).
 *
 * Spec: https://specifications.freedesktop.org/mpris-spec/latest/
 */
import { Bus, DBusError, type Message, type Variant } from "./dbus.ts"

export const MPRIS_NAME = "org.mpris.MediaPlayer2.ytm"
const PATH = "/org/mpris/MediaPlayer2"
const ROOT = "org.mpris.MediaPlayer2"
const PLAYER = "org.mpris.MediaPlayer2.Player"
const PROPS = "org.freedesktop.DBus.Properties"
const NO_TRACK = "/org/mpris/MediaPlayer2/TrackList/NoTrack"

export interface MediaTrack {
  id: string
  title: string
  artists: string
  album: string
  /** Seconds. */
  duration: number
}

/** What the player shows, from the daemon's status. */
export interface MediaState {
  track: MediaTrack | null
  paused: boolean
  /** Seconds. */
  position: number
  /** 0–100. */
  volume: number
  shuffle: boolean
  repeat: boolean
  /** The cover in the art cache, once downloaded. */
  artFile: string | null
}

export interface MediaHost {
  state(): MediaState
  /** A daemon method, as the user. */
  call(method: string, params?: Record<string, unknown>): Promise<unknown>
}

/** A track's MPRIS object path (D-Bus paths allow [A-Za-z0-9_] only: the id in hex). */
export function trackPath(id: string | undefined): string {
  return id ? `${PATH}/ytm/track/${Buffer.from(id).toString("hex")}` : NO_TRACK
}

const micro = (seconds: number) => Math.max(0, Math.round(seconds * 1_000_000))

/** The Metadata dictionary (a{sv}) of a track. */
export function metadataOf(track: MediaTrack | null, artFile: string | null): Record<string, Variant> {
  if (!track) return { "mpris:trackid": ["o", NO_TRACK] }
  const m: Record<string, Variant> = {
    "mpris:trackid": ["o", trackPath(track.id)],
    "xesam:title": ["s", track.title],
    "xesam:artist": ["as", track.artists ? track.artists.split(/\s*,\s*|\s+&\s+/).filter(Boolean) : []],
    "xesam:url": ["s", `https://music.youtube.com/watch?v=${track.id}`],
  }
  if (track.album) m["xesam:album"] = ["s", track.album]
  if (track.duration > 0) m["mpris:length"] = ["x", micro(track.duration)]
  if (artFile) m["mpris:artUrl"] = ["s", `file://${artFile}`]
  return m
}

const INTROSPECT = `<!DOCTYPE node PUBLIC "-//freedesktop//DTD D-BUS Object Introspection 1.0//EN" "http://www.freedesktop.org/standards/dbus/1.0/introspect.dtd">
<node>
  <interface name="org.freedesktop.DBus.Introspectable"><method name="Introspect"><arg name="data" type="s" direction="out"/></method></interface>
  <interface name="org.freedesktop.DBus.Peer"><method name="Ping"/></interface>
  <interface name="org.freedesktop.DBus.Properties">
    <method name="Get"><arg name="interface" type="s" direction="in"/><arg name="property" type="s" direction="in"/><arg name="value" type="v" direction="out"/></method>
    <method name="GetAll"><arg name="interface" type="s" direction="in"/><arg name="properties" type="a{sv}" direction="out"/></method>
    <method name="Set"><arg name="interface" type="s" direction="in"/><arg name="property" type="s" direction="in"/><arg name="value" type="v" direction="in"/></method>
    <signal name="PropertiesChanged"><arg name="interface" type="s"/><arg name="changed" type="a{sv}"/><arg name="invalidated" type="as"/></signal>
  </interface>
  <interface name="org.mpris.MediaPlayer2">
    <method name="Raise"/><method name="Quit"/>
    <property name="CanQuit" type="b" access="read"/><property name="CanRaise" type="b" access="read"/>
    <property name="HasTrackList" type="b" access="read"/><property name="Identity" type="s" access="read"/>
    <property name="SupportedUriSchemes" type="as" access="read"/><property name="SupportedMimeTypes" type="as" access="read"/>
  </interface>
  <interface name="org.mpris.MediaPlayer2.Player">
    <method name="Next"/><method name="Previous"/><method name="Pause"/><method name="PlayPause"/><method name="Stop"/><method name="Play"/>
    <method name="Seek"><arg name="Offset" type="x" direction="in"/></method>
    <method name="SetPosition"><arg name="TrackId" type="o" direction="in"/><arg name="Position" type="x" direction="in"/></method>
    <method name="OpenUri"><arg name="Uri" type="s" direction="in"/></method>
    <signal name="Seeked"><arg name="Position" type="x"/></signal>
    <property name="PlaybackStatus" type="s" access="read"/><property name="LoopStatus" type="s" access="readwrite"/>
    <property name="Rate" type="d" access="readwrite"/><property name="Shuffle" type="b" access="readwrite"/>
    <property name="Metadata" type="a{sv}" access="read"/><property name="Volume" type="d" access="readwrite"/>
    <property name="Position" type="x" access="read"><annotation name="org.freedesktop.DBus.Property.EmitsChangedSignal" value="false"/></property><property name="MinimumRate" type="d" access="read"/>
    <property name="MaximumRate" type="d" access="read"/><property name="CanGoNext" type="b" access="read"/>
    <property name="CanGoPrevious" type="b" access="read"/><property name="CanPlay" type="b" access="read"/>
    <property name="CanPause" type="b" access="read"/><property name="CanSeek" type="b" access="read"/>
    <property name="CanControl" type="b" access="read"/>
  </interface>
</node>`

const ROOT_PROPS = (): Record<string, Variant> => ({
  CanQuit: ["b", true],
  CanRaise: ["b", false],
  HasTrackList: ["b", false],
  Identity: ["s", "ytm"],
  SupportedUriSchemes: ["as", []],
  SupportedMimeTypes: ["as", []],
})

/** The MPRIS player of the daemon. */
export class Mpris {
  readonly name: string
  private bus: Bus
  private host: MediaHost
  /** MPRIS Stop: paused at 0 and shown as Stopped until something plays or the track changes. */
  private stopped: string | null = null
  private sent: Record<string, string> = {}
  private lastPosition = 0
  private lastAt = 0
  private lastPlaying = false

  private constructor(bus: Bus, host: MediaHost, name: string) {
    this.bus = bus
    this.host = host
    this.name = name
    bus.onCall = (m) => this.call(m)
    this.sent = Object.fromEntries(Object.entries(this.playerProps()).map(([k, v]) => [k, JSON.stringify(v)]))
    this.mark()
  }

  /**
   * Connects to the session bus and takes `name` (`.instance<pid>` when another ytm has it).
   * Null when there's no session bus (SSH, headless, a container): media keys just don't exist.
   */
  static async start(host: MediaHost, name = MPRIS_NAME): Promise<Mpris | null> {
    let bus: Bus
    try {
      bus = await Bus.connect()
    } catch {
      return null
    }
    try {
      let owned = name
      if (!(await bus.requestName(owned))) {
        owned = `${name}.instance${process.pid}`
        if (!(await bus.requestName(owned))) throw new Error("name taken")
      }
      return new Mpris(bus, host, owned)
    } catch {
      bus.close()
      return null
    }
  }

  /** Called when the bus connection drops (the session bus restarted). */
  set onClose(fn: (() => void) | null) {
    this.bus.onClose = fn
  }

  close(): void {
    this.bus.onClose = null
    this.bus.close()
  }

  private status(s: MediaState): "Playing" | "Paused" | "Stopped" {
    if (!s.track) return "Stopped"
    if (this.stopped !== null && (this.stopped !== s.track.id || !s.paused)) this.stopped = null
    if (this.stopped !== null) return "Stopped"
    return s.paused ? "Paused" : "Playing"
  }

  private playerProps(s = this.host.state()): Record<string, Variant> {
    const has = s.track !== null
    return {
      PlaybackStatus: ["s", this.status(s)],
      LoopStatus: ["s", s.repeat ? "Playlist" : "None"],
      Rate: ["d", 1],
      Shuffle: ["b", s.shuffle],
      Metadata: ["a{sv}", metadataOf(s.track, s.artFile)],
      Volume: ["d", Math.max(0, Math.min(1, s.volume / 100))],
      Position: ["x", micro(s.position)],
      MinimumRate: ["d", 1],
      MaximumRate: ["d", 1],
      CanGoNext: ["b", has],
      CanGoPrevious: ["b", has],
      CanPlay: ["b", true],
      CanPause: ["b", true],
      CanSeek: ["b", has && (s.track?.duration ?? 0) > 0],
      CanControl: ["b", true],
    }
  }

  private mark(s = this.host.state()): void {
    this.lastPosition = s.position
    this.lastAt = performance.now()
    this.lastPlaying = s.track !== null && !s.paused
  }

  /** The daemon's state changed: PropertiesChanged for what's new, Seeked when the position jumped. */
  changed(): void {
    const s = this.host.state()
    const props = this.playerProps(s)
    const changed: Record<string, Variant> = {}
    for (const [k, v] of Object.entries(props)) {
      if (k === "Position") continue
      const json = JSON.stringify(v)
      if (this.sent[k] !== json) {
        changed[k] = v
        this.sent[k] = json
      }
    }
    if (Object.keys(changed).length) this.bus.signal({ path: PATH, interface: PROPS, member: "PropertiesChanged", signature: "sa{sv}as", body: [PLAYER, changed, []] })
    const expected = this.lastPosition + (this.lastPlaying ? (performance.now() - this.lastAt) / 1000 : 0)
    if (!changed.Metadata && Math.abs(s.position - expected) > 1.5) this.seeked(s.position)
    this.mark(s)
  }

  private seeked(seconds: number): void {
    this.bus.signal({ path: PATH, interface: PLAYER, member: "Seeked", signature: "x", body: [micro(seconds)] })
  }

  private async call(m: Message): Promise<{ signature?: string; body?: unknown[] } | void> {
    const iface = m.interface ?? ""
    const member = m.member ?? ""
    if (iface === "org.freedesktop.DBus.Introspectable" && member === "Introspect") {
      return { signature: "s", body: [m.path === PATH ? INTROSPECT : `<node><node name="${(m.path === "/" ? "org" : m.path === "/org" ? "mpris" : "MediaPlayer2")}"/></node>`] }
    }
    if (iface === "org.freedesktop.DBus.Peer" && member === "Ping") return
    if (m.path !== PATH) throw new DBusError("org.freedesktop.DBus.Error.UnknownObject", `no object ${m.path}`)
    if (iface === PROPS) return this.properties(member, m.body)
    if (iface === ROOT || (!iface && (member === "Raise" || member === "Quit"))) {
      if (member === "Raise") return
      if (member === "Quit") {
        await this.host.call("stop")
        return
      }
    }
    if (iface === PLAYER || !iface) return this.player(member, m.body)
    throw new DBusError("org.freedesktop.DBus.Error.UnknownMethod", `${iface}.${member}`)
  }

  private async player(member: string, args: unknown[]): Promise<void> {
    const s = this.host.state()
    switch (member) {
      case "PlayPause":
        if (this.stopped !== null) return this.play()
        await this.host.call("toggle")
        return
      case "Play":
        return this.play()
      case "Pause":
        await this.host.call("pause")
        return
      case "Stop":
        if (!s.track) return
        await this.host.call("pause")
        await this.host.call("seek", { seconds: 0 })
        this.stopped = s.track.id
        this.changed()
        return
      case "Next":
        await this.host.call("next")
        return
      case "Previous":
        // Within a track's first 3 s, the previous track; later, its start (a Seeked).
        await this.host.call("prev")
        setTimeout(() => this.changed(), 150).unref()
        return
      case "Seek": {
        if (!s.track) return
        const offset = Number(args[0] ?? 0) / 1_000_000
        // Past the end means the next track (spec); before the start, the start.
        if (s.track.duration > 0 && s.position + offset >= s.track.duration) {
          await this.host.call("next")
          return
        }
        await this.host.call("seek", { seconds: Math.max(0, s.position + offset) })
        this.seeked(Math.max(0, s.position + offset))
        this.mark()
        return
      }
      case "SetPosition": {
        const [track, position] = args as [string, number]
        if (!s.track || track !== trackPath(s.track.id)) return
        const seconds = Number(position) / 1_000_000
        if (seconds < 0 || (s.track.duration > 0 && seconds > s.track.duration)) return
        await this.host.call("seek", { seconds })
        this.seeked(seconds)
        this.mark()
        return
      }
      case "OpenUri":
        throw new DBusError("org.freedesktop.DBus.Error.NotSupported", "ytm opens no URIs")
      default:
        throw new DBusError("org.freedesktop.DBus.Error.UnknownMethod", `${PLAYER}.${member}`)
    }
  }

  private async play(): Promise<void> {
    this.stopped = null
    await this.host.call("resume")
    this.changed()
  }

  private async properties(member: string, args: unknown[]): Promise<{ signature?: string; body?: unknown[] } | void> {
    const iface = String(args[0] ?? "")
    const all = iface === ROOT ? ROOT_PROPS() : iface === PLAYER ? this.playerProps() : null
    if (!all) throw new DBusError("org.freedesktop.DBus.Error.UnknownInterface", `no interface ${iface}`)
    if (member === "GetAll") return { signature: "a{sv}", body: [all] }
    const name = String(args[1] ?? "")
    if (member === "Get") {
      const v = all[name]
      if (!v) throw new DBusError("org.freedesktop.DBus.Error.UnknownProperty", `no property ${name}`)
      return { signature: "v", body: [v] }
    }
    if (member === "Set") {
      const value = args[2]
      if (iface === PLAYER && name === "Volume") await this.host.call("volume", { level: Math.round(Math.max(0, Math.min(1, Number(value))) * 100) })
      else if (iface === PLAYER && name === "Shuffle") await this.host.call("shuffle", { on: value === true })
      // ytm repeats the queue: Track and Playlist both turn it on.
      else if (iface === PLAYER && name === "LoopStatus") await this.host.call("repeat", { on: value === "Track" || value === "Playlist" })
      else if (iface === PLAYER && name === "Rate") return
      else throw new DBusError("org.freedesktop.DBus.Error.PropertyReadOnly", `${name} is read-only`)
      this.changed()
      return
    }
    throw new DBusError("org.freedesktop.DBus.Error.UnknownMethod", `${PROPS}.${member}`)
  }
}
