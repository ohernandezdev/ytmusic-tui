import type { Socket } from "node:net"

/** A JSON-RPC 2.0 error the daemon answers with: `data` carries `{error, until | retryAfter}`. */
export class RpcError extends Error {
  code: number
  data: unknown
  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.code = code
    this.data = data
  }
}

export interface Request {
  jsonrpc: "2.0"
  id?: number | string | null
  method: string
  params?: Record<string, unknown>
}

/** Calls `onMessage` for each newline-delimited JSON message read from `socket`. */
export function readLines(socket: Socket, onMessage: (message: Record<string, unknown>) => void): void {
  let buffer = ""
  socket.setEncoding("utf8")
  socket.on("data", (chunk: string) => {
    buffer += chunk
    let at: number
    while ((at = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, at)
      buffer = buffer.slice(at + 1)
      if (!line.trim()) continue
      try {
        onMessage(JSON.parse(line) as Record<string, unknown>)
      } catch {
        // Not JSON: ignored.
      }
    }
  })
}

export function send(socket: Socket, message: unknown): void {
  if (!socket.destroyed && socket.writable) socket.write(JSON.stringify(message) + "\n")
}
