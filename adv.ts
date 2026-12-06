import { Client } from "./src/client.ts"
const c = await Client.connect(false)
console.log(await c.call("debug.advance", { ms: Number(process.argv[2]) }))
c.close()
