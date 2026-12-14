import type { BattleFrame, Effect, Projectile } from '@shared/battle'
import type { Sprite } from './sculpt'

// Everything in her battle that isn't a monster, drawn as pixel art in pixels the size of hers (and
// the monsters'), on the same grid: the monsters' blows (a glob of slime, a shockwave tearing along
// the ground, a ball of fire), her shield and her bolts, and the bursts of dust, goo, spores, fire
// and magic as things land and are hit (shared/battle.ts says what's where). Flame and magic are
// built up in layers, darkest and biggest first, each a step hotter and smaller, and give off soft
// light (added on, so it brightens whatever's behind).

/** A point on the screen (DIP). */
interface At {
  x: number
  y: number
}

/** Draws pixel art on a canvas filling the battle's window, in pixels on one grid. */
export class Painter {
  /** Device pixels to a pixel of the art. */
  readonly cell: number
  private shiftX = 0
  private shiftY = 0

  constructor(
    readonly g: CanvasRenderingContext2D,
    /** Device pixels to a DIP. */
    private readonly ratio: number,
    /** DIP to a pixel of the art. */
    readonly px: number,
    /** The window's top-left on the screen (DIP). */
    private readonly origin: At,
  ) {
    this.cell = px * ratio
  }

  /** Shifts everything drawn from now on (the screen shaking), in DIP. */
  shake(x: number, y: number): void {
    this.shiftX = x * this.ratio
    this.shiftY = y * this.ratio
  }

  /** A point on the screen in device pixels on the canvas. */
  private device(at: At): At {
    return {
      x: (at.x - this.origin.x) * this.ratio + this.shiftX,
      y: (at.y - this.origin.y) * this.ratio + this.shiftY,
    }
  }

  /** The cell of the grid a point on the screen is in. */
  cellOf(at: At): At {
    const d = this.device(at)
    return { x: Math.floor(d.x / this.cell), y: Math.floor(d.y / this.cell) }
  }

  /** Fills `w` × `h` cells from cell (`cx`, `cy`). */
  cells(cx: number, cy: number, w: number, h: number, colour: string): void {
    const x0 = Math.round(cx * this.cell)
    const y0 = Math.round(cy * this.cell)
    this.g.fillStyle = colour
    this.g.fillRect(
      x0,
      y0,
      Math.round((cx + w) * this.cell) - x0,
      Math.round((cy + h) * this.cell) - y0,
    )
  }

  /** A pixel (or a block of `n` × `n`) at a point on the screen. */
  dot(at: At, colour: string, n = 1): void {
    const c = this.cellOf({ x: at.x - ((n - 1) * this.px) / 2, y: at.y - ((n - 1) * this.px) / 2 })
    this.cells(c.x, c.y, n, n, colour)
  }

  /** A point `dx`, `dy` pixels of the art from another. */
  near(at: At, dx: number, dy: number): At {
    return { x: at.x + dx * this.px, y: at.y + dy * this.px }
  }

  /** A round blot, `r` pixels from its middle to its edge (squashed to `ry` tall). */
  disc(at: At, r: number, colour: string, ry = r): void {
    if (r <= 0.35) return
    if (r < 0.9) return this.dot(at, colour)
    const c = this.cellOf(at)
    const rows = Math.ceil(ry)
    for (let dy = -rows; dy < rows; dy++) {
      const v = (dy + 0.5) / ry
      if (Math.abs(v) > 1) continue
      const half = Math.round(r * Math.sqrt(1 - v * v))
      if (half > 0) this.cells(c.x - half, c.y + dy, half * 2, 1, colour)
    }
  }

  /** A ring `thickness` pixels thick, `rx` by `ry` across. */
  ring(at: At, rx: number, ry: number, thickness: number, colour: string): void {
    const c = this.cellOf(at)
    const rows = Math.ceil(ry)
    for (let dy = -rows; dy < rows; dy++) {
      const v = (dy + 0.5) / ry
      if (Math.abs(v) > 1) continue
      const outer = Math.round(rx * Math.sqrt(1 - v * v))
      const iv = (dy + 0.5) / Math.max(0.5, ry - thickness)
      const inner = Math.abs(iv) >= 1 ? 0 : Math.round((rx - thickness) * Math.sqrt(1 - iv * iv))
      if (outer - inner <= 0) continue
      this.cells(c.x - outer, c.y + dy, outer - inner, 1, colour)
      this.cells(c.x + inner, c.y + dy, outer - inner, 1, colour)
    }
  }

  /** A line of pixels from one point to another. */
  line(a: At, b: At, colour: string, n = 1): void {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / this.px))
    for (let i = 0; i <= steps; i++) {
      this.dot(
        { x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps },
        colour,
        n,
      )
    }
  }

  /** Soft light, added on: brightest in the middle, fading out over `r` pixels (`ry` tall). */
  glow(at: At, r: number, colour: string, strength = 1, ry = r): void {
    if (strength <= 0.01 || r <= 0) return
    const g = this.g
    const d = this.device(at)
    const radius = r * this.cell
    g.save()
    g.globalCompositeOperation = 'lighter'
    g.translate(d.x, d.y)
    g.scale(1, ry / r)
    const light = g.createRadialGradient(0, 0, 0, 0, 0, radius)
    const alpha = Math.min(1, 0.5 * strength)
    light.addColorStop(0, rgba(colour, alpha))
    light.addColorStop(0.35, rgba(colour, alpha * 0.45))
    light.addColorStop(1, rgba(colour, 0))
    g.fillStyle = light
    g.fillRect(-radius, -radius, radius * 2, radius * 2)
    g.restore()
  }

  /** Draws the rest see-through by `alpha` (0 to 1). */
  faded(alpha: number, draw: () => void): void {
    if (alpha <= 0.01) return
    const before = this.g.globalAlpha
    this.g.globalAlpha = before * Math.min(1, alpha)
    try {
      draw()
    } finally {
      this.g.globalAlpha = before
    }
  }

  /**
   * A sprite (made ready by spriteImage), the middle of its bottom row at a point on the screen,
   * turned `spin` radians about its middle.
   */
  sprite(image: CanvasImageSource & { width: number; height: number }, feet: At, spin = 0): void {
    const g = this.g
    const c = this.cellOf(feet)
    const left = c.x - Math.floor(image.width / 2)
    const top = c.y - image.height + 1
    const w = image.width * this.cell
    const h = image.height * this.cell
    g.imageSmoothingEnabled = false
    if (!spin) {
      g.drawImage(image, Math.round(left * this.cell), Math.round(top * this.cell), w, h)
      return
    }
    g.save()
    g.translate(
      Math.round((left + image.width / 2) * this.cell),
      Math.round((top + image.height / 2) * this.cell),
    )
    g.rotate(spin)
    g.drawImage(image, -w / 2, -h / 2, w, h)
    g.restore()
  }
}

/** A colour (#rrggbb) see-through by `alpha`. */
function rgba(colour: string, alpha: number): string {
  const r = parseInt(colour.slice(1, 3), 16)
  const g = parseInt(colour.slice(3, 5), 16)
  const b = parseInt(colour.slice(5, 7), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

/** A sculpted sprite as a little canvas, ready to draw (scaled up, its pixels kept square). */
export function spriteImage(sprite: Sprite): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = sprite.width
  canvas.height = sprite.height
  const g = canvas.getContext('2d')!
  const image = g.createImageData(sprite.width, sprite.height)
  sprite.pixels.forEach((colour, k) => {
    if (!colour) return
    image.data[k * 4] = parseInt(colour.slice(1, 3), 16)
    image.data[k * 4 + 1] = parseInt(colour.slice(3, 5), 16)
    image.data[k * 4 + 2] = parseInt(colour.slice(5, 7), 16)
    image.data[k * 4 + 3] = 255
  })
  g.putImageData(image, 0, 0)
  return canvas
}

// ---------------------------------------------------------------------------------- the colours

/** Her magic: from its deep edge to its white-hot heart. */
const MAGIC = ['#0b3f45', '#13786f', '#2fb9a0', '#6ff0cc', '#c4fff0', '#ffffff'] as const
/** Fire: from its dark edge to its white-hot heart. */
const FIRE = ['#5a1010', '#a8261a', '#e0521c', '#ff8a24', '#ffc23d', '#ffec85', '#fffbe6'] as const
const SMOKE = ['#1e1a22', '#352e3a', '#524957', '#716877'] as const
const DUST = ['#3f362e', '#6e6050', '#9e8e74', '#cdbf9f', '#e8dec4'] as const
const ROCK = ['#2a221d', '#54463a', '#806b55', '#ad9573'] as const
const GEL = ['#0b2f33', '#16684f', '#43b15f', '#7fd26e', '#c3ef9a', '#ffffff'] as const
const SPORE = ['#9dbb52', '#d6ea7e', '#f8fcc8'] as const
const CAP = ['#4e1124', '#a72b2d', '#ee7a4b', '#f1ebe2'] as const
const STEM = ['#5d4a51', '#ad927f', '#eedcb4'] as const
const IMP = ['#281745', '#7f52a8', '#d0a6e2'] as const

// ----------------------------------------------------------------------------- scatter and fall

/** A number from 0 to 1, the same every time for the same numbers (an effect's scatter). */
function random(seed: number, i: number, j = 0): number {
  const x = Math.sin(seed * 9301 + i * 49297 + j * 233.71) * 43758.5453
  return x - Math.floor(x)
}

/**
 * A bit thrown from a point: where it is `s` seconds on, thrown at `speed` pixels a second (of the
 * art) at `angle` (0 along `way`, up negative), falling under `gravity`, slowed by `drag`.
 */
function thrown(
  p: Painter,
  from: At,
  way: number,
  angle: number,
  speed: number,
  s: number,
  gravity: number,
  drag = 0,
): At {
  const travel = drag ? (1 - Math.exp(-drag * s)) / drag : s
  return {
    x: from.x + way * Math.cos(angle) * speed * travel * p.px,
    y: from.y + (Math.sin(angle) * speed * travel + 0.5 * gravity * s * s) * p.px,
  }
}

/** The colour `t` of the way along a ramp (0 its first, 1 its last). */
const pick = <T>(list: readonly T[], t: number): T =>
  list[Math.min(list.length - 1, Math.max(0, Math.floor(t * list.length)))]!

/** A puff of dust or smoke: lit from the upper left, shadowed below. */
function puff(p: Painter, at: At, r: number, ramp: readonly string[]): void {
  if (r < 0.9) return p.dot(at, ramp[1]!)
  p.disc(p.near(at, 0.3, 0.4), r, ramp[0]!)
  p.disc(at, r * 0.9, ramp[1]!)
  p.disc(p.near(at, -r * 0.18, -r * 0.22), r * 0.68, ramp[2]!)
  p.disc(p.near(at, -r * 0.34, -r * 0.42), r * 0.34, ramp[3] ?? ramp[2]!)
}

/** A four-pointed sparkle, `r` pixels to its points. */
function sparkle(p: Painter, at: At, r: number, colour: string, heart = '#ffffff'): void {
  const n = Math.round(r)
  for (let i = 1; i <= n; i++) {
    p.dot(p.near(at, i, 0), colour)
    p.dot(p.near(at, -i, 0), colour)
    p.dot(p.near(at, 0, i), colour)
    p.dot(p.near(at, 0, -i), colour)
  }
  p.dot(at, heart)
}

/**
 * A ball of fire, `r` across, licking back along `dir` (a unit direction: behind it as it flies,
 * up as it's held): built in layers, dark red and biggest first, then orange, yellow and white.
 */
function flame(p: Painter, at: At, r: number, dir: At, s: number, seed: number): void {
  const layers = [
    [FIRE[0], 1.25],
    [FIRE[1], 1.05],
    [FIRE[3], 0.8],
    [FIRE[4], 0.58],
    [FIRE[5], 0.36],
  ] as const
  const tongue = 7
  for (const [colour, scale] of layers) {
    for (let i = tongue; i >= 0; i--) {
      const flicker = random(seed + Math.floor(s * 30), i) - 0.5
      const along = i * r * 0.42
      const spot = p.near(
        at,
        dir.x * along - dir.y * flicker * r * 0.5,
        dir.y * along + dir.x * flicker * r * 0.5,
      )
      const size = r * scale * (1 - i / (tongue + 1.5)) ** 0.9
      p.disc(spot, size, colour)
    }
  }
  p.disc(p.near(at, -0.4, -0.4), r * 0.2, FIRE[6])
}

/** A jagged spike of rock thrust up out of the ground `h` pixels, lit on its upper left. */
function spike(p: Painter, foot: At, h: number, lean: number): void {
  const rows = Math.round(h)
  for (let i = 0; i < rows; i++) {
    const half = Math.max(0, Math.round((1 - i / rows) * 2.6))
    const centre = p.near(foot, lean * (i / rows) * 2, -i - 1)
    const c = p.cellOf(centre)
    p.cells(c.x - half - 1, c.y, half * 2 + 2, 1, ROCK[0])
    if (half > 0) {
      p.cells(c.x - half, c.y, half * 2, 1, ROCK[2])
      p.cells(c.x - half, c.y, 1, 1, ROCK[3])
      p.cells(c.x + half - 1, c.y, 1, 1, ROCK[1])
    }
  }
  p.dot(p.near(foot, lean * 2, -rows - 1), ROCK[0])
}

// --------------------------------------------------------------------------------- the effects

/** A burst of something (shared/battle.ts Effect), as far through as it's got. */
export function paintEffect(p: Painter, e: Effect): void {
  const t = e.age / e.ms
  const s = e.age / 1000
  const at = { x: e.x, y: e.y }
  switch (e.kind) {
    case 'dust':
      return dust(p, at, t, s, e.seed, 7, 1.1)
    case 'spit':
      p.faded(1 - t, () => {
        for (let i = 0; i < 9; i++) {
          const angle = -0.6 + random(e.seed, i) * 1.1
          const spot = thrown(p, at, e.way, angle, 60 + random(e.seed, i, 1) * 70, s, 180)
          p.dot(spot, pick(GEL.slice(2, 5), random(e.seed, i, 2)), i % 3 === 0 ? 2 : 1)
        }
      })
      return
    case 'slam':
      return slam(p, at, t, s, e.seed)
    case 'flare':
      p.glow(at, 18, FIRE[4], 1.6 * (1 - t))
      p.faded(1 - t, () => p.ring(at, 4 + t * 14, 4 + t * 14, 1, FIRE[5]))
      for (let i = 0; i < 8; i++) {
        const spot = thrown(
          p,
          at,
          e.way,
          random(e.seed, i) * Math.PI * 2,
          40 + random(e.seed, i, 1) * 60,
          s,
          -20,
          2,
        )
        p.dot(spot, pick(FIRE.slice(3), 1 - t))
      }
      return
    case 'splash':
      return splash(p, at, t, s, e.seed, e.way)
    case 'spores':
      return eruption(p, at, t, s, e.seed, e.way)
    case 'explosion':
      return explosion(p, at, t, s, e.seed, e.way)
    case 'sparkle':
      p.glow(at, 12, MAGIC[3], 1.4 * (1 - t))
      sparkle(p, at, 5 * (1 - t) + 1, MAGIC[4])
      for (let i = 0; i < 5; i++) {
        const spot = thrown(p, at, 1, (i / 5) * Math.PI * 2 + 0.6, 60, s, 0, 7)
        sparkle(p, spot, 1, MAGIC[3], MAGIC[4])
      }
      return
    case 'burst':
      return burst(p, at, t, s, e.seed)
    case 'goo':
      return bits(
        p,
        at,
        s,
        t,
        e.seed,
        e.way,
        16,
        (i) => pick(GEL.slice(1, 5), random(e.seed, i, 5)),
        2,
      )
    case 'crumbs':
      spores(p, at, t, s, e.seed, e.way, 14)
      return bits(
        p,
        at,
        s,
        t,
        e.seed,
        e.way,
        14,
        (i) => (i % 3 === 0 ? pick(STEM, random(e.seed, i, 5)) : pick(CAP, random(e.seed, i, 5))),
        2,
      )
    case 'embers':
      for (let i = 0; i < 5; i++) {
        const spot = thrown(
          p,
          at,
          e.way,
          -1.2 - random(e.seed, i) * 0.8,
          30 + random(e.seed, i, 1) * 25,
          s,
          -30,
          2,
        )
        p.faded(1 - t, () => puff(p, spot, 2.5 + t * 5, SMOKE))
      }
      return bits(
        p,
        at,
        s,
        t,
        e.seed,
        e.way,
        16,
        (i) => (i % 4 === 0 ? pick(IMP, random(e.seed, i, 5)) : pick(FIRE.slice(3), 1 - t)),
        1,
        -30,
      )
  }
}

/** Dust kicked up: puffs rolling out low along the ground and rising, fading. */
function dust(
  p: Painter,
  at: At,
  t: number,
  s: number,
  seed: number,
  count: number,
  size: number,
): void {
  p.faded(1 - t * t, () => {
    for (let i = 0; i < count; i++) {
      const side = i % 2 ? 1 : -1
      const angle = -0.1 - random(seed, i) * 0.7
      const spot = thrown(p, at, side, angle, (25 + random(seed, i, 1) * 35) * size, s, -14, 3.2)
      puff(p, p.near(spot, 0, -1.5), (1.8 + random(seed, i, 2) * 1.8) * size * (1 - t * 0.6), DUST)
    }
  })
}

/** Bits flung off something knocked flying: chunks arcing and falling, fading. */
function bits(
  p: Painter,
  at: At,
  s: number,
  t: number,
  seed: number,
  way: number,
  count: number,
  colour: (i: number) => string,
  size: number,
  gravity = 220,
): void {
  p.faded(1 - t * t, () => {
    for (let i = 0; i < count; i++) {
      const angle = -0.2 - random(seed, i) * 1.6
      const spot = thrown(p, at, way, angle, 70 + random(seed, i, 1) * 110, s, gravity, 0.8)
      p.dot(spot, colour(i), i % 3 === 0 ? size : 1)
    }
  })
}

/** The brute's fists hitting the ground: a ring of dust racing out, cracks, rocks thrown up. */
function slam(p: Painter, at: At, t: number, s: number, seed: number): void {
  // Lines of force for an instant.
  if (t < 0.15) {
    for (let i = 0; i < 6; i++) {
      const angle = Math.PI + (i / 5) * Math.PI
      p.line(
        p.near(at, Math.cos(angle) * 4, Math.sin(angle) * 4),
        p.near(at, Math.cos(angle) * 11, Math.sin(angle) * 9),
        DUST[4],
      )
    }
  }
  p.faded(1 - t, () => {
    p.ring(at, 6 + t * 40, 2 + t * 5, 1.5, DUST[3])
    // Cracks running out along the ground either side.
    for (const side of [-1, 1]) {
      let spot = at
      for (let i = 0; i < 7 * Math.min(1, t * 6); i++) {
        const next = p.near(
          spot,
          side * (2 + random(seed, i, side + 2) * 2),
          random(seed, i, side + 5) > 0.6 ? -1 : 0,
        )
        p.line(spot, next, ROCK[0])
        spot = next
      }
    }
  })
  dust(p, at, t, s, seed, 16, 2.3)
  // A column of dust thrown straight up from the blow.
  p.faded(1 - t, () => {
    for (let i = 0; i < 5; i++) {
      const spot = thrown(
        p,
        at,
        i % 2 ? 1 : -1,
        -1.35 - random(seed, i, 11) * 0.2,
        60 + i * 12,
        s,
        -10,
        3,
      )
      puff(p, spot, (3.2 - i * 0.3) * (1 - t * 0.5), DUST)
    }
  })
  for (let i = 0; i < 18; i++) {
    const angle = -0.6 - random(seed, i, 7) * 1.9
    const spot = thrown(p, at, 1, angle, 80 + random(seed, i, 8) * 100, s, 320)
    if (spot.y > at.y) continue
    p.dot(spot, pick(ROCK, random(seed, i, 9)), i % 2 ? 2 : 1)
  }
}

/** The slime's glob bursting on her shield: a splat, goo flung back off it, drips running down. */
function splash(p: Painter, at: At, t: number, s: number, seed: number, way: number): void {
  if (t < 0.3) {
    const r = 7 * (1 - t * 2.5) + 2
    for (let i = 0; i < 6; i++) {
      const angle = (i / 6) * Math.PI * 2 + random(seed, i) * 0.5
      p.disc(p.near(at, Math.cos(angle) * r * 0.8, Math.sin(angle) * r), r * 0.45, GEL[2])
    }
    p.disc(at, r * 0.8, GEL[2])
    p.disc(p.near(at, -1, -1.5), r * 0.45, GEL[4])
    p.dot(p.near(at, -2, -2.5), GEL[5])
  }
  p.faded(1 - t * t, () => {
    for (let i = 0; i < 18; i++) {
      const angle = -1.5 + random(seed, i) * 2.6
      const spot = thrown(p, at, way, angle, 50 + random(seed, i, 1) * 100, s, 260, 1)
      p.dot(spot, pick(GEL.slice(1, 5), random(seed, i, 2)), i % 4 === 0 ? 2 : 1)
    }
    // Drips running down the face of the shield.
    for (let i = 0; i < 4; i++) {
      const top = p.near(at, -way * (1 + (i % 2)), -6 + i * 4)
      const run = Math.min(10, s * (20 + random(seed, i, 3) * 25))
      p.line(top, p.near(top, 0, run), GEL[2])
      p.dot(p.near(top, 0, run + 1), GEL[3], 2)
    }
  })
}

/** Spores puffed up into the air: pale specks that glow a little, drifting and swirling up. */
function spores(
  p: Painter,
  at: At,
  t: number,
  s: number,
  seed: number,
  way: number,
  count: number,
): void {
  p.faded(1 - t * t, () => {
    for (let i = 0; i < count; i++) {
      const angle = -0.4 - random(seed, i) * 2.2
      const spot = thrown(p, at, way, angle, 30 + random(seed, i, 1) * 55, s, -20, 2.5)
      const here = p.near(spot, Math.sin(s * 9 + i) * 1.5, 0)
      p.dot(here, pick(SPORE, random(seed, i, 2)))
      if (i % 4 === 0) p.glow(here, 3, SPORE[2], 0.7 * (1 - t))
    }
  })
}

/** The shockwave breaking on her shield: rock and dust thrown up its face, spores billowing. */
function eruption(p: Painter, at: At, t: number, s: number, seed: number, way: number): void {
  const foot = p.near(at, 0, 4)
  dust(p, foot, t, s, seed, 14, 2.2)
  // Spikes of rock bursting up against its foot, then crumbling.
  for (let i = 0; i < 5; i++) {
    const grow = Math.min(1, (t - i * 0.02) * 9)
    const h = (12 + random(seed, i) * 9) * Math.max(0, grow) * (1 - Math.max(0, t - 0.45) * 1.8)
    if (h > 1) spike(p, p.near(foot, way * (i * 3.5 - 9), 0), h, way * (i - 2) * 0.7)
  }
  for (let i = 0; i < 14; i++) {
    const angle = -1.1 - random(seed, i, 7) * 1.2
    const spot = thrown(p, at, way, angle, 80 + random(seed, i, 8) * 90, s, 300)
    p.dot(spot, pick(ROCK, random(seed, i, 9)), i % 2 ? 2 : 1)
  }
  spores(p, p.near(at, 0, -6), t, s, seed, way, 24)
}

/** A ball of fire bursting: a flash, billows of flame cooling to smoke, embers flying. */
function explosion(p: Painter, at: At, t: number, s: number, seed: number, way: number): void {
  p.glow(at, 34 * (1 - t * 0.4), FIRE[3], 2 * (1 - t))
  if (t < 0.1) {
    p.disc(at, 11, FIRE[5])
    p.disc(at, 7, FIRE[6])
  }
  p.faded(1 - t * 2, () => p.ring(at, 5 + t * 40, 5 + t * 40, 1, FIRE[4]))
  // Billows of flame rolling out and up, cooling to smoke.
  for (let i = 0; i < 13; i++) {
    const angle = -0.2 - random(seed, i) * 2.7
    const spot = thrown(p, at, way, angle, 35 + random(seed, i, 1) * 60, s, -50, 3.5)
    const heat = 1 - t * (1.1 + random(seed, i, 2) * 0.7)
    const r = (4 + random(seed, i, 3) * 4.5) * (0.7 + t * 1.2)
    if (heat > 0.3) {
      p.disc(spot, r, pick(FIRE.slice(0, 3), heat))
      p.disc(p.near(spot, -r * 0.15, -r * 0.2), r * 0.72, pick(FIRE.slice(2, 5), heat))
      p.disc(p.near(spot, -r * 0.3, -r * 0.35), r * 0.38, pick(FIRE.slice(4), heat))
    } else p.faded(1.2 - t, () => puff(p, spot, r * 1.1, SMOKE))
  }
  // Embers flying out and falling, each with a short streak.
  for (let i = 0; i < 16; i++) {
    const angle = -0.2 - random(seed, i, 4) * 2.8
    const speed = 80 + random(seed, i, 5) * 100
    const head = thrown(p, at, way, angle, speed, s, 180, 1)
    const tail = thrown(p, at, way, angle, speed, Math.max(0, s - 0.03), 180, 1)
    p.faded(1 - t, () => {
      p.line(tail, head, FIRE[3])
      p.dot(head, FIRE[5])
    })
  }
}

/** Her bolt bursting on a monster: a white flash, rings of magic, shards of light flying out. */
function burst(p: Painter, at: At, t: number, s: number, seed: number): void {
  p.glow(at, 34 * (1 - t * 0.4), MAGIC[3], 2.2 * (1 - t))
  if (t < 0.16) {
    p.disc(at, 12 * (1 - t * 2), MAGIC[4])
    p.disc(at, 8 * (1 - t * 2), MAGIC[5])
    p.disc(at, 16 * (1 - t * 2), MAGIC[5], 1.5)
    p.disc(at, 1.5, MAGIC[5], 14 * (1 - t * 2))
  }
  p.faded(1 - t, () => {
    p.ring(at, 5 + t * 28, 5 + t * 28, t < 0.4 ? 2 : 1, MAGIC[3])
    p.ring(at, 3 + t * 17, 3 + t * 17, 1, MAGIC[4])
  })
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + random(seed, i) * 0.4
    const speed = 110 + random(seed, i, 1) * 90
    const head = thrown(p, at, 1, angle, speed, s, 0, 4)
    const tail = thrown(p, at, 1, angle, speed, Math.max(0, s - 0.05), 0, 4)
    p.faded(1 - t, () => {
      p.line(tail, head, MAGIC[3])
      p.dot(head, MAGIC[5])
    })
  }
  for (let i = 0; i < 8; i++) {
    const spot = thrown(
      p,
      at,
      1,
      random(seed, i, 3) * Math.PI * 2,
      40 + random(seed, i, 4) * 50,
      s,
      30,
      2,
    )
    if (random(seed, i, Math.floor(s * 20)) > 0.3)
      p.faded(1 - t, () => sparkle(p, spot, 1, MAGIC[4]))
  }
}

// ------------------------------------------------------------------------------ the blows

/** A monster's blow in flight (the slime's glob drawn from `globs`, its frames made ready). */
export function paintProjectile(
  p: Painter,
  shot: Projectile,
  globs: readonly HTMLCanvasElement[],
): void {
  const at = { x: shot.x, y: shot.y }
  const s = shot.age / 1000
  const speed = Math.hypot(shot.vx, shot.vy)
  const back = speed > 0 ? { x: -shot.vx / speed, y: -shot.vy / speed } : { x: 0, y: -1 }
  if (shot.kind === 'glob') {
    // Drips trailing behind it, a smear of goo.
    for (let i = 1; i <= 6; i++) {
      const spot = p.near(at, back.x * i * 2.4, back.y * i * 2.4 + i * i * 0.15)
      p.dot(spot, GEL[i < 3 ? 3 : 2], i < 3 ? 3 : i < 5 ? 2 : 1)
    }
    const frame = globs[Math.floor(s * 14) % globs.length]!
    p.sprite(frame, { x: at.x, y: at.y + (frame.height / 2) * p.px })
    return
  }
  if (shot.kind === 'wave') return wave(p, at, shot, s)
  // The imp's fire: a flickering ball, growing as it's called up, licking up while it's held and
  // streaming back from it once thrown, sparks and smoke left behind.
  const grown = shot.held ?? 1
  const r = (1.5 + grown * 4) * (1 + Math.sin(s * 45) * 0.06)
  p.glow(at, r * 5, FIRE[3], 1.5 * grown)
  if (speed > 0) {
    for (let i = 0; i < 8; i++) {
      const age = ((s * 9 + i / 8) % 1) * 0.3
      if (age > s) continue // no older than its flight (`s` is how long it's been flying)
      const spot = {
        x: at.x + back.x * speed * age,
        y: at.y + back.y * speed * age - age * 50 * p.px,
      }
      if (age < 0.12) p.dot(spot, pick(FIRE.slice(3), 1 - age * 8))
      else p.faded(1 - age / 0.3, () => puff(p, spot, 1 + age * 10, SMOKE))
    }
  }
  flame(p, at, r, back, s, 7)
}

/**
 * The brute's shockwave: tearing along the ground toward her, spikes of rock bursting up out of it
 * one after another and crumbling back, dust thrown up at its front, spores rising behind it.
 */
function wave(p: Painter, at: At, shot: Projectile, s: number): void {
  const way = shot.way
  const travelled = (Math.abs(shot.vx) * s) / p.px // pixels of the art
  // Spikes along the way it's come, each up a moment after the front passes it, then crumbling.
  for (let d = 2; d < travelled; d += 6) {
    const since = (travelled - d) / (Math.abs(shot.vx) / p.px) // seconds since the front passed
    const rise = Math.min(1, since / 0.06)
    const fall = Math.max(0, (since - 0.18) / 0.25)
    const h = (5 + random(3, d) * 7 + Math.min(4, d / 12)) * rise * (1 - fall)
    const foot = p.near(at, -way * (travelled - d), 0)
    if (h > 0.8) spike(p, foot, h, way * (random(5, d) - 0.5))
    if (fall > 0 && fall < 1)
      p.faded(1 - fall, () => puff(p, p.near(foot, 0, -2), 1.5 + fall * 2, DUST))
  }
  // A crack along the ground behind it.
  p.faded(0.8, () => p.line(p.near(at, -way * Math.min(travelled, 40), 0), at, ROCK[0]))
  // Dust and rubble thrown up at its front.
  for (let i = 0; i < 4; i++) {
    const height = 3 + i * 2.2 + Math.sin(s * 40 + i) * 0.8
    puff(p, p.near(at, -way * i * 1.5, -height), 2.4 - i * 0.3, DUST)
  }
  for (let i = 0; i < 6; i++) {
    const phase = (s * 7 + i / 6) % 1
    const rock = p.near(at, way * (2 - phase * 6), -Math.sin(phase * Math.PI) * 12)
    p.dot(rock, i % 2 ? ROCK[1] : ROCK[2], i % 3 ? 1 : 2)
  }
  for (let i = 0; i < 6; i++) {
    const phase = (s * 2.5 + i / 6) % 1
    const spore = p.near(
      at,
      -way * (4 + i * 5 + phase * 3),
      -4 - phase * 16 + Math.sin(phase * 9 + i) * 1.5,
    )
    p.faded(1 - phase, () => p.dot(spore, pick(SPORE, (i % 3) / 3)))
  }
}

// --------------------------------------------------------------------------- her shield, her bolts

/**
 * Her shield: a tall curved wall of magic in front of her, bowed toward them, a lattice of light
 * across it, energy running along its bright rim and runes turning in it; it springs up from the
 * middle, and where a blow lands it flashes, gives, and sends ripples running along it.
 */
export function paintShield(
  p: Painter,
  shield: NonNullable<BattleFrame['shield']>,
  t: number,
): void {
  const at = { x: shield.x, y: shield.y }
  const half = 34
  const tall = half * shield.up
  if (tall < 1) return
  const way = shield.way
  const struck = shield.struck
  const flash = struck !== null && struck < 90
  const hitRow = (shield.strikeY - shield.y) / p.px
  const give = struck !== null && struck < 240 ? Math.sin((struck / 240) * Math.PI) * 2 : 0
  p.glow(p.near(at, way * 3, 0), 16, MAGIC[3], 0.9 * shield.up + (flash ? 1 : 0), tall + 10)
  for (let dy = -Math.floor(tall); dy <= Math.floor(tall); dy++) {
    const v = dy / half
    const edge = 1 - Math.abs(dy / tall)
    // It gives where the blow landed.
    const dent = give * Math.max(0, 1 - Math.abs(dy - hitRow) / 10)
    const bow = (1 - v * v) * 7 - dent
    const x = way * bow
    let ripple = 0
    if (struck !== null && struck < 450) {
      const run = (struck / 1000) * 90 // pixels a ripple has run each way
      ripple = Math.max(0, 1 - Math.abs(Math.abs(dy - hitRow) - run) / 3) * (1 - struck / 450)
    }
    const thick = 1 + Math.round(3 * Math.sqrt(Math.max(0, 1 - v * v)))
    const fade = Math.min(1, edge * 3 + 0.15)
    // The wall: a few pixels thick, see-through, a lattice of brighter light across it.
    for (let w = 0; w < thick; w++) {
      const spot = p.near(at, x - way * (w + 1), dy)
      const lattice = (dy + w + Math.floor(t / 90)) % 5 === 0 || (dy - w + 400) % 5 === 0
      const colour = flash ? MAGIC[5] : ripple > 0.3 ? MAGIC[4] : lattice ? MAGIC[3] : MAGIC[2]
      p.faded((lattice || flash ? 0.85 : 0.45) * fade, () => p.dot(spot, colour))
    }
    // Its rim, on the side toward them, with energy running along it.
    const running = (dy + Math.floor(t / 40)) % 12 < 3
    const rim = flash || ripple > 0.2 ? MAGIC[5] : running ? MAGIC[5] : MAGIC[4]
    p.faded(Math.min(1, edge * 4), () => p.dot(p.near(at, x, dy), rim))
    p.faded(0.35 * fade, () => p.dot(p.near(at, x + way, dy), MAGIC[3]))
  }
  // Runes turning slowly in it.
  for (let i = 0; i < 3; i++) {
    const v = Math.sin(t / 700 + i * 2.1) * 0.7
    const dy = v * tall
    const bow = (1 - (dy / half) ** 2) * 7
    p.faded(shield.up, () => sparkle(p, p.near(at, way * (bow - 2), dy), 1, MAGIC[4], MAGIC[5]))
  }
}

/** Her bolt: a comet of magic, white-hot at its head, a tail streaming back and sparkles shed. */
export function paintBolt(p: Painter, bolt: BattleFrame['bolts'][number]): void {
  const s = bolt.age / 1000
  const way = bolt.way
  const at = { x: bolt.x, y: bolt.y + Math.sin(s * 40) * p.px }
  p.glow(at, 16, MAGIC[3], 1.8, 11)
  // Its tail, tapering back and wavering.
  for (let i = 1; i <= 16; i++) {
    const spot = p.near(at, -way * i * 1.2, Math.sin(s * 35 + i * 0.5) * (i / 16) * 1.5)
    const n = i < 4 ? 3 : i < 9 ? 2 : 1
    p.faded(1 - i / 18, () => p.dot(spot, i < 5 ? MAGIC[4] : i < 10 ? MAGIC[3] : MAGIC[2], n))
  }
  // Sparkles it sheds, drifting off and fading.
  for (let i = 0; i < 6; i++) {
    const age = ((s * 7 + i / 6) % 1) * 0.16
    const spot = p.near(at, -way * age * 200, Math.sin(i * 7.3) * age * 70)
    if (age < 0.13) p.faded(1 - age / 0.13, () => sparkle(p, spot, 1, MAGIC[3], MAGIC[4]))
  }
  // Its head: a teardrop pointing the way it flies.
  p.disc(p.near(at, -way * 0.5, 0), 4, MAGIC[1], 3)
  p.disc(at, 3.2, MAGIC[3], 2.4)
  p.disc(p.near(at, way * 0.6, 0), 2, MAGIC[4], 1.6)
  p.disc(p.near(at, way * 1, 0), 1.1, MAGIC[5])
}

/** A soft shadow on the ground under something `width` pixels wide, smaller the higher it is. */
export function paintShadow(p: Painter, feet: At, ground: number, width: number): void {
  const height = Math.max(0, (ground - feet.y) / p.px)
  const fade = Math.max(0, 1 - height / 70)
  if (fade <= 0) return
  p.faded(0.3 * fade, () =>
    p.disc({ x: feet.x, y: ground - p.px }, (width / 2) * (0.6 + 0.4 * fade), '#000000', 2.2),
  )
}
