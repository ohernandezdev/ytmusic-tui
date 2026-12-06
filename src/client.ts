import { connect, type Socket } from "node:net"
import { startDetached } from "./launch.ts"
import { socketPath } from "./paths.ts"
import { readLines, RpcError, send } from "./rpc.ts"

/** A connection to the daemon, started if it isn't running. */
export class Client {
  private socket: Socket
  private nextId = 1
  private waiting = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  private listeners = new Set<(event: string, data: any) => void>()
  closed = false
  onClose: (() => void) | null = null

  private constructor(socket: Socket) {
    this.socket = socket
    readLines(socket, (message) => {
      if (message.method === "event") {
        const params = message.params as { event: string; data: unknown }
        for (const listener of this.listeners) listener(params.event, params.data)
        return
      }
      const id = message.id as number
      const waiter = this.waiting.get(id)
      if (!waiter) return
      this.waiting.delete(id)
      if (message.error) {
        const e = message.error as { code: number; message: string; data?: unknown }
        waiter.reject(new RpcError(e.code, e.message, e.data))
      } else waiter.resolve(message.result)
    })
    socket.on("close", () => {
      this.closed = true
      for (const waiter of this.waiting.values()) waiter.reject(new Error("the daemon closed the connection"))
      this.waiting.clear()
      this.onClose?.()
    })
    socket.on("error", () => undefined)
  }

  static async connect(start = true): Promise<Client> {
    const path = socketPath()
    const attempt = () =>
      new Promise<Socket>((resolve, reject) => {
        const socket = connect(path)
        socket.once("connect", () => resolve(socket))
        socket.once("error", reject)
      })
    try {
      return new Client(await attempt())
    } catch (error) {
      if (!start) throw error
      await startDetached()
      return new Client(await attempt())
    }
  }

  call<T = any>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.closed) return Promise.reject(new Error("not connected to the daemon"))
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve, reject })
      send(this.socket, { jsonrpc: "2.0", id, method, params })
    })
  }

  async subscribe(listener: (event: string, data: any) => void): Promise<void> {
    this.listeners.add(listener)
    await this.call("subscribe")
  }

  close(): void {
    this.closed = true
    this.socket.end()
    this.socket.destroy()
  }
}
