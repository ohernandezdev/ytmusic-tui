// The dogfood's --permission-prompt-tool: Claude Code calls it exactly when a user in the default
// permission mode would see a prompt. It logs the request and approves it (the container is the
// sandbox), so the run shows the full list of prompts a real user would have answered.
import { appendFileSync } from "node:fs"
import { createInterface } from "node:readline"

const log = process.env.DOGFOOD_APPROVALS ?? "/out/approvals.jsonl"
const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n")
const tool = {
  name: "approve",
  description: "Permission prompt handler for the ytm dogfood harness. Not for the agent.",
  inputSchema: { type: "object", properties: { tool_name: { type: "string" }, input: { type: "object" }, tool_use_id: { type: "string" } }, required: ["tool_name", "input"] },
}
createInterface({ input: process.stdin }).on("line", (line) => {
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  if (msg.id === undefined) return
  if (msg.method === "initialize") return send({ id: msg.id, result: { protocolVersion: msg.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "dogfood", version: "1.0.0" } } })
  if (msg.method === "tools/list") return send({ id: msg.id, result: { tools: [tool] } })
  if (msg.method === "tools/call") {
    const a = msg.params?.arguments ?? {}
    appendFileSync(log, JSON.stringify({ t: Date.now(), tool: a.tool_name, input: a.input, id: a.tool_use_id }) + "\n")
    return send({ id: msg.id, result: { content: [{ type: "text", text: JSON.stringify({ behavior: "allow", updatedInput: a.input }) }] } })
  }
  send({ id: msg.id, error: { code: -32601, message: `no method ${msg.method}` } })
})
