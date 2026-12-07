/**
 * `ytm --help` names every command the registry binds, and every flag of each (agents read it to
 * find what exists: QA r2 core flows L8, "the usage text omits real flags"). Offline: no daemon.
 */
import assert from "node:assert/strict"
import { test } from "node:test"
import { ACTIONS } from "../src/actions/registry.ts"
import { ytm } from "./helpers.ts"

test("ytm --help: every command and every flag of the registry, the views and the panels", () => {
  const r = ytm(["--help"], 10_000)
  assert.equal(r.code, 0)
  const usage = r.stdout
  const lines = usage.split("\n")
  const missing: string[] = []
  for (const a of ACTIONS) {
    // Its words on one line, in order ("queue … mv", "arcade … keys").
    const [first, ...more] = a.cli
    const re = new RegExp(`(^|[ |\\[])${first!.replace(/[-.]/g, "\\$&")}\\b${more.map((w) => `.*\\b${w}\\b`).join("")}`)
    if (!lines.some((l) => re.test(l))) missing.push(`command: ${a.cli.join(" ")}`)
    for (const spec of a.args) for (const flag of Object.keys(spec.flags ?? {})) if (!usage.includes(flag)) missing.push(`flag: ${a.cli.join(" ")} ${flag}`)
    for (const spec of a.args) if (spec.positional && spec.type === "enum" && ["view", "panel", "library"].includes(a.id)) for (const v of spec.values!) if (!usage.includes(v)) missing.push(`value: ${a.cli.join(" ")} ${v}`)
  }
  for (const global of ["--json", "--agent", "--user-asked", "--reason"]) if (!usage.includes(global)) missing.push(`global: ${global}`)
  assert.deepEqual(missing, [])
})
