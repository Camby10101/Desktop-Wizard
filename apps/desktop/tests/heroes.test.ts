import { describe, expect, it } from 'vitest'
import { VISION } from '@shared/character'
import {
  HERO_POSES,
  HERO_SIZE,
  HEROES,
  STARS,
  drawSummon,
  heroFrames,
  heroParts,
  heroPose,
  pickHero,
} from '../src/renderer/src/lib/heroes'
import type { Painter } from '../src/renderer/src/lib/pixels'

const LASH = '#2a1428'
const { width, height } = HERO_SIZE

type Box = { x0: number; y0: number; x1: number; y1: number }

/** How many of a sprite's pixels are `colour`, in a box. */
function count(pixels: (string | null)[], colour: string, box: Box) {
  let n = 0
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) if (pixels[y * width + x] === colour) n++
  return n
}

/** How many pixels differ between two frames, in a box. */
function changed(a: (string | null)[], b: (string | null)[], box: Box) {
  let n = 0
  for (let y = box.y0; y < box.y1; y++)
    for (let x = box.x0; x < box.x1; x++) if (a[y * width + x] !== b[y * width + x]) n++
  return n
}

describe('the heroes', () => {
  it('are each someone different, with a light of their own', () => {
    expect(new Set(HEROES.map((h) => h.id)).size).toBe(HEROES.length)
    expect(HEROES.length).toBeGreaterThanOrEqual(5)
    for (const hero of HEROES) expect(hero.light).toMatch(/^#[0-9a-f]{6}$/)
  })

  for (const hero of HEROES) {
    describe(hero.name, () => {
      const frames = heroFrames(hero.id)

      it('is drawn in every pose, standing on the bottom of their frame, inside it', () => {
        for (const pose of HERO_POSES) {
          const sprite = frames[pose]
          expect([sprite.width, sprite.height]).toEqual([width, height])
          const rows = Array.from({ length: height }, (_, y) =>
            sprite.pixels.slice(y * width, (y + 1) * width).some(Boolean),
          )
          expect(rows.lastIndexOf(true)).toBeGreaterThanOrEqual(height - 2)
          // Nothing cut off at the sides.
          for (let y = 0; y < height; y++) {
            expect(sprite.pixels[y * width]).toBeNull()
            expect(sprite.pixels[y * width + width - 1]).toBeNull()
          }
        }
      })

      it('is in proportion, not a chibi: over five heads tall', () => {
        const head = heroParts(hero.id, 'rest').filter(
          (part) => part.kind === 'ball' && part.group === 'face',
        )
        const top = Math.min(...head.map((p) => (p.kind === 'ball' ? p.at.y - p.r.y : Infinity)))
        const chin = Math.max(...head.map((p) => (p.kind === 'ball' ? p.at.y + p.r.y : -Infinity)))
        expect((height - top) / (chin - top)).toBeGreaterThan(5)
      })

      it('has both eyes open at rest, and shut when blinking', () => {
        const left = { x0: 18, y0: 12, x1: 24, y1: 18 }
        const right = { x0: 25, y0: 12, x1: 31, y1: 18 }
        // Each eye's lashes, not hidden by their fringe.
        expect(count(frames.rest.pixels, LASH, left)).toBeGreaterThanOrEqual(5)
        expect(count(frames.rest.pixels, LASH, right)).toBeGreaterThanOrEqual(5)
        // Their eyes' highlights (white), gone when they blink.
        for (const eye of [left, right]) {
          const open = count(frames.rest.pixels, '#ffffff', eye)
          expect(count(frames.blink.pixels, '#ffffff', eye)).toBeLessThanOrEqual(open - 2)
        }
      })

      it('raises a hand by their head to wave, and waves it', () => {
        const byTheirHead = { x0: 34, y0: 20, x1: width, y1: 32 }
        expect(changed(frames.wave.pixels, frames.rest.pixels, byTheirHead)).toBeGreaterThan(12)
        expect(changed(frames.wave.pixels, frames.wave2.pixels, byTheirHead)).toBeGreaterThan(4)
        // Their other arm stays where it was (holding whatever they hold).
        const left = { x0: 0, y0: 30, x1: 20, y1: 60 }
        expect(changed(frames.wave.pixels, frames.rest.pixels, left)).toBe(0)
      })
    })
  }

  it('picks someone at random, never the same one twice running', () => {
    const seen = new Set<string>()
    for (let r = 0; r < 1; r += 0.01) {
      const hero = pickHero(r, 'rinka')
      expect(hero.id).not.toBe('rinka')
      seen.add(hero.id)
    }
    expect(seen.size).toBe(HEROES.length - 1)
    expect(pickHero(0.999, null)).toBe(HEROES.at(-1))
    expect(pickHero(0, 'someone-gone')).toBe(HEROES[0])
  })
})

describe('heroPose', () => {
  const land = VISION.descend[1]
  const leave = VISION.ascend[0]

  it('is still on the way down, waves on landing, then hovers, blinking now and then', () => {
    expect(heroPose(0)).toBe('rest')
    expect(heroPose(land - 1)).toBe('rest')
    expect(heroPose(land)).toBe('wave')
    expect(heroPose(land + 300)).toBe('wave2')
    const hovering = Array.from({ length: 200 }, (_, i) =>
      heroPose(land + 1400 + ((leave - 600 - land - 1400) * i) / 200),
    )
    expect(new Set(hovering)).toEqual(new Set(['rest', 'blink']))
    expect(hovering.filter((pose) => pose === 'blink').length).toBeLessThan(40)
  })

  it('smiles just before leaving, and waves goodbye as they rise', () => {
    expect(heroPose(leave - 100)).toBe('happy')
    expect(['wave', 'wave2']).toContain(heroPose(leave + 100))
  })
})

describe('drawSummon', () => {
  const land = VISION.descend[1]
  /** The pixels drawn, by colour. */
  function drawn(ms: number, still = false) {
    const pixels: { x: number; y: number; colour: string }[] = []
    const painter: Painter = {
      rect: (x, y, w, h, colour, alpha) => {
        if (alpha > 0) pixels.push({ x, y, colour })
      },
    }
    drawSummon(painter, { x: 100, y: 200 }, ms, '#c4f6ee', still)
    return pixels
  }
  /** How many stars: each has one white heart. */
  const stars = (pixels: { colour: string }[]) =>
    pixels.filter((p) => p.colour === '#fff8d0').length

  it('shows nothing on the way down', () => {
    expect(drawn(land - 1)).toEqual([])
  })

  it('bursts with sparkles in their light as they land', () => {
    const burst = drawn(land + 100)
    expect(burst.some((p) => p.colour === '#c4f6ee')).toBe(true)
    expect(stars(burst)).toBe(0)
  })

  it('pops the stars in one at a time, in an arc over their head', () => {
    const counts = Array.from({ length: 12 }, (_, i) => stars(drawn(land + 100 + i * 60)))
    expect(counts.at(-1)).toBe(STARS.count)
    for (let i = 1; i < counts.length; i++)
      expect(counts[i]!).toBeGreaterThanOrEqual(counts[i - 1]!)
    const all = drawn(land + 3000)
    expect(all.every((p) => p.y < 200)).toBe(true)
    expect(all.some((p) => p.colour === '#c4f6ee')).toBe(false)
  })

  it('just shows the stars with reduced motion', () => {
    expect(stars(drawn(0, true))).toBe(STARS.count)
  })
})
