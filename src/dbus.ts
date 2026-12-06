/**
 * A minimal D-Bus client for the session bus: SASL EXTERNAL, the wire format, method calls,
 * replies, errors and signals. Enough for an MPRIS player (src/mpris.ts) with no dependency:
 * dbus-next pulls a native optional module (usocket, node-gyp) and seven packages unmaintained
 * since 2022.
 *
 * platform-only: linux (D-Bus is the freedesktop session bus; macOS and Windows have none).
 *
 * Types: y b n q i u x t d s o g v, arrays `a…`, structs `(…)`, dict entries `{…}`. Writing a
 * variant takes `[signature, value]`; reading one gives the value. `x`/`t` read as numbers.
 */
import { connect, type Socket } from "node:net"

export type Variant = [signature: string, value: unknown]

export interface Message {
  type: number
  flags: number
  serial: number
  path?: string
  interface?: string
  member?: string
  errorName?: string
  replySerial?: number
  destination?: string
  sender?: string
  signature: string
  body: unknown[]
}

export const METHOD_CALL = 1
export const METHOD_RETURN = 2
export const ERROR = 3
export const SIGNAL = 4
const NO_REPLY_EXPECTED = 1

/** An error a handler throws to answer a call with a D-Bus error. */
export class DBusError extends Error {
  readonly name_: string
  constructor(name: string, message: string) {
    super(message)
    this.name_ = name
  }
}

const ALIGN: Record<string, number> = { y: 1, b: 4, n: 2, q: 2, i: 4, u: 4, x: 8, t: 8, d: 8, s: 4, o: 4, g: 1, v: 1, a: 4, "(": 8, "{": 8, h: 4 }

/** The end of the single complete type starting at `i`. */
function typeEnd(sig: string, i: number): number {
  const c = sig[i]
  if (c === "a") return typeEnd(sig, i + 1)
  if (c === "(" || c === "{") {
    const close = c === "(" ? ")" : "}"
    let j = i + 1
    while (sig[j] !== close) {
      if (j >= sig.length) throw new Error(`bad signature ${sig}`)
      j = typeEnd(sig, j)
    }
    return j + 1
  }
  if (!c || !(c in ALIGN)) throw new Error(`bad signature ${sig}`)
  return i + 1
}

/** A signature's complete types: `a{sv}as` → [`a{sv}`, `as`]. */
export function splitSignature(sig: string): string[] {
  const out: string[] = []
  for (let i = 0; i < sig.length; ) {
    const end = typeEnd(sig, i)
    out.push(sig.slice(i, end))
    i = end
  }
  return out
}

class Writer {
  buf = Buffer.alloc(256)
  off = 0

  private ensure(n: number): void {
    if (this.off + n <= this.buf.length) return
    const next = Buffer.alloc(Math.max(this.buf.length * 2, this.off + n))
    this.buf.copy(next, 0, 0, this.off)
    this.buf = next
  }
  align(n: number): void {
    const pad = (n - (this.off % n)) % n
    this.ensure(pad)
    this.buf.fill(0, this.off, this.off + pad)
    this.off += pad
  }
  bytes(b: Buffer): void {
    this.ensure(b.length)
    b.copy(this.buf, this.off)
    this.off += b.length
  }
  u8(v: number): void {
    this.ensure(1)
    this.buf.writeUInt8(v, this.off++)
  }
  u32(v: number): void {
    this.align(4)
    this.ensure(4)
    this.buf.writeUInt32LE(v >>> 0, this.off)
    this.off += 4
  }
  write(type: string, value: unknown): void {
    const c = type[0]!
    switch (c) {
      case "y":
        return this.u8(Number(value))
      case "b":
        return this.u32(value ? 1 : 0)
      case "n":
      case "q":
        this.align(2)
        this.ensure(2)
        if (c === "n") this.buf.writeInt16LE(Number(value), this.off)
        else this.buf.writeUInt16LE(Number(value), this.off)
        this.off += 2
        return
      case "i":
        this.align(4)
        this.ensure(4)
        this.buf.writeInt32LE(Number(value), this.off)
        this.off += 4
        return
      case "u":
      case "h":
        return this.u32(Number(value))
      case "x":
      case "t":
        this.align(8)
        this.ensure(8)
        if (c === "x") this.buf.writeBigInt64LE(BigInt(Math.trunc(Number(value))), this.off)
        else this.buf.writeBigUInt64LE(BigInt(Math.trunc(Number(value))), this.off)
        this.off += 8
        return
      case "d":
        this.align(8)
        this.ensure(8)
        this.buf.writeDoubleLE(Number(value), this.off)
        this.off += 8
        return
      case "s":
      case "o": {
        const b = Buffer.from(String(value), "utf8")
        this.u32(b.length)
        this.bytes(b)
        return this.u8(0)
      }
      case "g": {
        const b = Buffer.from(String(value), "ascii")
        this.u8(b.length)
        this.bytes(b)
        return this.u8(0)
      }
      case "v": {
        const [sig, inner] = value as Variant
        this.write("g", sig)
        return this.write(sig, inner)
      }
      case "a": {
        const elem = type.slice(1)
        this.u32(0)
        const lengthAt = this.off - 4
        this.align(ALIGN[elem[0]!]!)
        const start = this.off
        const items = elem[0] === "{" && !Array.isArray(value) ? Object.entries(value as Record<string, unknown>) : (value as unknown[])
        for (const item of items) this.write(elem, item)
        this.buf.writeUInt32LE(this.off - start, lengthAt)
        return
      }
      case "(":
      case "{": {
        this.align(8)
        const fields = splitSignature(type.slice(1, -1))
        const values = value as unknown[]
        fields.forEach((f, i) => this.write(f, values[i]))
        return
      }
      default:
        throw new Error(`can't write type ${type}`)
    }
  }
  done(): Buffer {
    return this.buf.subarray(0, this.off)
  }
}

class Reader {
  private buf: Buffer
  off: number
  private little: boolean
  constructor(buf: Buffer, off: number, little: boolean) {
    this.buf = buf
    this.off = off
    this.little = little
  }
  align(n: number): void {
    this.off += (n - (this.off % n)) % n
  }
  u32(): number {
    this.align(4)
    const v = this.little ? this.buf.readUInt32LE(this.off) : this.buf.readUInt32BE(this.off)
    this.off += 4
    return v
  }
  read(type: string): unknown {
    const c = type[0]!
    const L = this.little
    switch (c) {
      case "y":
        return this.buf.readUInt8(this.off++)
      case "b":
        return this.u32() !== 0
      case "n":
      case "q": {
        this.align(2)
        const v = c === "n" ? (L ? this.buf.readInt16LE(this.off) : this.buf.readInt16BE(this.off)) : L ? this.buf.readUInt16LE(this.off) : this.buf.readUInt16BE(this.off)
        this.off += 2
        return v
      }
      case "i": {
        this.align(4)
        const v = L ? this.buf.readInt32LE(this.off) : this.buf.readInt32BE(this.off)
        this.off += 4
        return v
      }
      case "u":
      case "h":
        return this.u32()
      case "x":
      case "t": {
        this.align(8)
        const v = c === "x" ? (L ? this.buf.readBigInt64LE(this.off) : this.buf.readBigInt64BE(this.off)) : L ? this.buf.readBigUInt64LE(this.off) : this.buf.readBigUInt64BE(this.off)
        this.off += 8
        return Number(v)
      }
      case "d": {
        this.align(8)
        const v = L ? this.buf.readDoubleLE(this.off) : this.buf.readDoubleBE(this.off)
        this.off += 8
        return v
      }
      case "s":
      case "o": {
        const n = this.u32()
        const v = this.buf.toString("utf8", this.off, this.off + n)
        this.off += n + 1
        return v
      }
      case "g": {
        const n = this.buf.readUInt8(this.off++)
        const v = this.buf.toString("ascii", this.off, this.off + n)
        this.off += n + 1
        return v
      }
      case "v": {
        const sig = this.read("g") as string
        return this.read(sig)
      }
      case "a": {
        const elem = type.slice(1)
        const n = this.u32()
        this.align(ALIGN[elem[0]!]!)
        const end = this.off + n
        const out: unknown[] = []
        while (this.off < end) out.push(this.read(elem))
        return out
      }
      case "(":
      case "{": {
        this.align(8)
        return splitSignature(type.slice(1, -1)).map((f) => this.read(f))
      }
      default:
        throw new Error(`can't read type ${type}`)
    }
  }
}

const FIELDS: [keyof Message, number, string][] = [
  ["path", 1, "o"],
  ["interface", 2, "s"],
  ["member", 3, "s"],
  ["errorName", 4, "s"],
  ["replySerial", 5, "u"],
  ["destination", 6, "s"],
  ["sender", 7, "s"],
]

/** A message on the wire (little-endian). */
export function encodeMessage(m: Omit<Message, "body" | "signature"> & { signature?: string; body?: unknown[] }): Buffer {
  const signature = m.signature ?? ""
  const body = new Writer()
  const types = splitSignature(signature)
  types.forEach((t, i) => body.write(t, m.body?.[i]))
  const b = body.done()
  const fields: [number, Variant][] = []
  for (const [key, code, sig] of FIELDS) if (m[key] !== undefined) fields.push([code, [sig, m[key]]])
  if (signature) fields.push([8, ["g", signature]])
  const head = new Writer()
  head.u8(0x6c) // 'l'
  head.u8(m.type)
  head.u8(m.flags)
  head.u8(1)
  head.u32(b.length)
  head.u32(m.serial)
  head.write("a(yv)", fields)
  head.align(8)
  return Buffer.concat([head.done(), b])
}

/** The length of the first complete message in `buf`, or 0 when more bytes are needed. */
export function messageLength(buf: Buffer): number {
  if (buf.length < 16) return 0
  const little = buf[0] === 0x6c
  const bodyLength = little ? buf.readUInt32LE(4) : buf.readUInt32BE(4)
  const fieldsLength = little ? buf.readUInt32LE(12) : buf.readUInt32BE(12)
  const headerEnd = 16 + fieldsLength
  const total = headerEnd + ((8 - (headerEnd % 8)) % 8) + bodyLength
  return buf.length >= total ? total : 0
}

export function decodeMessage(buf: Buffer): Message {
  const little = buf[0] === 0x6c
  const r = new Reader(buf, 12, little)
  const fields = r.read("a(yv)") as [number, unknown][]
  r.align(8)
  const m: Message = { type: buf[1]!, flags: buf[2]!, serial: little ? buf.readUInt32LE(8) : buf.readUInt32BE(8), signature: "", body: [] }
  for (const [code, value] of fields) {
    const f = FIELDS.find((x) => x[1] === code)
    if (f) (m as unknown as Record<string, unknown>)[f[0]] = value
    else if (code === 8) m.signature = String(value)
  }
  m.body = splitSignature(m.signature).map((t) => r.read(t))
  return m
}

/** `unix:path=…` or `unix:abstract=…` from a D-Bus address (the first unix transport). */
export function socketOf(address: string): string | null {
  for (const part of address.split(";")) {
    if (!part.startsWith("unix:")) continue
    const kv = Object.fromEntries(part.slice(5).split(",").map((p) => p.split("=") as [string, string]))
    const unescape = (s: string) => s.replace(/%([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    if (kv.path) return unescape(kv.path)
    // Node reaches Linux abstract sockets with a leading NUL.
    if (kv.abstract) return `\0${unescape(kv.abstract)}`
  }
  return null
}

export type CallHandler = (m: Message) => Promise<{ signature?: string; body?: unknown[] } | void> | { signature?: string; body?: unknown[] } | void

/** One connection to a message bus. */
export class Bus {
  name = ""
  onCall: CallHandler | null = null
  onClose: (() => void) | null = null
  private serial = 1
  private buffer: Buffer = Buffer.alloc(0)
  private waiting = new Map<number, { resolve: (m: Message) => void; reject: (e: Error) => void }>()

  private socket: Socket

  private constructor(socket: Socket) {
    this.socket = socket
    socket.on("data", (chunk: Buffer) => this.data(chunk))
    socket.on("close", () => {
      for (const w of this.waiting.values()) w.reject(new Error("D-Bus connection closed"))
      this.waiting.clear()
      this.onClose?.()
    })
    socket.on("error", () => undefined)
  }

  /** Connects, authenticates (EXTERNAL, this uid) and says Hello. Rejects within `timeoutMs`. */
  static async connect(address = process.env.DBUS_SESSION_BUS_ADDRESS ?? "", timeoutMs = 2000): Promise<Bus> {
    const path = socketOf(address)
    if (!path) throw new Error("no D-Bus session bus")
    const socket = connect(path)
    const timer = setTimeout(() => socket.destroy(new Error("D-Bus: timed out")), timeoutMs)
    try {
      await new Promise<void>((resolve, reject) => {
        socket.once("error", reject)
        socket.once("connect", () => {
          const uid = String(process.getuid?.() ?? 0)
          socket.write(`\0AUTH EXTERNAL ${Buffer.from(uid).toString("hex")}\r\n`)
        })
        let line = ""
        const onData = (chunk: Buffer) => {
          line += chunk.toString("latin1")
          if (!line.includes("\r\n")) return
          socket.off("data", onData)
          if (!line.startsWith("OK ")) return reject(new Error(`D-Bus auth: ${line.trim()}`))
          socket.write("BEGIN\r\n")
          socket.off("error", reject)
          resolve()
        }
        socket.on("data", onData)
      })
    } catch (error) {
      clearTimeout(timer)
      socket.destroy()
      throw error
    }
    const bus = new Bus(socket)
    try {
      const [name] = await bus.call({ destination: "org.freedesktop.DBus", path: "/org/freedesktop/DBus", interface: "org.freedesktop.DBus", member: "Hello" })
      bus.name = String(name)
    } finally {
      clearTimeout(timer)
    }
    return bus
  }

  private data(chunk: Buffer): void {
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk
    for (let n = messageLength(this.buffer); n > 0; n = messageLength(this.buffer)) {
      const raw = this.buffer.subarray(0, n)
      this.buffer = this.buffer.subarray(n)
      let m: Message
      try {
        m = decodeMessage(raw)
      } catch {
        continue
      }
      this.dispatch(m)
    }
  }

  private dispatch(m: Message): void {
    if ((m.type === METHOD_RETURN || m.type === ERROR) && m.replySerial !== undefined) {
      const w = this.waiting.get(m.replySerial)
      if (!w) return
      this.waiting.delete(m.replySerial)
      if (m.type === METHOD_RETURN) w.resolve(m)
      else w.reject(new DBusError(m.errorName ?? "org.freedesktop.DBus.Error.Failed", String(m.body[0] ?? m.errorName)))
      return
    }
    if (m.type !== METHOD_CALL) return
    const reply = (r: { signature?: string; body?: unknown[] } | void) => {
      if (m.flags & NO_REPLY_EXPECTED) return
      this.send({ type: METHOD_RETURN, flags: NO_REPLY_EXPECTED, replySerial: m.serial, destination: m.sender, signature: r?.signature ?? "", body: r?.body ?? [] })
    }
    const fail = (error: unknown) => {
      if (m.flags & NO_REPLY_EXPECTED) return
      const name = error instanceof DBusError ? error.name_ : "org.freedesktop.DBus.Error.Failed"
      this.send({ type: ERROR, flags: NO_REPLY_EXPECTED, replySerial: m.serial, destination: m.sender, errorName: name, signature: "s", body: [String((error as Error)?.message ?? error)] })
    }
    if (!this.onCall) return fail(new DBusError("org.freedesktop.DBus.Error.UnknownMethod", "no handler"))
    try {
      Promise.resolve(this.onCall(m)).then(reply, fail)
    } catch (error) {
      fail(error)
    }
  }

  private send(m: Omit<Message, "serial" | "signature" | "body"> & { signature?: string; body?: unknown[] }): number {
    const serial = this.serial++
    if (!this.socket.destroyed) this.socket.write(encodeMessage({ ...m, serial }))
    return serial
  }

  /** A method call; resolves with the reply's body, rejects with a DBusError. */
  call(c: { destination: string; path: string; interface: string; member: string; signature?: string; body?: unknown[] }): Promise<unknown[]> {
    return new Promise((resolve, reject) => {
      const serial = this.send({ type: METHOD_CALL, flags: 0, ...c })
      this.waiting.set(serial, { resolve: (m) => resolve(m.body), reject })
    })
  }

  /** Emits a signal. */
  signal(s: { path: string; interface: string; member: string; signature?: string; body?: unknown[] }): void {
    this.send({ type: SIGNAL, flags: NO_REPLY_EXPECTED, ...s })
  }

  /** Asks for a well-known name; true when this connection is its primary owner. */
  async requestName(name: string): Promise<boolean> {
    // DO_NOT_QUEUE: owned now, or not at all.
    const [code] = await this.call({ destination: "org.freedesktop.DBus", path: "/org/freedesktop/DBus", interface: "org.freedesktop.DBus", member: "RequestName", signature: "su", body: [name, 4] })
    return code === 1 || code === 4
  }

  close(): void {
    this.socket.destroy()
  }
}
