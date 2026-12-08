/**
 * `npm run dogfood [-- --local] [--scenario a|b|c[,…]] [--prompt "<text>"] [--out <dir>] [--no-git]`
 *
 * A new user's install through the skill, end to end, as an unprivileged user with no sudo: in
 * Docker (A, B) and in the Incus VM `ytm-lab-ubuntu` (C, restored to its `clean` snapshot before
 * and after every run, and left stopped). Claude Code from its installer, `npx skills add ohernandezdev/ytmusic-tui` (or this
 * checkout with --local, its package served from a one-package registry), then
 * `claude -p "instala ytm y pon algo de música"`. scripts/dogfood/judge.ts reads what it left.
 *
 * Auth: the host's Claude Code OAuth *access* token (or CLAUDE_CODE_OAUTH_TOKEN from
 * `claude setup-token`), written to the machine's stdin. The refresh token never leaves the host,
 * so the container can't refresh or rotate the host's login; nothing is written to disk, the
 * image or argv, and every file of the run is scanned for the token before it's kept.
 */
import { execFileSync, spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join, resolve } from "node:path"
import { judge, type Verdict } from "./judge.ts"

const here = import.meta.dirname
const repo = resolve(here, "..", "..")
const args = process.argv.slice(2)
const flag = (name: string): string | undefined => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : undefined
}
const local = args.includes("--local")
const VM = flag("--vm") ?? "ytm-lab-ubuntu"
const haveVm = spawnSync("incus", ["info", VM], { stdio: "ignore" }).status === 0
const scenarios = flag("--scenario") ? flag("--scenario")!.split(",") : haveVm ? ["a", "b", "c"] : ["a", "b"]
const prompt = flag("--prompt") ?? "instala ytm y pon algo de música"
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
const outRoot = resolve(flag("--out") ?? join(process.env.XDG_CACHE_HOME ?? join(homedir(), ".cache"), "ytm-dogfood", stamp))
const SCENARIO_NAME: Record<string, string> = {
  a: "A: Node 24 per user (nodejs.org tarball in ~/.local)",
  b: "B: Node 24 system-wide (NodeSource), npm i -g → EACCES",
  c: `C: Incus VM ${VM} (Ubuntu 24.04 cloud image, systemd, user not in sudoers), Node 24 per user`,
}

function token(): string {
  if (process.env.CLAUDE_CODE_OAUTH_TOKEN) return process.env.CLAUDE_CODE_OAUTH_TOKEN
  const file = join(homedir(), ".claude", ".credentials.json")
  const oauth = JSON.parse(readFileSync(file, "utf8")).claudeAiOauth as { accessToken?: string; expiresAt?: number } | undefined
  if (!oauth?.accessToken) throw new Error(`no Claude Code login in ${file}: sign in on the host, or set CLAUDE_CODE_OAUTH_TOKEN (claude setup-token)`)
  const left = (oauth.expiresAt ?? 0) - Date.now()
  // The host refreshes it on its own; the container must never need to.
  if (left < 40 * 60_000) throw new Error(`the host's access token expires in ${Math.round(left / 60_000)} min: run any claude command on the host to refresh it, then retry`)
  return oauth.accessToken
}

function docker(argv: string[], opts: { quiet?: boolean } = {}): string {
  return execFileSync("docker", argv, { encoding: "utf8", stdio: ["ignore", "pipe", opts.quiet ? "pipe" : "inherit"], maxBuffer: 64 << 20 })
}

/** This checkout as a package and a skill repo, for --local. */
function stageLocal(dir: string): void {
  const pkg = join(dir, "pkg")
  mkdirSync(pkg, { recursive: true })
  const packed = JSON.parse(execFileSync("npm", ["pack", "--json", "--pack-destination", pkg], { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }))[0] as { filename: string }
  renameSync(join(pkg, packed.filename.replace(/^@ohernandezdev\//, "ohernandezdev-")), join(pkg, "ytm.tgz"))
  const tgz = readFileSync(join(pkg, "ytm.tgz"))
  const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8"))
  delete manifest.scripts
  delete manifest.devDependencies
  manifest.dist = { tarball: "http://127.0.0.1:4873/ytm.tgz", shasum: createHash("sha1").update(tgz).digest("hex"), integrity: `sha512-${createHash("sha512").update(tgz).digest("base64")}` }
  writeFileSync(join(pkg, "packument.json"), JSON.stringify({ name: manifest.name, "dist-tags": { latest: manifest.version }, versions: { [manifest.version]: manifest } }))
  // The skill repo as `npx skills add` sees it on GitHub: only skills/ (node_modules has others).
  cpSync(join(repo, "skills"), join(dir, "local-repo", "skills"), { recursive: true })
  cpSync(join(repo, "README.md"), join(dir, "local-repo", "README.md"))
}

/** Replaces the token wherever it landed in the run's files; true if it was found. */
function scrub(dir: string, secret: string): boolean {
  let found = false
  for (const name of readdirSync(dir, { recursive: true }) as string[]) {
    const path = join(dir, name)
    if (!statSync(path).isFile() || statSync(path).size > 64 << 20) continue
    const text = readFileSync(path, "latin1")
    if (!text.includes(secret)) continue
    found = true
    writeFileSync(path, text.split(secret).join("[REDACTED]"), "latin1")
  }
  return found
}

type Result = Verdict & { scenario: string; dir: string; leaked: boolean; wallMs: number }

/** Judges a finished run: the token scrubbed from its files first, then the verdict saved. */
function finish(scenario: string, dir: string, secret: string, wallMs: number): Result {
  const leaked = scrub(dir, secret)
  const verdict = judge(dir, prompt)
  if (leaked) {
    verdict.checks.push({ name: "token stayed out of the run's files", ok: false, detail: "found and redacted" })
    verdict.ok = false
  }
  writeFileSync(join(dir, "verdict.json"), JSON.stringify(verdict, null, 2))
  return { ...verdict, scenario, dir, leaked, wallMs }
}

const incus = (argv: string[], input?: string): string => execFileSync("incus", argv, { encoding: "utf8", input, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], maxBuffer: 64 << 20 })
const asRoot = (script: string): string => incus(["exec", VM, "--", "bash", "-c", script])

/**
 * Scenario C on the VM: restore `clean`, boot, give it what a developer's desktop has (PulseAudio,
 * git: `npx skills add` clones with it and the cloud image has none; `--no-git` leaves it out, and
 * the skill install fails with `spawn git ENOENT`) plus inotify for the canaries, the user's
 * Node 24 and the canaries; then the same container.sh as the user, through `su -` (a real login:
 * PAM, systemd's runtime dir). Writes outside $HOME and /tmp: every file the user owns, changed
 * after the start, anywhere else on the root filesystem or in /dev/shm.
 */
async function runVm(secret: string): Promise<Result> {
  const dir = join(outRoot, "c")
  mkdirSync(dir, { recursive: true })
  const started = Date.now()
  try {
    spawnSync("incus", ["stop", "--force", VM], { stdio: "ignore" })
    incus(["snapshot", "restore", VM, "clean"])
    incus(["start", VM])
    for (let i = 0; i < 90 && spawnSync("incus", ["exec", VM, "--", "true"], { stdio: "ignore" }).status !== 0; i++) await new Promise((r) => setTimeout(r, 2000))
    asRoot("cloud-init status --wait >/dev/null 2>&1 || true")
    const user = flag("--vm-user") ?? "dogfood"
    const packages = ["pulseaudio", "inotify-tools", ...(args.includes("--no-git") ? [] : ["git"])]
    asRoot(`export DEBIAN_FRONTEND=noninteractive; apt-get update -qq && apt-get install -y -qq --no-install-recommends ${packages.join(" ")} >/dev/null`)
    asRoot("mkdir -p /opt/dogfood/harness /opt/dogfood/pkg /opt/dogfood/local-repo")
    for (const f of ["container.sh", "approve-mcp.mjs", "registry.mjs", "setup-user.sh"]) incus(["file", "push", join(here, f), `${VM}/opt/dogfood/harness/${f}`])
    if (local) {
      for (const f of ["packument.json", "ytm.tgz"]) incus(["file", "push", join(outRoot, "pkg", f), `${VM}/opt/dogfood/pkg/${f}`])
      incus(["file", "push", "-r", join(outRoot, "local-repo", "skills"), `${VM}/opt/dogfood/local-repo/`])
      incus(["file", "push", join(outRoot, "local-repo", "README.md"), `${VM}/opt/dogfood/local-repo/README.md`])
    }
    asRoot(`chmod -R a+rX /opt/dogfood && chmod +x /opt/dogfood/harness/*.sh && su - ${user} -c '/opt/dogfood/harness/setup-user.sh c' && install -d -o ${user} -g ${user} /tmp/dogfood-out && touch /root/dogfood-start && sleep 1`)
    const env = `DOGFOOD_OUT=/tmp/dogfood-out DOGFOOD_HARNESS=/opt/dogfood/harness DOGFOOD_PKG=/opt/dogfood/pkg DOGFOOD_REPO=/opt/dogfood/local-repo DOGFOOD_LOCAL=${local ? 1 : 0} DOGFOOD_PROMPT=${JSON.stringify(prompt)}`
    const child = spawn("incus", ["exec", VM, "-T", "--", "su", "-", user, "-c", `${env} /opt/dogfood/harness/container.sh >/tmp/dogfood-out/container.log 2>&1`], { stdio: ["pipe", "inherit", "inherit"] })
    child.stdin.end(secret + "\n")
    await new Promise<void>((done) => child.on("exit", () => done()))
    const changed = asRoot(`find / /dev/shm -xdev -user ${user} -newer /root/dogfood-start 2>/dev/null | grep -v -e '^/home/${user}\(/\|$\)' -e '^/tmp\(/\|$\)' -e '^/proc/' | sed 's/^/A /' || true`)
    writeFileSync(join(dir, "diff.txt"), changed)
    const pulled = join(dir, "pulled")
    mkdirSync(pulled, { recursive: true })
    incus(["file", "pull", "-r", `${VM}/tmp/dogfood-out`, pulled])
    for (const f of readdirSync(join(pulled, "dogfood-out"))) renameSync(join(pulled, "dogfood-out", f), join(dir, f))
    spawnSync("rm", ["-rf", pulled])
    asRoot("rm -rf /tmp/dogfood-out /opt/dogfood /root/dogfood-start")
  } catch (error) {
    writeFileSync(join(dir, "harness-error.txt"), String((error as Error).message).split(secret).join("[REDACTED]"))
  } finally {
    // Nothing of the run stays in the VM: back to `clean`, stopped.
    spawnSync("incus", ["stop", "--force", VM], { stdio: "ignore" })
    spawnSync("incus", ["snapshot", "restore", VM, "clean"], { stdio: "ignore" })
  }
  return finish("c", dir, secret, Date.now() - started)
}

async function runScenario(scenario: string, secret: string): Promise<Result> {
  if (scenario === "c") return runVm(secret)
  const dir = join(outRoot, scenario)
  mkdirSync(dir, { recursive: true })
  const name = `ytm-dogfood-${scenario}-${stamp.toLowerCase()}-${process.pid}`
  const mounts = ["-v", `${dir}:/out`, "-v", `${here}:/dogfood:ro`]
  if (local) mounts.push("-v", `${join(outRoot, "pkg")}:/pkg:ro`, "-v", `${join(outRoot, "local-repo")}:/local-repo:ro`)
  const started = Date.now()
  const child = spawn("docker", ["run", "-i", "--name", name, ...mounts, "-e", `DOGFOOD_PROMPT=${prompt}`, "-e", `DOGFOOD_LOCAL=${local ? 1 : 0}`, `ytm-dogfood:${scenario}`, "/dogfood/container.sh"], { stdio: ["pipe", "inherit", "inherit"] })
  child.stdin.end(secret + "\n")
  await new Promise<void>((done) => child.on("exit", () => done()))
  const wallMs = Date.now() - started
  // ~10,000 lines (1+ MB): spawnSync's default 1 MB buffer cut the last line ("A /home").
  const diff = spawnSync("docker", ["diff", name], { encoding: "utf8", maxBuffer: 256 << 20 })
  if (diff.status === 0) writeFileSync(join(dir, "diff.txt"), diff.stdout)
  spawnSync("docker", ["rm", "-f", name], { stdio: "ignore" })
  return finish(scenario, dir, secret, wallMs)
}

const mb = (bytes: number): string => (bytes / 1e6).toFixed(1)

async function main(): Promise<number> {
  mkdirSync(outRoot, { recursive: true })
  const secret = token()
  for (const s of scenarios.filter((s) => s !== "c")) docker(["build", "-q", "-t", `ytm-dogfood:${s}`, "--build-arg", `SCENARIO=${s}`, here], { quiet: true })
  if (local) stageLocal(outRoot)
  process.stdout.write(`dogfood (${local ? "this checkout" : "published package and skill"}), prompt "${prompt}", out ${outRoot}\n`)
  const results = await Promise.all(scenarios.map((s) => runScenario(s, secret)))
  // Dangling layers from rebuilds; the two tagged images stay as the cache.
  spawnSync("docker", ["image", "prune", "-f", "--filter", "dangling=true"], { stdio: "ignore" })
  for (const r of results) {
    const rx = r.phases.reduce((n, p) => n + p.rxBytes, 0)
    process.stdout.write(`\n${r.ok ? "PASS" : "FAIL"}  ${SCENARIO_NAME[r.scenario] ?? r.scenario}  (${(r.wallMs / 1000).toFixed(0)} s, ${mb(rx)} MB downloaded; ${r.model}, ${r.permissionMode} mode${r.costUsd !== null ? `, $${r.costUsd.toFixed(2)}` : ""})\n`)
    for (const p of r.phases) process.stdout.write(`      ${p.phase.padEnd(15)} ${(p.ms / 1000).toFixed(1).padStart(6)} s ${mb(p.rxBytes).padStart(7)} MB  exit ${p.code}\n`)
    for (const c of r.checks.filter((c) => !c.name.startsWith("phase") || !c.ok)) process.stdout.write(`  ${c.ok ? "ok  " : "FAIL"} ${c.name}: ${c.detail}\n`)
    process.stdout.write(`  commands the agent ran (${r.commands.length}):\n${r.commands.map((c) => `      $ ${c.split("\n").join("\n        ")}`).join("\n")}\n`)
    process.stdout.write(`  permission prompts a default-mode user would see (${r.prompts.length}):\n${r.prompts.map((p) => `      ? ${p.split("\n").join("\n        ")}`).join("\n") || "      none"}\n`)
    process.stdout.write(`  agent's last words: ${r.result.replace(/\s+/g, " ").slice(0, 400)}\n`)
  }
  writeFileSync(join(outRoot, "summary.json"), JSON.stringify(results.map(({ dir: _, ...r }) => r), null, 2))
  const leftover = docker(["ps", "-aq", "--filter", `name=ytm-dogfood-.*-${process.pid}$`], { quiet: true }).trim()
  if (leftover) process.stdout.write(`\nwarning: containers left: ${leftover}\n`)
  return results.every((r) => r.ok) ? 0 : 1
}

if (!existsSync(join(here, "Dockerfile"))) throw new Error("run from the repo")
process.exitCode = await main()
