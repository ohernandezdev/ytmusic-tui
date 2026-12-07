/**
 * A rasterizer for the Lucide icons (src/ui/icons/lucide.ts) without ffmpeg: Homebrew's ffmpeg
 * has no librsvg since 2026 (homebrew-core #261303), so on a Mac every icon failed and the buttons
 * fell back to glyphs (odd/tasks/macos-terminals.md, hypothesis E). Covers what those icons use:
 * <path> (M L H V C S Q T A Z, relative too), <circle>, <ellipse>, <line>, <rect> (rx), <polygon>,
 * <polyline>; round caps and joins (the stroke is every pixel within half its width of the path),
 * fills by the nonzero rule, 4×4 samples a pixel. Coverage 0–255, the same framing as iconSvg.
 */

type Pt = [number, number]
interface Sub {
  pts: Pt[]
  closed: boolean
  /** The element's own stroke-width, when it sets one. */
  stroke?: number
}

const num = /-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g

function attr(tag: string, name: string): number {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)
  return m ? Number(m[1]) : 0
}

/** An arc (SVG endpoint form) as points after `from`. */
function arc(from: Pt, rx: number, ry: number, phi: number, large: boolean, sweep: boolean, to: Pt): Pt[] {
  if (!rx || !ry) return [to]
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  const cos = Math.cos((phi * Math.PI) / 180)
  const sin = Math.sin((phi * Math.PI) / 180)
  const dx = (from[0] - to[0]) / 2
  const dy = (from[1] - to[1]) / 2
  const x1 = cos * dx + sin * dy
  const y1 = -sin * dx + cos * dy
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
  if (lambda > 1) {
    rx *= Math.sqrt(lambda)
    ry *= Math.sqrt(lambda)
  }
  const sign = large === sweep ? -1 : 1
  const k = sign * Math.sqrt(Math.max(0, (rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1) / (rx * rx * y1 * y1 + ry * ry * x1 * x1)))
  const cx1 = (k * rx * y1) / ry
  const cy1 = (-k * ry * x1) / rx
  const cx = cos * cx1 - sin * cy1 + (from[0] + to[0]) / 2
  const cy = sin * cx1 + cos * cy1 + (from[1] + to[1]) / 2
  const angle = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy)
    return a
  }
  const t1 = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
  let dt = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
  if (!sweep && dt > 0) dt -= 2 * Math.PI
  if (sweep && dt < 0) dt += 2 * Math.PI
  const n = Math.max(4, Math.ceil((Math.abs(dt) * Math.max(rx, ry)) / 0.25))
  const out: Pt[] = []
  for (let i = 1; i <= n; i++) {
    const t = t1 + (dt * i) / n
    const ex = rx * Math.cos(t)
    const ey = ry * Math.sin(t)
    out.push([cos * ex - sin * ey + cx, sin * ex + cos * ey + cy])
  }
  out[out.length - 1] = to
  return out
}

function bezier(p0: Pt, p1: Pt, p2: Pt, p3: Pt | null): Pt[] {
  const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) + (p3 ? Math.hypot(p3[0] - p2[0], p3[1] - p2[1]) : 0)
  const n = Math.max(4, Math.ceil(len / 0.25))
  const out: Pt[] = []
  for (let i = 1; i <= n; i++) {
    const t = i / n
    const u = 1 - t
    if (p3) out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]])
    else out.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]])
  }
  return out
}

/** A path's `d` as subpaths of points (24-unit space). */
export function pathPoints(d: string): Sub[] {
  const subs: Sub[] = []
  let cur: Sub | null = null
  let p: Pt = [0, 0]
  let start: Pt = [0, 0]
  let lastCtrl: Pt | null = null
  let lastCmd = ""
  const tokens = d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) ?? []
  let i = 0
  let cmd = ""
  const isCmd = (s: string | undefined) => !!s && /^[a-zA-Z]$/.test(s)
  const n = () => Number(tokens[i++])
  // Arc flags may run together ("a1 1 0 0 1 …" is fine; "a1 1 0 01 …" splits as numbers anyway).
  const flag = () => {
    const tk = tokens[i]!
    if (tk.length > 1 && (tk[0] === "0" || tk[0] === "1") && !tk.includes(".")) {
      tokens[i] = tk.slice(1)
      return tk[0] === "1"
    }
    i++
    return Number(tk) !== 0
  }
  const move = (to: Pt) => {
    cur = { pts: [to], closed: false }
    subs.push(cur)
    p = to
    start = to
  }
  const add = (pts: Pt[]) => {
    if (!cur) move(p)
    cur!.pts.push(...pts)
    p = pts[pts.length - 1] ?? p
  }
  while (i < tokens.length) {
    if (isCmd(tokens[i])) cmd = tokens[i++]!
    const rel = cmd === cmd.toLowerCase()
    const o: Pt = rel ? p : [0, 0]
    const C = cmd.toUpperCase()
    let ctrl: Pt | null = null
    if (C === "M") {
      move([o[0] + n(), o[1] + n()])
      cmd = rel ? "l" : "L"
    } else if (C === "L") add([[o[0] + n(), o[1] + n()]])
    else if (C === "H") add([[(rel ? p[0] : 0) + n(), p[1]]])
    else if (C === "V") add([[p[0], (rel ? p[1] : 0) + n()]])
    else if (C === "C") {
      const c1: Pt = [o[0] + n(), o[1] + n()]
      const c2: Pt = [o[0] + n(), o[1] + n()]
      const to: Pt = [o[0] + n(), o[1] + n()]
      add(bezier(p, c1, c2, to))
      ctrl = c2
    } else if (C === "S") {
      const c1: Pt = lastCtrl && /[CS]/i.test(lastCmd) ? [2 * p[0] - lastCtrl[0], 2 * p[1] - lastCtrl[1]] : p
      const c2: Pt = [o[0] + n(), o[1] + n()]
      const to: Pt = [o[0] + n(), o[1] + n()]
      add(bezier(p, c1, c2, to))
      ctrl = c2
    } else if (C === "Q") {
      const c1: Pt = [o[0] + n(), o[1] + n()]
      const to: Pt = [o[0] + n(), o[1] + n()]
      add(bezier(p, c1, to, null))
      ctrl = c1
    } else if (C === "T") {
      const c1: Pt = lastCtrl && /[QT]/i.test(lastCmd) ? [2 * p[0] - lastCtrl[0], 2 * p[1] - lastCtrl[1]] : p
      const to: Pt = [o[0] + n(), o[1] + n()]
      add(bezier(p, c1, to, null))
      ctrl = c1
    } else if (C === "A") {
      const rx = n()
      const ry = n()
      const phi = n()
      const large = flag()
      const sweep = flag()
      const to: Pt = [o[0] + n(), o[1] + n()]
      add(arc(p, rx, ry, phi, large, sweep, to))
    } else if (C === "Z") {
      if (cur) {
        ;(cur as Sub).closed = true
        ;(cur as Sub).pts.push(start)
      }
      p = start
      cur = null
    } else i++
    lastCtrl = ctrl
    lastCmd = C
  }
  return subs
}

function ellipse(cx: number, cy: number, rx: number, ry: number): Sub {
  const n = Math.max(24, Math.ceil((2 * Math.PI * Math.max(rx, ry)) / 0.25))
  const pts: Pt[] = []
  for (let i = 0; i <= n; i++) pts.push([cx + rx * Math.cos((2 * Math.PI * i) / n), cy + ry * Math.sin((2 * Math.PI * i) / n)])
  return { pts, closed: true }
}

/** Every shape of an icon's markup as subpaths. */
export function shapes(markup: string): Sub[] {
  const out: Sub[] = []
  for (const m of markup.matchAll(/<(path|circle|ellipse|line|rect|polygon|polyline)\b[^>]*>/g)) {
    const tag = m[0]
    const kind = m[1]!
    const from = out.length
    if (kind === "path") out.push(...pathPoints(/\sd="([^"]*)"/.exec(tag)?.[1] ?? ""))
    else if (kind === "circle") out.push(ellipse(attr(tag, "cx"), attr(tag, "cy"), attr(tag, "r"), attr(tag, "r")))
    else if (kind === "ellipse") out.push(ellipse(attr(tag, "cx"), attr(tag, "cy"), attr(tag, "rx"), attr(tag, "ry")))
    else if (kind === "line") out.push({ pts: [[attr(tag, "x1"), attr(tag, "y1")], [attr(tag, "x2"), attr(tag, "y2")]], closed: false })
    else if (kind === "rect") {
      const x = attr(tag, "x")
      const y = attr(tag, "y")
      const w = attr(tag, "width")
      const h = attr(tag, "height")
      const r = Math.min(attr(tag, "rx") || attr(tag, "ry"), w / 2, h / 2)
      const d = r ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z` : `M${x} ${y}H${x + w}V${y + h}H${x}Z`
      out.push(...pathPoints(d))
    } else {
      const nums = (/\spoints="([^"]*)"/.exec(tag)?.[1] ?? "").match(num)?.map(Number) ?? []
      const pts: Pt[] = []
      for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i]!, nums[i + 1]!])
      if (kind === "polygon" && pts.length) pts.push(pts[0]!)
      out.push({ pts, closed: kind === "polygon" })
    }
    const sw = /\sstroke-width="([^"]*)"/.exec(tag)
    if (sw) for (let k = from; k < out.length; k++) out[k]!.stroke = Number(sw[1])
  }
  return out
}

/**
 * The icon's coverage at w×h px: the 24-unit icon scaled to `fill` of the short side, centered,
 * stroked `stroke` units wide (round caps and joins), filled too when `filled`.
 */
export function rasterIcon(markup: string, w: number, h: number, stroke: number, fill: number, filled: boolean): Uint8Array {
  const side = Math.min(w, h) * fill
  const scale = side / 24
  const ox = (w - side) / 2
  const oy = (h - side) / 2
  const subs = shapes(markup).map((s) => ({ closed: s.closed, stroke: s.stroke, pts: s.pts.map(([x, y]) => [ox + x * scale, oy + y * scale] as Pt) }))
  const cov = new Float32Array(w * h)
  // The stroke: within half its width of a segment (round caps and joins), 1 px of ramp.
  for (const s of subs) {
    const half = ((s.stroke ?? stroke) * scale) / 2
    if (half <= 0) continue
    for (let k = 0; k + 1 < s.pts.length || (k === 0 && s.pts.length === 1); k++) {
      const a = s.pts[k]!
      const b = s.pts[Math.min(k + 1, s.pts.length - 1)]!
      const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - half - 1))
      const x1 = Math.min(w - 1, Math.ceil(Math.max(a[0], b[0]) + half + 1))
      const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - half - 1))
      const y1 = Math.min(h - 1, Math.ceil(Math.max(a[1], b[1]) + half + 1))
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const len2 = dx * dx + dy * dy
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5
          const py = y + 0.5
          const t = len2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / len2)) : 0
          const d = Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy))
          const c = Math.max(0, Math.min(1, half + 0.5 - d))
          const i = y * w + x
          if (c > cov[i]!) cov[i] = c
        }
      }
    }
  }
  if (filled) {
    // Nonzero winding at 4×4 samples a pixel; the stroke over it (the larger coverage wins).
    const area = new Float32Array(w * h)
    const edges: [number, number, number, number][] = []
    for (const s of subs) {
      const pts = s.pts
      for (let k = 0; k < pts.length; k++) {
        const a = pts[k]!
        const b = pts[(k + 1) % pts.length]!
        if (a[1] !== b[1]) edges.push([a[0], a[1], b[0], b[1]])
      }
    }
    for (let y = 0; y < h; y++) {
      for (let sy = 0; sy < 4; sy++) {
        const py = y + (sy + 0.5) / 4
        const xs: [number, number][] = []
        for (const [ax, ay, bx, by] of edges) {
          if ((ay <= py && by > py) || (by <= py && ay > py)) xs.push([ax + ((py - ay) * (bx - ax)) / (by - ay), by > ay ? 1 : -1])
        }
        xs.sort((p, q) => p[0] - q[0])
        let wind = 0
        for (let k = 0; k + 1 < xs.length; k++) {
          wind += xs[k]![1]
          if (!wind) continue
          // Samples between xs[k] and xs[k+1] are inside.
          for (let x = Math.max(0, Math.floor(xs[k]![0])); x < Math.min(w, Math.ceil(xs[k + 1]![0])); x++) {
            let inside = 0
            for (let sx = 0; sx < 4; sx++) {
              const px = x + (sx + 0.5) / 4
              if (px >= xs[k]![0] && px < xs[k + 1]![0]) inside++
            }
            area[y * w + x]! += inside / 16
          }
        }
      }
    }
    for (let i = 0; i < cov.length; i++) cov[i] = Math.max(cov[i]!, Math.min(1, area[i]!))
  }
  const out = new Uint8Array(w * h)
  for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.min(1, cov[i]!) * 255)
  return out
}
