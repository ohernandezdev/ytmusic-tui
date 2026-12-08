# Sign in with your browser: screen spec

The flow of Orca's "Import Cookies…" (one picker, one confirmation, a quiet result) for ytm's
sign-in, in two places: a TUI modal (Settings › Account, the signed-out badge, Ctrl+L) and a
plain-terminal list (`ytm login`). Images: docs/qa-round/login-picker/ on the qa-assets branch.

Rules the copy follows: every sentence is literally true. ytm reads the browser's cookie store
through yt-dlp, so the copy says "reads … from", never "doesn't touch your browser". English and
Spanish through src/i18n (ids below); `{x}` are filled at run time.

## 1. What the picker lists

A **candidate** is one browser profile on this computer:

| Field | Where it comes from (no decryption) |
|---|---|
| browser | Chrome, Chromium, Edge, Brave, Vivaldi, Opera (Chromium family), Firefox, Safari (macOS) |
| profile | Chromium: the directory (`Default`, `Profile 2`) and its name from `Local State` › `profile.info_cache[dir].name` ("Personal"). Firefox: `profiles.ini` `Name=` ("default-release"). Safari: none |
| signed in | Chromium `Network/Cookies` (or `Cookies`), Firefox `cookies.sqlite`: a row with host `.youtube.com` and name `SAPISID` or `__Secure-3PAPISID`. Host and name are plain text; the DB is opened read-only (node:sqlite), from a temp copy when the browser locks it. Safari: not checked (its file needs Full Disk Access): "signed in" unknown, listed as pickable |
| last used | the newest of Chromium's `info_cache[dir].active_time` and the cookie DB's mtime; the one newest candidate overall gets the "Last used" tag |
| readable | false for Chrome and Edge on Windows (app-bound encryption, yt-dlp#10927); true elsewhere |

**Detection** opens each cookie database read-only where it is (`mode=ro`, `immutable=1` when
locked): no copy, and only host, name and expiry are queried (a COUNT), never a value. A database
the browser holds (Firefox while it runs, an exclusive lock) is read without its -wal: no sign-in
found there means "can't tell", so the profile stays pickable, tagged "can't check now", with a
note; the read after the yes copies the database with its -wal and -shm into the private dir and
decides from that.

**The read** (after the yes): yt-dlp reads and decrypts every cookie of the profile it's given,
so it never gets a real profile: ytm builds a new database in a private temp dir (0700, the file
0600, removed at the end, at exit and on Ctrl-C/SIGTERM) holding only the youtube.com and
google.com rows, read from the profile opened read-only (the -wal counts); other sites' cookies
and partitioned (CHIPS) rows aren't in it. One exception, after the yes only: a database the
browser holds (Firefox while it runs) is first copied whole, with its -wal and -shm, into `raw/`
in that private dir (0700, files 0600) to be read, and `raw/` is deleted as soon as the filtered
database is built (before yt-dlp starts; a SIGKILL leaves it to the next start's sweep). Chromium's copy gets a `Local State`
with only `os_crypt` (the Windows key; no profile names or e-mail). Every yt-dlp ytm runs gets
`--ignore-config` from a private working dir (no yt-dlp.conf of a cloned repo's, the user's or
the system's applies), mpv's ytdl hook too. Those are the only cookies yt-dlp reads and decrypts:
the copy's "It reads only the youtube.com and google.com cookies" is literal. Safari's file can't
be cut down: its confirmation says "It reads Safari's cookie file … and keeps only …".

Order: signed-in and readable first, the last-used one on top, then by browser (the order above),
then profile name. Then signed-out rows, then unreadable rows. Only signed-in, readable rows (and
Safari) can be picked; the rest show why, so nobody wonders where their profile went.

Two fixed entries close the list, always: **New sign-in window…** (`ytm login --window`: a fresh
browser profile just for ytm) and **From file… (cookies.txt)**. On Windows the window entry uses
Firefox (`-profile`); with no Firefox installed it is not shown.

## 2. TUI modal

### 2.1 Frame and sizes

- A §6.12 frame (`accent` rounded border on `panel`), the screen behind it dimmed (`backdrop`, as
  Settings), title in the frame: ` Sign in with your browser ` (`accent`, bold).
- **64 columns** wide (the whole width under 66 columns), as tall as its content, at most **24
  rows** (Settings' footprint) and the screen, centered, the screen dimmed around it at every size.
  No empty band: on a short screen the list shows fewer rows (and scrolls), and the text of a
  confirm step stops a row above its buttons.
- Inside: 2 columns of padding each side; content width **60** (Mobile 56×28: 52).
- Rows are 1 cell tall; the selected row gets `activeFill`, an `accent` `▌` in column 1 and bold
  `accent` text (§6.12 menus).

### 2.2 States

**Detecting** (only if detection takes over 150 ms; it reads a few small files):

```
╭─ Sign in with your browser ──────────────────────────────────╮
│                                                              │
│  ⠋ Looking for YouTube sign-ins in your browsers…            │
│                                                              │
╰──────────────────────────────────────────────────────────────╯
```

**List** (row by row, 3 candidates, one signed out):

| Row | Content | Colors |
|---|---|---|
| 0 | frame + title | `accent` |
| 1 | blank | |
| 2–4 | search field (§6.15 search input, `⌕ Search profiles`), only with **6 or more** profile rows; then a blank row | frame `accentDim`, `accent` when focused |
| next | profile rows, **8 visible** (7 with the search field, so the panel stays within 24 rows), the §6.14 scrollbar 1 cell in from the right border when more | |
| next | rule `─` across the content width | `rule` |
| next | `+  New sign-in window…` | icon `accent`, text `text` |
| next | `≡  From file… (cookies.txt)` | icon `accent`, text `text` |
| next | rule | `rule` |
| next | `i  Only youtube.com and google.com cookies are read.` | `text3` |
| next | warning lines, when they apply (below) | `!` in `accent`, text `text` (red is for errors only; in Ámbar the `warn` token is a pink that reads as red, C13) |
| next | blank | |
| next | keycaps: `↑↓ Move · Enter Choose · R Rescan · Esc Close`; with the search field `Enter Choose · / Search · R Rescan · Esc Close` (5 keys don't fit 60 columns in Spanish); narrower (Mobile), keys go until the row fits: R Rescan, then ↑↓ Move, then / Search (Enter and Esc stay) | keycap §6.4, text `text2` |
| last | frame | |

A profile row, left to right: column 1 the selection bar; column 2 a `●` in the browser's color;
2 blank; the browser's name (`text`), padded to the longest name in the list; 2 blank; the profile
name (`text2`, ellipsized); right-aligned, the tag:

| Tag | When | Color |
|---|---|---|
| `Last used` | the newest pickable candidate | `accentDim` |
| `not signed in` | no YouTube sign-in in that profile | `text3`; the row in `disabled`, skipped by ↑↓ |
| `locked` | unreadable (Chrome/Edge on Windows) | `text2`; the row in `disabled`, skipped by ↑↓ |

Browser dot colors: Chrome `#4285F4`, Chromium `#5A8DEE`, Edge `#1FA9E8`, Brave `#FB542B`,
Vivaldi `#EF3939`, Opera `#FF1B2D`, Firefox `#FF7139`, Safari `#1C9BF0`; `disabled` on an
unpickable row.

Warning lines, for the rows shown (each wraps to the content width, at most 2 rows):

- any `locked` row: `{browsers} on Windows locks its cookies; use Firefox, the ytm window, or From file…`
  (two browsers: `Chrome and Edge on Windows lock their cookies; …`).
- one `not signed in` row: it's named, `Chrome · Guest isn't signed in: open music.youtube.com there, sign in, then press R.`;
  several: one line, `Some profiles aren't signed in: open music.youtube.com in them, sign in, then press R.`

**Search**: the list keeps its height while a search narrows it (no jump as you type). `/` focuses the field; typing filters profile rows by browser + profile name
(case- and accent-insensitive); the fixed entries stay. Nothing matches: one row `No matches`
(`text3`) where the profiles were. Esc clears the search first, then closes.

**Empty** (no candidate at all): in place of the profile rows, `No browser here has a YouTube sign-in.`
(`text`) and `Sign in from a new window, or use a cookies.txt file.` (`text2`); the fixed entries
follow, the first one selected.

**Confirm** (after Enter on a profile): the same frame, the list replaced by

```
  ytm can reuse the YouTube Music sign-in you already have in
  Chrome · profile "Personal".

  • It reads only the youtube.com and google.com cookies from
    that browser, using the key the browser keeps for its
    cookies.
  • It saves them in ~/.config/ytm/cookies.txt (only you can
    read it) and sends them only to YouTube.
  • It never opens your saved passwords or history, and never
    keeps other sites' cookies. Sign out deletes them.

  ! macOS will ask to allow "Chrome Safe Storage": that is this
    step. Choose Allow.

  ▐ Use this sign-in ▌   Back
```

- When the picked profile is held (tagged "can't check now", §1), a second bullet says what really
  happens: "Firefox is open, so ytm copies its cookie file for a moment to read it and deletes the
  copy right after; only youtube.com and google.com cookies are kept." (`login.heldCopy`, TUI and
  CLI alike). Not shown otherwise.
- The source (`Chrome · profile "Personal"`) in `accent` bold; the lead in `text`; bullets `text2`
  with a hanging indent of 2; the OS line in `text` with a bold `accent` `!`, only when it applies (§4).
- Two §6.3 pills: **Use this sign-in** (focused: `accent` fill, `onAccent` bold) and **Back**.
  ←/→ or Tab move between them, Enter presses, Esc is Back.
- The path is `cookiesPath()`, the file the import writes, computed at run time on every system
  (`~` for the home directory): `~/.config/ytm/cookies.txt` on Linux and macOS (docs/PLATFORMS.md
  P4), `%APPDATA%\ytm\cookies.txt` in full on Windows, `$XDG_CONFIG_HOME/ytm/…` when set. Never a
  per-OS string (test/login.test.ts checks the copy names the file written).

**Reading**: the pills row becomes `⠋ Reading cookies from Chrome · Personal…` (`text2`, braille
spinner at 10 fps). The OS line stays visible, since that is when the OS prompt shows.

**Done**: the modal closes; a toast `✓ Signed in as {name} (Premium) · from Chrome · Personal`; the
account loads. Opened from Settings, Settings › Account shows the quiet result (§2.3).

**Not signed in after reading** (the cookies came, no sign-in in them): title row
`! No YouTube sign-in in Chrome · Work` (`accent`, bold), then `Open music.youtube.com there, sign in,
and try again.` (`text2`), then one pill **Back**.

**Error**: `✕ Couldn't read Chrome's cookies` (`error`, bold), the reason as today's
`explainLoginError` gives it (`text2`, wrapped, at most 5 rows), pills **Try again** and **Back**.

**New sign-in window** (confirm, then waiting):

```
  ytm opens Chrome in a new window with an empty profile of its
  own. Sign in to YouTube Music there, then close the window.

  • ytm keeps only that window's youtube.com and google.com
    cookies, in ~/.config/ytm/cookies.txt.
  • Your usual Chrome profiles are not read.

  ▐ Open window ▌   Back
```

Waiting: the pills row becomes `⠋ Waiting: sign in in the new window, then close it.`, with a pill
**Cancel** a blank row under it (closes the window, keeps nothing).

**From file…**: today's prompt panel (§ QA r3 H1), title `From file (cookies.txt)`, placeholder
`Path to cookies.txt`, Enter imports, Esc goes back to the list.

### 2.3 Where it opens, and the quiet result

- Settings › Account, signed out: `Not signed in` (info) · `› Sign in with your browser…`.
- Settings › Account, signed in: `Signed in as {name} · Premium` (info) · `From Chrome · Personal`
  (info; `From a cookies.txt file`, `From a ytm window`) · `› Re-import` (reads the same source
  again, through the confirm step) · `› Sign in with another browser…` (the picker) · `› Sign out`.
- The sidebar's `! Not signed in` badge and Ctrl+L open the picker. The signed-out fault's help
  becomes `Press Ctrl+L to sign in with your browser`.

## 3. `ytm login` in a plain terminal

```
$ ytm login
Looking for YouTube sign-ins in your browsers…

  1  Chrome    Personal          last used
  2  Chrome    Work
  3  Firefox   default-release
     Chrome    Guest             not signed in
  4  New sign-in window (a fresh browser profile just for ytm)
  5  From a cookies.txt file

Which one? [1] 1

ytm can reuse the YouTube Music sign-in you already have in Chrome · profile "Personal".
• It reads only the youtube.com and google.com cookies from that browser, using the key the browser keeps for its cookies.
• It saves them in /home/you/.config/ytm/cookies.txt (only you can read it) and sends them only to YouTube.
• It never opens your saved passwords or history, and never keeps other sites' cookies. `ytm logout` deletes them.

Use this sign-in? [Y/n] y
Reading cookies from Chrome · Personal…
Signed in as You (Premium) · from Chrome · Personal.
```

- Numbers, Enter takes the default (the last-used one). Unpickable rows have no number, in dim
  (SGR 2), with their tag; the warning lines follow the list, in their CLI wording (`login.lockedOneCli`,
  `login.signedOutHelpCli`: the CLI has no "From file…" entry and no R key). Bold (SGR 1) for the lead's
  source. No color with `NO_COLOR` or a non-TTY stdout.
- **One candidate**: no list, straight to the explanation and `Use this sign-in? [Y/n]`.
- **No**: `Not now. Other ways: ytm login --window (a fresh browser window just for ytm) or ytm login --paste.`
  then `Open a sign-in window instead? [y/N]`.
- **None found**: `No browser here has a YouTube sign-in.` then `Open a sign-in window to sign in? [Y/n]`.
- `--browser chrome:Personal` (profile directory or name) skips the list, never the question.
- `--yes` skips the question (scripts, agents). `--json` prints one JSON object and asks nothing:
  - `ytm login --json` (no `--yes`): `{"candidates":[{"browser":"chrome","profile":"Default","name":"Personal","label":"Chrome · Personal","signedIn":true,"readable":true,"lastUsed":true}],"next":"ytm login --json --browser chrome:Default --yes"}`, exit 2.
  - `ytm login --json --browser chrome:Default --yes`: `{"signedIn":true,"name":"You","tier":"premium","source":"Chrome · Personal"}`.
- stdin not a TTY and no `--yes`: the list, then `Pick one with ytm login --browser <browser>:<profile> --yes`, exit 2.
- `--window`: the confirm text of §2.2 "New sign-in window", `[Y/n]`, then `Waiting: sign in in the new window, then close it.`
- `--paste`: `Paste the cookies.txt (Netscape format) exported from a signed-in browser, then press Ctrl+D (Windows: Ctrl+Z, Enter):`; only youtube.com/google.com lines are kept.
- `--cookies <file>` stays (From file).
- `ytm doctor`: `account    signed in as You (Premium) · from Chrome · Personal`.

## 4. The OS prompt line

Shown in the confirm step (TUI and CLI) only when it is true for the chosen source:

| When | EN | ES |
|---|---|---|
| macOS, a Chromium browser | `macOS will ask to allow "{browser} Safe Storage": that is this step. Choose Allow.` | `macOS te pedirá permiso para "{browser} Safe Storage": es por este paso. Elige Permitir.` |
| Linux, a Chromium browser, the Secret Service's default collection reports `Locked` (D-Bus) | `Your keyring will ask for its password so ytm can read {browser}'s cookie key: that is this step.` | `El llavero del sistema te pedirá su contraseña para que ytm lea la clave de cookies de {browser}: es por este paso.` |
| macOS, Safari | `Safari's cookies need Full Disk Access for this terminal (System Settings › Privacy & Security › Full Disk Access).` | `Las cookies de Safari necesitan Acceso total al disco para este terminal (Ajustes del Sistema › Privacidad y seguridad › Acceso total al disco).` |
| Windows, Brave/Vivaldi/Opera/Chromium | `Close {browser} first: Windows locks its cookie file while it runs.` | `Cierra {browser} antes: Windows bloquea su archivo de cookies mientras se ejecuta.` |

## 5. Copy (i18n ids)

Generated from src/i18n/en.ts and es.ts (the source of truth; this table is their copy).

| id | EN | ES |
|---|---|---|
| fault.signedOut.help | Press Ctrl+L to sign in with your browser | Pulsa Ctrl+L para iniciar sesión con tu navegador |
| settings.login | Sign in with your browser… | Iniciar sesión con tu navegador… |
| settings.logout | Sign out | Cerrar sesión |
| login.title | Sign in with your browser | Iniciar sesión con tu navegador |
| login.detecting | Looking for YouTube sign-ins in your browsers… | Buscando sesiones de YouTube en tus navegadores… |
| login.search | Search profiles | Buscar perfiles |
| login.noMatches | No matches | Sin resultados |
| login.lastUsed | Last used | Más reciente |
| login.lastUsedCli | last used | más reciente |
| login.notSignedIn | not signed in | sin sesión |
| login.locked | locked | bloqueado |
| login.window | New sign-in window… | Ventana nueva para iniciar sesión… |
| login.file | From file… (cookies.txt) | Desde archivo… (cookies.txt) |
| login.note | Only youtube.com and google.com cookies are read. | Solo se leen las cookies de youtube.com y google.com. |
| login.lockedOne | {browser} on Windows locks its cookies; use Firefox, the ytm window, or From file… | {browser} en Windows bloquea sus cookies; usa Firefox, la ventana de ytm o Desde archivo… |
| login.lockedTwo | {a} and {b} on Windows lock their cookies; use Firefox, the ytm window, or From file… | {a} y {b} en Windows bloquean sus cookies; usa Firefox, la ventana de ytm o Desde archivo… |
| login.lockedOneCli | {browser} on Windows locks its cookies; use Firefox, a sign-in window, or a cookies.txt file. | {browser} en Windows bloquea sus cookies; usa Firefox, una ventana para iniciar sesión o un archivo cookies.txt. |
| login.lockedTwoCli | {a} and {b} on Windows lock their cookies; use Firefox, a sign-in window, or a cookies.txt file. | {a} y {b} en Windows bloquean sus cookies; usa Firefox, una ventana para iniciar sesión o un archivo cookies.txt. |
| login.signedOutOne | {source} isn't signed in: open music.youtube.com there, sign in, then press R. | {source} no tiene sesión: abre music.youtube.com allí, inicia sesión y pulsa R. |
| login.signedOutOneCli | {source} isn't signed in: open music.youtube.com there, sign in, then run ytm login again. | {source} no tiene sesión: abre music.youtube.com allí, inicia sesión y vuelve a ejecutar ytm login. |
| login.signedOutHelp | Some profiles aren't signed in: open music.youtube.com in them, sign in, then press R. | Algunos perfiles no tienen sesión: abre music.youtube.com en ellos, inicia sesión y pulsa R. |
| login.signedOutHelpCli | Some profiles aren't signed in: open music.youtube.com in them, sign in, then run ytm login again. | Algunos perfiles no tienen sesión: abre music.youtube.com en ellos, inicia sesión y vuelve a ejecutar ytm login. |
| login.noSignInFile | No YouTube sign-in in those cookies: export them from music.youtube.com while signed in. | Esas cookies no tienen sesión de YouTube: expórtalas de music.youtube.com con la sesión iniciada. |
| login.noWindowBrowser | No browser to open a sign-in window with: use ytm login --cookies <cookies.txt> or ytm login --paste. | No hay navegador para abrir una ventana de inicio de sesión: usa ytm login --cookies <cookies.txt> o ytm login --paste. |
| login.askWindowGo | Open the window? [Y/n] | ¿Abrir la ventana? [S/n] |
| login.windowNoSignIn | The window closed without a YouTube sign-in: nothing was kept. | La ventana se cerró sin sesión de YouTube: no se guardó nada. |
| login.fromWindow | a {browser} window of ytm's | una ventana de {browser} de ytm |
| login.notReadable | {source} can't be read: {why} | No se puede leer {source}: {why} |
| login.needsYes | Reading a browser's cookies needs the user's OK: add --yes once they said yes. | Leer las cookies de un navegador necesita el permiso del usuario: añade --yes cuando haya dicho que sí. |
| login.noSignInCli | No YouTube sign-in in {source}: open music.youtube.com there, sign in, and run ytm login again. | No hay sesión de YouTube en {source}: abre music.youtube.com allí, inicia sesión y vuelve a ejecutar ytm login. |
| login.unknownBrowser | Unknown browser {browser}: chrome, chromium, edge, brave, vivaldi, opera, firefox or safari. | Navegador desconocido {browser}: chrome, chromium, edge, brave, vivaldi, opera, firefox o safari. |
| login.fileError | Couldn't read that file | No se pudo leer ese archivo |
| login.windowFailed | No sign-in from the {browser} window | Sin sesión desde la ventana de {browser} |
| login.doneToast | ✓ Signed in as {name} ({tier}) · from {source} | ✓ Sesión iniciada como {name} ({tier}) · desde {source} |
| login.failed | Sign-in failed | No se pudo iniciar sesión |
| login.readsSafari | It reads Safari's cookie file (Safari can't hand over only some) and keeps only the youtube.com and google.com cookies. | Lee el archivo de cookies de Safari (Safari no deja leer solo una parte) y se queda solo con las de youtube.com y google.com. |
| login.neverSafari | It never opens your saved passwords or history. `ytm logout` deletes them. | Nunca abre tus contraseñas guardadas ni el historial. `ytm logout` las borra. |
| login.neverSafariTui | It never opens your saved passwords or history. Sign out deletes them. | Nunca abre tus contraseñas guardadas ni el historial. Cerrar sesión las borra. |
| login.notFound | No {spec} profile found here: run ytm login (or ytm login --json) to see the profiles ytm can read. | No se encontró el perfil {spec}: ejecuta ytm login (o ytm login --json) para ver los perfiles que ytm puede leer. |
| login.readsKey | It reads only the youtube.com and google.com cookies from that browser, using the key the browser keeps for its cookies. | Solo lee las cookies de youtube.com y google.com de ese navegador, con la clave que el navegador guarda para sus cookies. |
| login.busy | can't check now | no comprobable ahora |
| login.busyNote | {browser} is open, so ytm can't check it for a sign-in now; you can still pick it. | {browser} está abierto y ytm no puede comprobar su sesión ahora; puedes elegirlo igualmente. |
| login.heldCopy | {browser} is open, so ytm copies its cookie file for a moment to read it and deletes the copy right after; only youtube.com and google.com cookies are kept. | {browser} está abierto, así que ytm copia un momento su archivo de cookies para leerlo y borra la copia en seguida; solo guarda las de youtube.com y google.com. |
| login.empty | No browser here has a YouTube sign-in. | Ningún navegador de este equipo tiene una sesión de YouTube. |
| login.emptyHelp | Sign in from a new window, or use a cookies.txt file. | Inicia sesión en una ventana nueva o usa un archivo cookies.txt. |
| login.key.move | Move | Mover |
| login.key.search | Search | Buscar |
| login.key.choose | Choose | Elegir |
| login.key.rescan | Rescan | Actualizar |
| login.key.close | Close | Cerrar |
| login.source | {browser} · profile "{profile}" | {browser} · perfil "{profile}" |
| login.lead | ytm can reuse the YouTube Music sign-in you already have in {source}. | ytm puede reutilizar la sesión de YouTube Music que ya tienes en {source}. |
| login.reads | It reads only the youtube.com and google.com cookies from that browser. | Solo lee las cookies de youtube.com y google.com de ese navegador. |
| login.saves | It saves them in {path} (only you can read it) and sends them only to YouTube. | Las guarda en {path} (solo tú puedes leerlo) y solo las envía a YouTube. |
| login.never | It never opens your saved passwords or history, and never keeps other sites' cookies. `ytm logout` deletes them. | Nunca abre tus contraseñas guardadas ni el historial, y nunca guarda las cookies de otros sitios. `ytm logout` las borra. |
| login.neverTui | It never opens your saved passwords or history, and never keeps other sites' cookies. Sign out deletes them. | Nunca abre tus contraseñas guardadas ni el historial, y nunca guarda las cookies de otros sitios. Cerrar sesión las borra. |
| login.ask | Use this sign-in? [Y/n] | ¿Usar esta sesión? [S/n] |
| login.use | Use this sign-in | Usar esta sesión |
| login.back | Back | Atrás |
| login.retry | Try again | Reintentar |
| login.cancel | Cancel | Cancelar |
| login.reading | Reading cookies from {source}… | Leyendo las cookies de {source}… |
| login.done | Signed in as {name} ({tier}) · from {source}. | Sesión iniciada como {name} ({tier}) · desde {source}. |
| login.noSignIn | No YouTube sign-in in {source} | No hay sesión de YouTube en {source} |
| login.noSignInHelp | Open music.youtube.com there, sign in, and try again. | Abre music.youtube.com allí, inicia sesión y vuelve a intentarlo. |
| login.error | Couldn't read {browser}'s cookies | No se pudieron leer las cookies de {browser} |
| login.windowLead | ytm opens {browser} in a new window with an empty profile of its own. Sign in to YouTube Music there, then close the window. | ytm abre {browser} en una ventana nueva, con un perfil vacío solo para ytm. Inicia sesión en YouTube Music allí y cierra la ventana. |
| login.windowKeeps | ytm keeps only that window's youtube.com and google.com cookies, in {path}. | ytm guarda solo las cookies de youtube.com y google.com de esa ventana, en {path}. |
| login.windowNotRead | Your usual {browser} profiles are not read. | Tus perfiles habituales de {browser} no se leen. |
| login.openWindow | Open window | Abrir ventana |
| login.waiting | Waiting: sign in in the new window, then close it. | Esperando: inicia sesión en la ventana nueva y ciérrala. |
| login.fileTitle | From file (cookies.txt) | Desde archivo (cookies.txt) |
| login.filePath | Path to cookies.txt | Ruta al cookies.txt |
| login.which | Which one? [{n}] | ¿Cuál? [{n}] |
| login.cliWindow | New sign-in window (a fresh browser profile just for ytm) | Ventana nueva para iniciar sesión (un perfil de navegador vacío solo para ytm) |
| login.cliFile | From a cookies.txt file | Desde un archivo cookies.txt |
| login.notNow | Not now. Other ways: ytm login --window (a fresh browser window just for ytm) or ytm login --paste. | Ahora no. Otras formas: ytm login --window (una ventana de navegador nueva solo para ytm) o ytm login --paste. |
| login.askWindow | Open a sign-in window instead? [y/N] | ¿Abrir una ventana para iniciar sesión? [s/N] |
| login.askWindowNone | Open a sign-in window to sign in? [Y/n] | ¿Abrir una ventana para iniciar sesión? [S/n] |
| login.pickHint | Pick one with ytm login --browser <browser>:<profile> --yes | Elige uno con ytm login --browser <navegador>:<perfil> --yes |
| login.paste | Paste the cookies.txt (Netscape format) exported from a signed-in browser, then press Ctrl+D (Windows: Ctrl+Z, Enter): | Pega el cookies.txt (formato Netscape) exportado de un navegador con sesión y pulsa Ctrl+D (Windows: Ctrl+Z, Enter): |
| login.os.mac | macOS will ask to allow "{browser} Safe Storage": that is this step. Choose Allow. | macOS te pedirá permiso para "{browser} Safe Storage": es por este paso. Elige Permitir. |
| login.os.keyring | Your keyring will ask for its password so ytm can read {browser}'s cookie key: that is this step. | El llavero del sistema te pedirá su contraseña para que ytm lea la clave de cookies de {browser}: es por este paso. |
| login.os.safari | Safari's cookies need Full Disk Access for this terminal (System Settings › Privacy & Security › Full Disk Access). | Las cookies de Safari necesitan Acceso total al disco para este terminal (Ajustes del Sistema › Privacidad y seguridad › Acceso total al disco). |
| login.os.close | Close {browser} first: Windows locks its cookie file while it runs. | Cierra {browser} antes: Windows bloquea su archivo de cookies mientras se ejecuta. |
| settings.from | From {source} | Desde {source} |
| settings.fromFile | From a cookies.txt file | Desde un archivo cookies.txt |
| settings.fromWindow | From a ytm window | Desde una ventana de ytm |
| settings.reimport | Re-import | Volver a importar |
| settings.another | Sign in with another browser… | Iniciar sesión con otro navegador… |

The CLI answers `y`, `s`, `yes`, `sí`, `si` (any case) as yes; Enter takes the capital letter.

## 6. Agents

`ytm login --json --browser <browser>:<profile> --yes` is the only non-interactive path. The skill
(skills/ytm-dj, references/install.md §4) tells agents to run it only when the user asked to sign
in, after showing them the candidates from `ytm login --json` (which reads no cookie: only which profiles hold a YouTube sign-in, by cookie name) and what will
be read. The MCP `ytm_login` tool stays the user's (agents are refused), as before.

## 7. Evidence (2026-12-08)

Images: this folder on the qa-assets branch (`<state>.png` at 1×, `<state>-4x.png`, `sheet-tui.png`,
`sheet-cli.png`; `flow-*` the real Linux flow; `windows-*` the Windows VM).

- **Sheet** (`node scripts/login-sheet.ts`): 31 TUI states (Ghostty and Ptyxis, EN/ES, 160×48,
  81×22, 56×28) and 9 CLI transcripts, from the real components over the demo player.
- **Linux, real flow** (`node scripts/login-flow.ts`, EN and ES): a made-up home with a Chrome user
  data dir, two profiles seeded through the DevTools protocol (chrome-headless-shell): `Personal`
  with a fake SAPISID on .youtube.com, `Guest` without. ytm in Ghostty: Ctrl+L → the list
  (Personal pickable and "Last used", Guest "not signed in", named in the note) → Enter → the
  confirmation (the real path, `~/.config/ytm/cookies.txt`) → Enter → yt-dlp reads the profile →
  YouTube says the fake cookie signs nobody in → "No YouTube sign-in in Chrome · Personal", nothing
  kept. Then New sign-in window… → Open window: Google Chrome opens on a new, empty profile
  (YouTube's consent page) → Chrome quits → "No sign-in from the Chrome window", the profile deleted.
- **Windows 11, real flow** (`bash scripts/windows/login-vm.sh <ytm.tgz> <dir>`, the win11-lab VM,
  standard user, fresh `node` snapshot): Firefox from Mozilla's signed installer, a Firefox profile
  seeded with a fake SAPISID and NID (schema 17: expiry in ms), Edge run once on the desktop.
  `ytm login --json` lists Firefox signed in and pickable, Edge's default profile `readable: false`; the
  read through yt-dlp (ytm's own code) keeps SAPISID and NID and drops example.com;
  `ytm login --json --browser firefox:… --yes` → `signedIn: false` (the cookie is made up), nothing
  kept. In Windows Terminal through the VM's screen: Ctrl+L → Firefox "Last used", Edge "locked"
  with "Edge on Windows locks its cookies; use Firefox, the ytm window, or From file…" →
  the confirmation with `C:\Users\ytm\AppData\Roaming\ytm\cookies.txt` → "No YouTube sign-in in
  Firefox · default-release" → New sign-in window… → Firefox opens on an empty profile (its
  welcome dialog, YouTube's consent page) → Firefox is closed → "No sign-in from the Firefox window".
- **Tests**: test/login-browser.test.ts (a real Chromium profile seeded over CDP: detection, the
  read through yt-dlp keeping only youtube.com/google.com, mode 0600; the window flow with ytm's
  own decryption, the profile deleted; a Firefox sign-in still in the WAL reaching yt-dlp),
  test/login.test.ts (copy EN/ES word for word, the path named = the file written, order, search,
  warnings, the OS line per system, the picker's sizes at 6 screen sizes, colors, keys, Firefox
  detection with seconds and millisecond expiries, the CLI's no/--json/no-terminal paths).
- **Found in review and fixed**: "It reads only the youtube.com and google.com cookies" wasn't
  literal: yt-dlp read and decrypted every cookie of the profile (and wrote them to a temp
  cookies.txt) before ytm kept two sites. yt-dlp now gets a copy cut down to those two sites (§1).
- **Red-team (2026-12-08), fixed, each with a test that fails on the code before**
  (test/login-redteam.test.ts): H1 a yt-dlp.conf in the current directory or the user's config
  dir could proxy the signed-in cookies (`--ignore-config`, a private cwd, mpv's hook too); H2
  detection copied whole cookie databases to $TMPDIR (now read-only, names only; the read's temp
  dirs are private and go on Ctrl-C); H3 `--browser` for a profile detection didn't find handed
  yt-dlp the real profile (now an error; `exportCookies` refuses anything but ytm's cut-down copy);
  H4 sign-out left `cookies.tools.txt` and window profiles (now deleted, swept at the next start,
  the daemon told); H5 Ctrl-C deleted a window's profile while its browser still ran (now it
  waits, then kills after 10 s). Also: "never opens your saved passwords" and the browser's
  cookie key named (EN/ES), the cookie file's ACL on Windows keeps only the user (icacls), what
  ytm tells the user to paste is shell-quoted, an agent may open the picker but nothing more,
  partitioned cookies left out.
- **Red-team, second pass, fixed** (test/login-redteam2.test.ts, test/login-agent.test.ts; every
  new test fails on the code before): N1 Firefox open hid a recent sign-in (exclusive lock:
  "can't check now", the read copies -wal/-shm after the yes); N2 a yt-dlp running at sign-out
  wrote the session back (each run gets its own private copy, gone with it; mpv's switched live;
  in-flight runs stopped; children under umask 077); H2's residue and N5 (leftovers carry an
  owner token the OS releases on death, swept at the next start, another ytm's live window left
  alone); N3 printed commands name a profile by a safe id, paths quoted per shell (PowerShell's
  typographic quotes, cmd); N4 the ACL on temp and run dirs too, doctor and login say when it
  can't be set, `npm run test:windows` checks it for real (16/16); N6 Firefox rows with any
  origin attribute and hosts with control characters left out; errors name the profile, not its
  path; an agent's ui.do login opens the list, nothing more.
- **Found by the real tests and fixed**: yt-dlp copies Firefox's cookies.sqlite without its WAL, so
  a sign-in Firefox hasn't checkpointed (Firefox open, a crash) never reached it: ytm hands yt-dlp a
  private copy with the WAL folded in (A/B: yt-dlp alone says "no such table: moz_cookies" on such
  a profile). Firefox 142+ keeps cookie expiry in milliseconds: detection reads both units. On
  Windows, Firefox's last processes hold the window's profile for a moment after it closes:
  deleting it threw EPERM out of the picker and took the player down; the profile's removal now
  never throws (retried, a leftover deleted by the next window) and nothing the picker runs can
  crash the player (a "Sign-in failed" state instead).

