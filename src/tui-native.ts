// The UI alone, for a native build (scriptc): the daemon, CLI and MCP server run on Node.
import { start } from "./app.ts"
process.exitCode = await start()
