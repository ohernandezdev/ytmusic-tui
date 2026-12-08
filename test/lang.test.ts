/**
 * The language is automatic (DESIGN.md §12): the one saved in Settings, then YTM_LANG, then the
 * system's locale (LC_ALL, LC_MESSAGES, LANG; Intl's when none is set), then English.
 */
import "./guard.ts"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { describe, test } from "node:test"
import { localeLang, pickLang } from "../src/i18n/index.ts"

const MAIN = resolve(import.meta.dirname, "..", "src", "main.ts")

describe("language: the order", () => {
  test("the system locale: Spanish only when it is Spanish", () => {
    for (const [env, want] of [
      [{ LANG: "es_ES.UTF-8" }, "es"],
      [{ LANG: "es_MX" }, "es"],
      [{ LANG: "es" }, "es"],
      [{ LANG: "es-419" }, "es"],
      [{ LANG: "de_DE.UTF-8" }, "en"],
      [{ LANG: "en_GB.UTF-8" }, "en"],
      [{ LANG: "C" }, "en"],
      [{ LANG: "C.UTF-8" }, "en"],
      [{ LANG: "POSIX" }, "en"],
      [{ LANG: "eu_ES.UTF-8" }, "en"],
      [{ LANG: "est_EE" }, "en"],
      // LC_ALL wins, then LC_MESSAGES, then LANG (an empty one doesn't count).
      [{ LC_ALL: "C", LANG: "es_ES.UTF-8" }, "en"],
      [{ LC_ALL: "es_ES.UTF-8", LANG: "en_US.UTF-8" }, "es"],
      [{ LC_MESSAGES: "es_ES.UTF-8", LANG: "en_US.UTF-8" }, "es"],
      [{ LC_ALL: "", LC_MESSAGES: "", LANG: "es_ES.UTF-8" }, "es"],
    ] as const) {
      assert.equal(localeLang(env, "en-US"), want, JSON.stringify(env))
    }
  })

  test("no LC_ALL, LC_MESSAGES or LANG (Windows, a macOS app): Intl's locale", () => {
    assert.equal(localeLang({}, "es-ES"), "es")
    assert.equal(localeLang({}, "es"), "es")
    assert.equal(localeLang({}, "en-US"), "en")
    assert.equal(localeLang({}, "fr-FR"), "en")
    assert.equal(localeLang({}, ""), "en")
  })

  test("saved in Settings, then YTM_LANG, then the locale", () => {
    assert.equal(pickLang("en", { YTM_LANG: "es", LANG: "es_ES.UTF-8" }, "es-ES"), "en")
    assert.equal(pickLang("es", { YTM_LANG: "en", LANG: "en_US.UTF-8" }, "en-US"), "es")
    assert.equal(pickLang(undefined, { YTM_LANG: "en", LANG: "es_ES.UTF-8" }, "es-ES"), "en")
    assert.equal(pickLang(undefined, { YTM_LANG: "es", LANG: "de_DE" }, "de-DE"), "es")
    // Something that isn't a language falls through, saved or in YTM_LANG.
    assert.equal(pickLang("fr", { YTM_LANG: "de", LANG: "es_ES.UTF-8" }, "en-US"), "es")
    assert.equal(pickLang(null, { LANG: "de_DE" }, "es-ES"), "en")
    assert.equal(pickLang(undefined, {}, "en-US"), "en")
  })
})

describe("language: a CLI command", () => {
  /** `ytm dev login-cli none` (no daemon, no browser) with its own config dir and this locale. */
  function run(env: Record<string, string>, saved?: string): string {
    const dir = mkdtempSync(join(tmpdir(), "ytm-lang-"))
    try {
      mkdirSync(join(dir, "ytm"), { recursive: true })
      if (saved) writeFileSync(join(dir, "ytm", "state.json"), JSON.stringify({ ui: { lang: saved } }))
      const base = { ...process.env }
      for (const k of ["LC_ALL", "LC_MESSAGES", "LANG", "YTM_LANG", "YTM_STATE"]) delete base[k]
      const r = spawnSync(process.execPath, [MAIN, "dev", "login-cli", "none"], { env: { ...base, XDG_CONFIG_HOME: dir, ...env }, encoding: "utf8", timeout: 60_000 })
      assert.equal(r.status, 0, r.stderr)
      return r.stdout
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
  const EN = "No browser here has a YouTube sign-in."
  const ES = "Ningún navegador de este equipo tiene una sesión de YouTube."

  test("follows the locale: es_ES Spanish, de_DE and C English", () => {
    assert.ok(run({ LANG: "es_ES.UTF-8" }).includes(ES))
    assert.ok(run({ LANG: "de_DE.UTF-8" }).includes(EN))
    assert.ok(run({ LC_ALL: "C", LANG: "es_ES.UTF-8" }).includes(EN))
  })

  test("YTM_LANG over the locale", () => {
    assert.ok(run({ LANG: "es_ES.UTF-8", YTM_LANG: "en" }).includes(EN))
    assert.ok(run({ LANG: "de_DE.UTF-8", YTM_LANG: "es" }).includes(ES))
  })

  test("the language saved in Settings over YTM_LANG and the locale", () => {
    assert.ok(run({ LANG: "es_ES.UTF-8", YTM_LANG: "es" }, "en").includes(EN))
    assert.ok(run({ LANG: "en_US.UTF-8", YTM_LANG: "en" }, "es").includes(ES))
  })
})
