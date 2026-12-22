// A small sculpting renderer for the monsters of her battle (and the heroes of her vision, in
// lib/heroes.ts). Each monster is built from rounded parts (balls, tubes and flat plates) that
// know their surface in 3D, so every pixel has a surface direction and is lit the way a pixel
// artist shades by hand: a key light from the upper left through a ramp of colours (its shadows
// cooler, its lights warmer), light from the sky on what faces up, a rim of light on the far edge,
// glossy highlights on wet or polished parts, contact shadows where one part sits in front of
// another, lines where they overlap, and an outline that softens on the lit side. A monster's
// frames are sculpted once, as a battle starts.

export interface Vec3 {
  x: number
  y: number
  z: number
}

/** How a material takes the light. */
export interface Material {
  /** Its colours, from the deepest shadow to the brightest light (#rrggbb). */
  ramp: readonly string[]
  /** Its outline. */
  line: string
  /** A rim of this colour on the edge away from the key light. */
  rim?: string
  /** A glossy highlight of this colour (wet or polished things), and how tight it is (higher: smaller). */
  shine?: string
  gloss?: number
  /** Smooths the steps of its ramp with a fine checker, as on big soft surfaces. */
  dither?: boolean
  /** Lit from within (glowing eyes, fire): its brightest colours whatever the light. */
  glow?: boolean
  /** Lets light through (jelly): how much the side away from the light glows with it. */
  translucent?: number
}

/** A part of a monster, in its frame's pixels (y down, z toward us). */
export type Part =
  /**
   * A ball, squashed or stretched to its three radii, turned `turn` radians in the picture; with
   * `cut`, only the part above that row (a dome, such as a mushroom's cap).
   */
  | { kind: 'ball'; at: Vec3; r: Vec3; turn?: number; cut?: number; mat: string; group?: string }
  /** A rounded tube from `a` to `b`, `ra` thick at `a` and `rb` at `b`. */
  | { kind: 'tube'; a: Vec3; b: Vec3; ra: number; rb: number; mat: string; group?: string }
  /** A plate (a wing's skin), facing `normal`, bowed `bend` (its edges turning away from its middle). */
  | {
      kind: 'plate'
      points: readonly Point[]
      z: number
      normal?: Vec3
      bend?: number
      mat: string
      group?: string
    }
  /**
   * A mark painted on the surface of the parts made of `on` (spots on a cap), keeping their light;
   * `front` if it's on the front (a belly), and so not seen from behind.
   */
  | { kind: 'spot'; on: string; at: Point; rx: number; ry: number; mat: string; front?: boolean }
  /** A patch seen through what's made of `on` (a slime's core): `shift` steps darker or lighter. */
  | { kind: 'tint'; on: string; at: Point; rx: number; ry: number; shift: number; front?: boolean }
  /**
   * Pixels laid on top as they are (eyes, teeth): rows of letters, each a colour; with `on`, only
   * where the group of that name is the nearest thing (a face, hidden behind an arm in front).
   */
  | {
      kind: 'pixels'
      x: number
      y: number
      rows: readonly string[]
      colours: Record<string, string>
      on?: string
    }

export interface Point {
  x: number
  y: number
}

/** A sculpted frame: each pixel's colour, row by row, or null where it's see-through. */
export interface Sprite {
  width: number
  height: number
  pixels: (string | null)[]
}

const normalise = (v: Vec3): Vec3 => {
  const length = Math.hypot(v.x, v.y, v.z) || 1
  return { x: v.x / length, y: v.y / length, z: v.z / length }
}
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z

/** The key light: from the upper left, in front. */
export const KEY = normalise({ x: -0.55, y: -0.7, z: 0.55 })
/** Halfway between the key light and us, for highlights. */
const HALF = normalise({ x: KEY.x, y: KEY.y, z: KEY.z + 1 })
/** Where the rim light comes from: the right, a little up (across from the key light). */
const RIM = { x: 0.93, y: -0.37 }
/** A 2 × 2 ordered dither. */
const BAYER = [
  [0, 0.5],
  [0.75, 0.25],
]

/** Where a solid part's front surface is at a pixel's centre: its depth and direction, or null. */
function surface(part: Part, px: number, py: number): { z: number; n: Vec3 } | null {
  if (part.kind === 'ball') {
    if (part.cut !== undefined && py > part.cut) return null
    const dx = px - part.at.x
    const dy = py - part.at.y
    const c = Math.cos(part.turn ?? 0)
    const s = Math.sin(part.turn ?? 0)
    const u = dx * c + dy * s
    const v = -dx * s + dy * c
    const d = (u / part.r.x) ** 2 + (v / part.r.y) ** 2
    if (d > 1) return null
    const w = Math.sqrt(1 - d)
    const nu = u / part.r.x ** 2
    const nv = v / part.r.y ** 2
    const n = normalise({ x: nu * c - nv * s, y: nu * s + nv * c, z: w / part.r.z })
    return { z: part.at.z + part.r.z * w, n }
  }
  if (part.kind === 'tube') {
    const ex = part.b.x - part.a.x
    const ey = part.b.y - part.a.y
    const t = Math.min(
      1,
      Math.max(0, ((px - part.a.x) * ex + (py - part.a.y) * ey) / (ex * ex + ey * ey || 1)),
    )
    const cx = part.a.x + ex * t
    const cy = part.a.y + ey * t
    const cz = part.a.z + (part.b.z - part.a.z) * t
    const r = part.ra + (part.rb - part.ra) * t
    const d = Math.hypot(px - cx, py - cy)
    if (d > r) return null
    const h = Math.sqrt(r * r - d * d)
    return { z: cz + h, n: normalise({ x: px - cx, y: py - cy, z: h }) }
  }
  if (part.kind === 'plate') {
    let inside = false
    const pts = part.points
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i]!
      const b = pts[j]!
      if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x)
        inside = !inside
    }
    if (!inside) return null
    const n = part.normal ?? { x: 0, y: 0, z: 1 }
    if (!part.bend) return { z: part.z, n: normalise(n) }
    const cx = pts.reduce((sum, p) => sum + p.x, 0) / pts.length
    const cy = pts.reduce((sum, p) => sum + p.y, 0) / pts.length
    return {
      z: part.z,
      n: normalise({ x: n.x + (px - cx) * part.bend, y: n.y + (py - cy) * part.bend, z: n.z }),
    }
  }
  return null
}

/** The box a solid part covers. */
function bounds(part: Part): { x0: number; y0: number; x1: number; y1: number } {
  if (part.kind === 'ball') {
    const r = Math.max(part.r.x, part.r.y)
    return { x0: part.at.x - r, y0: part.at.y - r, x1: part.at.x + r, y1: part.at.y + r }
  }
  if (part.kind === 'tube') {
    const r = Math.max(part.ra, part.rb)
    return {
      x0: Math.min(part.a.x, part.b.x) - r,
      y0: Math.min(part.a.y, part.b.y) - r,
      x1: Math.max(part.a.x, part.b.x) + r,
      y1: Math.max(part.a.y, part.b.y) + r,
    }
  }
  if (part.kind === 'plate') {
    const xs = part.points.map((p) => p.x)
    const ys = part.points.map((p) => p.y)
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
  }
  return { x0: 0, y0: 0, x1: -1, y1: -1 }
}

/** Sculpts a frame `width` × `height` from its parts, lit and outlined. */
export function sculpt(
  width: number,
  height: number,
  parts: readonly Part[],
  materials: Record<string, Material>,
): Sprite {
  const count = width * height
  const depth = new Float32Array(count).fill(-Infinity)
  // Which part each pixel is of, by group: parts of one group (one soft body) meet with no line
  // or shadow between them.
  const owner = new Int16Array(count).fill(-1)
  const groups = new Map<string, number>()
  const groupOf = (part: Part, index: number) => {
    const name = 'group' in part ? part.group : undefined
    if (name === undefined) return index
    if (!groups.has(name)) groups.set(name, 10_000 + groups.size)
    return groups.get(name)!
  }
  const normals: (Vec3 | null)[] = new Array<Vec3 | null>(count).fill(null)
  const mats: (string | null)[] = new Array<string | null>(count).fill(null)
  const shifts = new Int8Array(count)

  // The solid parts, nearest in front.
  parts.forEach((part, index) => {
    if (part.kind !== 'ball' && part.kind !== 'tube' && part.kind !== 'plate') return
    const box = bounds(part)
    for (
      let y = Math.max(0, Math.floor(box.y0));
      y <= Math.min(height - 1, Math.ceil(box.y1));
      y++
    ) {
      for (
        let x = Math.max(0, Math.floor(box.x0));
        x <= Math.min(width - 1, Math.ceil(box.x1));
        x++
      ) {
        const hit = surface(part, x + 0.5, y + 0.5)
        const k = y * width + x
        if (hit && hit.z > depth[k]!) {
          depth[k] = hit.z
          normals[k] = hit.n
          owner[k] = groupOf(part, index)
          mats[k] = part.mat
        }
      }
    }
  })
  // Marks on surfaces, and what's seen through them.
  for (const part of parts) {
    if (part.kind !== 'spot' && part.kind !== 'tint') continue
    for (
      let y = Math.max(0, Math.floor(part.at.y - part.ry));
      y <= Math.min(height - 1, Math.ceil(part.at.y + part.ry));
      y++
    ) {
      for (
        let x = Math.max(0, Math.floor(part.at.x - part.rx));
        x <= Math.min(width - 1, Math.ceil(part.at.x + part.rx));
        x++
      ) {
        const k = y * width + x
        if (mats[k] !== part.on) continue
        if (((x + 0.5 - part.at.x) / part.rx) ** 2 + ((y + 0.5 - part.at.y) / part.ry) ** 2 > 1)
          continue
        if (part.kind === 'spot') mats[k] = part.mat
        else shifts[k] = shifts[k]! + part.shift
      }
    }
  }

  const pixels: (string | null)[] = new Array<string | null>(count).fill(null)
  const solid = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && mats[y * width + x] !== null
  // Light.
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = y * width + x
      const mat = mats[k]
      if (!mat) continue
      const m = materials[mat]!
      const n = normals[k]!
      const steps = m.ramp.length - 1
      if (m.glow) {
        pixels[k] = m.ramp[Math.max(0, steps - (n.z < 0.55 ? 1 : 0))]!
        continue
      }
      // Ambient light from the sky, more on what faces up; the key light on what faces it; a little
      // light bounced up from the ground on what faces down.
      const lit = Math.max(0, dot(n, KEY))
      const sky = 0.2 + 0.1 * -n.y
      let level = sky + (1 - sky) * lit + 0.12 * Math.max(0, n.y) * (1 - lit)
      // Light coming through from behind, on the side away from it.
      if (m.translucent)
        level += m.translucent * Math.max(0, -dot(n, KEY) - 0.15) * (n.z > 0.2 ? 1 : 0.5)
      // Shadow cast by a part in front, toward the light (up and to the left), and darkness tucked
      // right in where another part sits close in front.
      let shadow = 0
      for (let oy = -4; oy <= 1 && shadow < 1; oy++) {
        for (let ox = -3; ox <= 1 && shadow < 1; ox++) {
          const xx = x + ox
          const yy = y + oy
          if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
          const j = yy * width + xx
          if (owner[j] === owner[k] || owner[j]! < 0) continue
          const nearer = depth[j]! - depth[k]!
          const towardLight = ox <= 0 && oy <= 0
          if ((towardLight && nearer > 2.5) || (Math.abs(ox) + Math.abs(oy) <= 1 && nearer > 1.5))
            shadow = 1
        }
      }
      level -= 0.32 * shadow
      const dither = m.dither ? (BAYER[y % 2]![x % 2]! - 0.375) * 0.55 : 0
      const index = Math.round(Math.min(1, Math.max(0, level)) * steps + dither) + shifts[k]!
      let colour = m.ramp[Math.min(steps, Math.max(0, index))]!
      // A rim of light along the far edge of the shape, where it turns away from us.
      // (Not on thin parts, a limb or a tail, where it would be most of their width.)
      const thick =
        owner[k] === (x >= 4 ? owner[k - 4] : -2) &&
        owner[k] === (y >= 2 ? owner[k - 2 * width] : -2)
      if (m.rim && thick && index <= steps - 2 && n.x * RIM.x + n.y * RIM.y > 0.25 && n.z < 0.8) {
        if (!solid(x + 1, y) || (n.y < -0.35 && !solid(x, y - 1))) colour = m.rim
      }
      // Highlights on wet and polished things.
      if (m.shine) {
        const spec = Math.max(0, dot(n, HALF)) ** (m.gloss ?? 24)
        if (spec > 0.55) colour = m.shine
        else if (spec > 0.28) colour = m.ramp[steps]!
      }
      pixels[k] = colour
    }
  }
  // Lines where one part overlaps another, on the one behind.
  const lined = new Set<number>()
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const k = y * width + x
      if (mats[k] === null) continue
      for (const [ox, oy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const xx = x + ox
        const yy = y + oy
        if (xx < 0 || yy < 0 || xx >= width || yy >= height) continue
        const j = yy * width + xx
        if (mats[j] !== null && owner[j] !== owner[k] && depth[j]! > depth[k]! + 2.5) {
          lined.add(k)
          break
        }
      }
    }
  }
  for (const k of lined) pixels[k] = materials[mats[k]!]!.line
  // The outline: dark round the shape, softer on its lit side (up and to the left).
  const outline: [number, string][] = []
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (solid(x, y)) continue
      const right = solid(x + 1, y) ? mats[y * width + x + 1] : null
      const below = solid(x, y + 1) ? mats[(y + 1) * width + x] : null
      const left = solid(x - 1, y) ? mats[y * width + x - 1] : null
      const above = solid(x, y - 1) ? mats[(y - 1) * width + x] : null
      const lit = right ?? below
      const near = lit ?? left ?? above
      if (!near) continue
      const m = materials[near]!
      // On the lit side, the outline is the material's own deep shade rather than its line.
      outline.push([y * width + x, lit && !left && !above ? (m.ramp[1] ?? m.line) : m.line])
    }
  }
  for (const [k, colour] of outline) pixels[k] = colour
  // Pixels laid on top.
  for (const part of parts) {
    if (part.kind !== 'pixels') continue
    part.rows.forEach((row, dy) =>
      [...row].forEach((letter, dx) => {
        const colour = part.colours[letter]
        const x = Math.round(part.x) + dx
        const y = Math.round(part.y) + dy
        if (!colour || x < 0 || y < 0 || x >= width || y >= height) return
        if (part.on !== undefined && owner[y * width + x] !== groups.get(part.on)) return
        pixels[y * width + x] = colour
      }),
    )
  }
  return { width, height, pixels }
}

/** Parts facing the other way: mirrored across a frame `width` wide (the light stays where it is). */
export function mirrorParts(parts: readonly Part[], width: number): Part[] {
  const flip = (x: number) => width - x
  return parts.map((part): Part => {
    switch (part.kind) {
      case 'ball':
        return { ...part, at: { ...part.at, x: flip(part.at.x) }, turn: -(part.turn ?? 0) }
      case 'tube':
        return { ...part, a: { ...part.a, x: flip(part.a.x) }, b: { ...part.b, x: flip(part.b.x) } }
      case 'plate':
        return {
          ...part,
          points: part.points.map((p) => ({ x: flip(p.x), y: p.y })),
          ...(part.normal ? { normal: { ...part.normal, x: -part.normal.x } } : {}),
        }
      case 'spot':
      case 'tint':
        return { ...part, at: { x: flip(part.at.x), y: part.at.y } }
      case 'pixels': {
        const w = Math.max(...part.rows.map((r) => r.length))
        return {
          ...part,
          x: width - part.x - w,
          rows: part.rows.map((r) => [...r.padEnd(w, '.')].reverse().join('')),
        }
      }
    }
  })
}

/** A sprite as a white silhouette, for the flash as a monster is hit. */
export function flashOf(sprite: Sprite, colour = '#ffffff'): Sprite {
  return { ...sprite, pixels: sprite.pixels.map((p) => (p === null ? null : colour)) }
}
