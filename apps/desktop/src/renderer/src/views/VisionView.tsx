import { useEffect, useRef, useState } from 'react'
import { FIDGET_MS, VISION } from '@shared/character'
import { BUBBLE_BOX, DEFAULT_SIZE, snapSize } from '@shared/geometry'
import { spriteImage } from '../lib/battle/effects'
import {
  HERO_POSES,
  HERO_SIZE,
  drawSummon,
  heroFrames,
  heroPose,
  pickHero,
  type Hero,
  type HeroPose,
} from '../lib/heroes'
import type { Painter } from '../lib/pixels'
import { canvasPainter } from '../lib/spellArt'

/** Slow in, slow out (0 to 1). */
const smooth = (t: number) => t * t * (3 - 2 * t)
/** How far through `[from, to]` (ms) `now` is, 0 to 1. */
const through = (now: number, [from, to]: readonly [number, number]) =>
  Math.min(Math.max((now - from) / (to - from), 0), 1)
/** A colour (#rrggbb) as CSS's `r g b`, to give an alpha. */
const rgb = (colour: string) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)).join(' ')

/** Who came last time, so it's someone else this time. */
const LAST_KEY = 'vision.lastHero'

/** A hero at random, and remembers who. */
function summon(): Hero {
  let last: string | null = null
  try {
    last = localStorage.getItem(LAST_KEY)
  } catch {
    // No storage: anyone will do.
  }
  const hero = pickHero(Math.random(), last)
  try {
    localStorage.setItem(LAST_KEY, hero.id)
  } catch {
    // As above.
  }
  return hero
}

/**
 * Her `vision` habit, above her: a column of soft light falls from the top of the screen to her,
 * and a gacha-style hero (lib/heroes.ts, one at random) comes down it to hover over her head,
 * glowing, with a burst of sparkles and five stars as they land; they wave, hover a while, and
 * rise away, and the light fades (VISION's timetable). The window is a column over her that never
 * takes the mouse; her own window, in front of it, plays her looking up. Everything comes in the
 * query string: her size (`scale`), where her middle is across the window (`centre`) and when the
 * vision started (`starts`, Date.now()), so the page keeps in time with her even if it took a
 * moment to load. The hero is drawn on a canvas a pixel of theirs to a pixel of hers, like her.
 */
export function VisionView() {
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const scale = snapSize(Number(params.get('scale')) || DEFAULT_SIZE)
  const centre = Number(params.get('centre')) || window.innerWidth / 2
  const starts = Number(params.get('starts')) || Date.now()
  const [now, setNow] = useState(() => Date.now() - starts)
  // With Windows' reduced-motion setting the hero just hovers in their light, as she holds still.
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [hero] = useState(summon)
  const [frames] = useState(() => {
    const sprites = heroFrames(hero.id)
    return Object.fromEntries(
      HERO_POSES.map((pose) => [pose, spriteImage(sprites[pose])]),
    ) as Record<HeroPose, HTMLCanvasElement>
  })
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (still) return
    let frame = requestAnimationFrame(function tick() {
      setNow(Date.now() - starts)
      if (Date.now() - starts < FIDGET_MS.vision) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [starts, still])

  const height = window.innerHeight
  const light = still
    ? 1
    : smooth(through(now, VISION.lightIn)) * (1 - smooth(through(now, VISION.lightOut)))
  const box = BUBBLE_BOX * scale
  const glow = rgb(hero.light)

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    // In her pixels: the window, a pixel of hers each `scale` DIPs.
    const columns = Math.ceil(window.innerWidth / scale)
    const rows = Math.ceil(window.innerHeight / scale)
    if (element.width !== columns || element.height !== rows) {
      element.width = columns
      element.height = rows
    }
    const g = element.getContext('2d')
    if (!g) return
    g.clearRect(0, 0, columns, rows)
    g.imageSmoothingEnabled = false
    // Hovering just above her hat (6 pixels above the top of her box, which is BUBBLE_BOX up from
    // her feet; her window's headroom is above that), bobbing gently while they're there; or as
    // near that as there's room for, when she's big or high on the screen. They come down from
    // above the top of the window and go back up there.
    const { width, height: tall } = HERO_SIZE
    const hover = Math.max(8, rows - BUBBLE_BOX - 6 - tall)
    const travel = hover + tall + 20
    const down = still ? 1 : smooth(through(now, VISION.descend))
    const up = still ? 0 : smooth(through(now, VISION.ascend))
    const bob = Math.sin((now / 900) * Math.PI * 2) * 3
    const top = Math.round(-tall - 20 + travel * down - travel * up + bob * down * (1 - up))
    const middle = Math.round(centre / scale)
    g.globalAlpha = 1
    g.drawImage(frames[still ? 'rest' : heroPose(now)], middle - Math.floor(width / 2), top)
    // The summoning fades as they leave.
    const painter = canvasPainter(g)
    const fade = 1 - up
    const faded: Painter = {
      rect: (x, y, w, h, colour, alpha) => painter.rect(x, y, w, h, colour, alpha * fade),
    }
    drawSummon(faded, { x: middle, y: top }, now, hero.light, still)
    g.globalAlpha = 1
  }, [now, scale, centre, still, frames, hero])

  return (
    <div aria-hidden className="relative h-full w-full overflow-hidden">
      {/* The light: narrow at the top of the screen, widening as it falls on her. */}
      <div
        className="absolute top-0"
        style={{
          left: centre,
          width: box * 1.8,
          height: height - 2 * scale,
          transform: 'translateX(-50%)',
          opacity: light,
          clipPath: 'polygon(38% 0, 62% 0, 100% 100%, 0 100%)',
          background: `linear-gradient(to bottom, rgb(${glow} / 0), rgb(${glow} / 0.55) 35%, rgb(${glow} / 0.35) 85%, rgb(${glow} / 0.1))`,
          filter: `blur(${Math.max(2, 3 * scale)}px)`,
        }}
      />
      {/* Where the light lands: a soft glow on the ground under her. */}
      <div
        className="absolute rounded-[50%]"
        style={{
          left: centre,
          bottom: 0,
          width: box * 1.4,
          height: 10 * scale,
          transform: 'translate(-50%, 40%)',
          opacity: light * 0.8,
          background: `radial-gradient(rgb(${glow} / 0.8), rgb(${glow} / 0))`,
        }}
      />
      <canvas
        ref={canvas}
        className="absolute top-0 left-0"
        style={{
          width: Math.ceil(window.innerWidth / scale) * scale,
          height: Math.ceil(window.innerHeight / scale) * scale,
          imageRendering: 'pixelated',
          filter: `drop-shadow(0 0 ${3 * scale}px rgb(${glow} / 0.95)) drop-shadow(0 0 ${8 * scale}px rgb(${glow} / 0.55))`,
        }}
      />
    </div>
  )
}
