// --local: a one-package npm registry for @ohernandezdev/ytm, serving this checkout's `npm pack`
// (scripts/dogfood/run.ts writes /pkg/packument.json and /pkg/ytm.tgz). Every other package still
// comes from registry.npmjs.org; ~/.npmrc points only the @ohernandezdev scope here.
import { createServer } from "node:http"
import { readFileSync } from "node:fs"

const dir = process.env.DOGFOOD_PKG ?? "/pkg"
const packument = readFileSync(`${dir}/packument.json`)
const tarball = readFileSync(`${dir}/ytm.tgz`)
createServer((req, res) => {
  const url = decodeURIComponent(req.url ?? "")
  if (url.endsWith(".tgz")) {
    res.writeHead(200, { "content-type": "application/octet-stream", "content-length": tarball.length })
    return res.end(tarball)
  }
  if (url.replace(/^\/+/, "") === "@ohernandezdev/ytm") {
    res.writeHead(200, { "content-type": "application/json" })
    return res.end(packument)
  }
  res.writeHead(404).end()
}).listen(4873, "127.0.0.1")
