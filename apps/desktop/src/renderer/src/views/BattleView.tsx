import { useEffect, useRef, useState } from 'react'
import {
  artPixel,
  battleFrame,
  MONSTERS,
  type BattlePlan,
  type MonsterAction,
  type MonsterKind,
  type MonsterNow,
} from '@shared/battle'
import { fitToWindow } from '../lib/overlayCanvas'
import { FRAMES, flash, globFrames, monsterFrames } from '../lib/battle/monsters'
import {
  Painter,
  paintBolt,
  paintEffect,
  paintProjectile,
  paintShadow,
  paintShield,
  spriteImage,
} from '../lib/battle/effects'

/** A monster's frames for each action, made ready to draw, and its hurt frame flashed white. */
interface Drawn {
  frames: Record<MonsterAction, HTMLCanvasElement[]>
  flashed: HTMLCanvasElement
}

/** Each monster's frames, facing the way they all face in this battle. */
function drawMonsters(facing: 'left' | 'right'): Record<MonsterKind, Drawn> {
  const drawn = {} as Record<MonsterKind, Drawn>
  for (const kind of Object.keys(MONSTERS) as MonsterKind[]) {
    const sprites = monsterFrames(kind, facing)
    const frames = {} as Record<MonsterAction, HTMLCanvasElement[]>
    for (const action of Object.keys(FRAMES) as MonsterAction[])
      frames[action] = sprites[action].map(spriteImage)
    drawn[kind] = { frames, flashed: spriteImage(flash(sprites.hurt[0]!)) }
  }
  return drawn
}

/** A monster's frame for what it's doing. */
function frameOf(drawn: Drawn, monster: MonsterNow, still: boolean): HTMLCanvasElement {
  if (monster.flash && !still) return drawn.flashed
  const frames = drawn.frames[monster.action]
  return frames[Math.min(frames.length - 1, Math.floor(monster.phase * frames.length))]!
}

/**
 * Her battle (shared/battle.ts), in a see-through window along the bottom of her screen that
 * never takes the mouse: from the plan and the time it began (in the query string), each frame it
 * draws the monsters where the battle has them and doing what it says (lib/battle/monsters.ts),
 * their blows, her shield, her bolts and every burst (lib/battle/effects.ts), all in pixels the
 * size of hers, shaking as blows land. The main process holds her in her poses in step, and closes
 * the window when it's over. With Windows' reduced-motion setting, nothing shakes or flashes.
 */
export function BattleView() {
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current
    if (!element) return
    let plan: BattlePlan
    try {
      plan = JSON.parse(params.get('plan') ?? '') as BattlePlan
    } catch {
      return
    }
    const starts = Number(params.get('starts')) || Date.now()
    const { g, origin } = fitToWindow(element)
    const ratio = window.devicePixelRatio || 1
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const p = new Painter(g, ratio, artPixel(plan), origin)
    const drawn = drawMonsters(plan.side === 1 ? 'left' : 'right')
    const globs = globFrames().map(spriteImage)
    let request = 0
    const tick = () => {
      const now = Date.now() - starts
      const frame = battleFrame(plan, now)
      g.setTransform(1, 0, 0, 1, 0, 0)
      g.clearRect(0, 0, element.width, element.height)
      p.shake(still ? 0 : frame.shake.x, still ? 0 : frame.shake.y)
      for (const monster of frame.monsters) {
        paintShadow(p, monster, plan.ground, MONSTERS[monster.kind].width * 0.62)
      }
      for (const shot of frame.projectiles) {
        if (shot.kind !== 'wave') paintShadow(p, shot, plan.ground, 8)
      }
      for (const monster of frame.monsters) {
        const art = drawn[monster.kind]
        // Afterimages as it lunges or is knocked flying: where it just was, fading.
        const smeared =
          monster.action === 'tumble' || (monster.action === 'attack' && monster.phase < 0.4)
        if (smeared && !still) {
          for (const [back, alpha] of [
            [70, 0.16],
            [35, 0.32],
          ] as const) {
            const was = battleFrame(plan, now - back).monsters.find((m) => m.kind === monster.kind)
            if (was) p.faded(alpha, () => p.sprite(frameOf(art, was, still), was, was.spin))
          }
        }
        p.sprite(frameOf(art, monster, still), monster, monster.spin)
      }
      for (const shot of frame.projectiles) paintProjectile(p, shot, globs)
      if (frame.shield) paintShield(p, frame.shield, now)
      for (const bolt of frame.bolts) paintBolt(p, bolt)
      for (const effect of frame.effects) paintEffect(p, effect)
      if (!frame.done) request = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(request)
  }, [params])

  return <canvas ref={canvas} className="block h-screen w-screen" aria-hidden />
}
