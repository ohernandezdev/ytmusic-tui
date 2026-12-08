// scripts/windows/login-vm.sh, in the VM: a made-up youtube.com sign-in cookie (and a google.com
// and an unrelated one) in a Firefox profile's cookies.sqlite, while Firefox is closed.
const { DatabaseSync } = require("node:sqlite")
const db = new DatabaseSync(process.argv[2])
const now = Date.now()
// Firefox 142+ (schema 16) keeps expiry in milliseconds, as yt-dlp reads it.
const version = Number(db.prepare("PRAGMA user_version").get().user_version)
const expiry = version >= 16 ? now + 30 * 86400_000 : Math.floor(now / 1000) + 30 * 86400
console.log("schema", version)
const add = db.prepare("INSERT INTO moz_cookies (name, value, host, path, expiry, lastAccessed, creationTime, isSecure, isHttpOnly) VALUES (?, ?, ?, '/', ?, ?, ?, 1, ?)")
add.run("SAPISID", "fake-sapisid-not-an-account", ".youtube.com", expiry, now * 1000, now * 1000, 0)
add.run("NID", "fake-nid", ".google.com", expiry, now * 1000, now * 1000 + 1, 1)
add.run("other", "elsewhere", ".example.com", expiry, now * 1000, now * 1000 + 2, 0)
db.close()
console.log("seeded", process.argv[2])
