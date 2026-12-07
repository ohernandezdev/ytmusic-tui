/**
 * A track's artists as names. YouTube Music gives them as runs, one per artist; ytm keeps their
 * text joined with ", ", so a band whose name has a comma or an ampersand ("Earth, Wind & Fire")
 * reads as three artists once joined (QA r2 Now Playing H1: the DJ queued Fire! and Earth). The
 * names YouTube gave whole are remembered here, and splitting the text never breaks one of them.
 */

const SEPARATOR = /,|&| and | feat\.? | ft\.? | x /i

/** Names that read as several artists in joined text: a few well-known ones, and every one seen. */
const WHOLE = new Map<string, string>()
for (const name of [
  "Earth, Wind & Fire",
  "Simon & Garfunkel",
  "Hall & Oates",
  "Daryl Hall & John Oates",
  "Mumford & Sons",
  "Belle and Sebastian",
  "Tyler, the Creator",
  "Kool & the Gang",
  "Crosby, Stills, Nash & Young",
  "Crosby, Stills & Nash",
  "Emerson, Lake & Palmer",
  "Peter, Paul and Mary",
  "Florence + the Machine",
  "Marina and the Diamonds",
  "Echo & the Bunnymen",
  "Sly & the Family Stone",
  "Bob Marley & The Wailers",
  "Huey Lewis & The News",
  "Tom Petty and the Heartbreakers",
  "Ike & Tina Turner",
  "Brooks & Dunn",
  "Big & Rich",
  "Iron & Wine",
  "Chase & Status",
  "Above & Beyond",
  "Years & Years",
  "Of Monsters and Men",
  "Angus & Julia Stone",
  "Me First and the Gimme Gimmes",
]) remember(name)

function key(name: string): string {
  return name.toLowerCase().replace(/\s+/g, " ").trim()
}

function remember(name: string): void {
  const n = name.trim()
  if (n && SEPARATOR.test(n)) WHOLE.set(key(n), n)
}

/** Artist names YouTube gave whole (a track's runs): kept whole from now on. */
export function rememberArtists(names: Iterable<string>): void {
  for (const name of names) remember(name)
}

/** Each artist of a track's `artists` text ("A, B & C"), never splitting a name known whole. */
export function artistsOf(text: string): string[] {
  let rest = text
  const kept: string[] = []
  // Longest first: "Crosby, Stills, Nash & Young" before "Crosby, Stills & Nash".
  const names = [...WHOLE.values()].sort((a, b) => b.length - a.length)
  const lower = () => rest.toLowerCase()
  for (const name of names) {
    const k = key(name)
    for (let at = lower().indexOf(k); at >= 0; at = lower().indexOf(k, at + 1)) {
      // Whole only: at the text's ends or next to a separator.
      const before = rest.slice(0, at)
      const after = rest.slice(at + k.length)
      if (!(before.trim() === "" || SEPARATOR.test(before.slice(-6) + " ")) || !(after.trim() === "" || /^\s*(,|&| and | feat\.? | ft\.? | x )/i.test(after))) continue
      kept.push(rest.slice(at, at + k.length))
      rest = `${before}\u0000${kept.length - 1}\u0000${after}`
      break
    }
  }
  return rest
    .split(SEPARATOR)
    .map((a) => a.trim().replace(/\u0000(\d+)\u0000/g, (_, i: string) => kept[Number(i)]!))
    .filter((a) => a && a.length < 80)
}

/**
 * The artist under column `offset` of a track's artists text as drawn (QA r2 core M6: a click on
 * the second artist opened the first). Past the end, the last one.
 */
export function artistAt(text: string, offset: number): string {
  const names = artistsOf(text)
  if (!names.length) return text
  // Each name owns the columns from its start to the next name's (its separator included).
  let from = 0
  const starts = names.map((name) => {
    const at = text.indexOf(name, from)
    from = at >= 0 ? at + name.length : from
    return at >= 0 ? [...text.slice(0, at)].length : Infinity
  })
  let found = names[0]!
  starts.forEach((start, i) => {
    if (offset >= start) found = names[i]!
  })
  return found
}
