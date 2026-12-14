import { describe, expect, it, vi } from 'vitest'
import {
  ART_COLUMNS,
  BATTLE,
  battleFrame,
  battleLength,
  MONSTER_KINDS,
  MONSTERS,
  planBattle,
  shieldAt,
  wandAt,
  type BattlePlan,
} from '@shared/battle'
import { bubbleMetrics, type Rect } from '@shared/geometry'
import { GRID } from '../src/renderer/src/character/rig'
import { Battle } from '../src/main/performances/battle'

const AREA: Rect = { x: 0, y: 0, width: 1920, height: 1032 }
const { size, pad } = bubbleMetrics(1)
/** Her standing on the taskbar, her box's left edge at `x`. */
const standingAt = (x: number, scale = 1) => ({
  workArea: AREA,
  bounds: {
    x: x - pad,
    y: AREA.height - size - pad * 2,
    width: size + pad * 2,
    height: size + pad * 2,
  },
  box: { x, y: AREA.height - size * scale - pad * scale },
  scale,
})

/** Every moment of the battle, 10 ms apart. */
function moments(plan: BattlePlan) {
  const frames = []
  for (let t = 0; t <= battleLength(plan) + 40; t += 10) frames.push({ t, ...battleFrame(plan, t) })
  return frames
}

/** The runs of frames in which something holds, as [first, last] frames. */
function runs<T>(frames: T[], holds: (frame: T) => boolean): [T, T][] {
  const found: [T, T][] = []
  frames.forEach((frame, i) => {
    if (!holds(frame)) return
    if (i === 0 || !holds(frames[i - 1]!)) found.push([frame, frame])
    else found.at(-1)![1] = frame
  })
  return found
}

describe('her battle with monsters', () => {
  it('draws the monsters in pixels the size of hers', () => {
    expect(ART_COLUMNS).toBe(GRID)
  })

  it('brings them on from the far side of her screen, to stop on it, short of her', () => {
    for (const [x, side] of [
      [1800, -1],
      [60, 1],
    ] as const) {
      const plan = planBattle(standingAt(x), () => 0.5)
      expect(plan.side).toBe(side)
      expect(plan.ground).toBe(AREA.height) // the top of the taskbar
      expect(plan.monsters.map((m) => m.kind).sort()).toEqual([...MONSTER_KINDS].sort())
      const middle = x + size / 2
      for (const monster of plan.monsters) {
        expect(monster.stop).toBeGreaterThan(AREA.x)
        expect(monster.stop).toBeLessThan(AREA.x + AREA.width)
        expect(Math.abs(monster.stop - middle)).toBeGreaterThanOrEqual(150)
        expect(Math.sign(monster.stop - middle)).toBe(side)
      }
      // Each further off than the last (so the next can come on before the last is gone).
      const distances = plan.monsters.map((m) => Math.abs(m.stop - middle))
      expect([...distances].sort((a, b) => a - b)).toEqual(distances)
      // They come on from off the screen.
      expect(side === 1 ? plan.edge > AREA.width : plan.edge < 0).toBe(true)
    }
  })

  it('has her startled, then ready, blocking and casting at each in turn, and hopping once they’re all gone', () => {
    const plan = planBattle(standingAt(1800), () => 0.3)
    const frames = moments(plan)
    expect(battleFrame(plan, 0).her.pose).toBe('startle')
    expect(battleFrame(plan, BATTLE.noticeMs + 20).her.pose).toMatch(/^(ready|cast|block)-left$/)
    // Three blocks and three casts, each its own run of frames, a block before each cast.
    const blocks = runs(frames, (f) => f.her.pose === 'block-left')
    const casts = runs(frames, (f) => f.her.pose === 'cast-left')
    expect(blocks).toHaveLength(3)
    expect(casts).toHaveLength(3)
    blocks.forEach(([, last], k) => expect(last.t).toBeLessThan(casts[k]![0].t))
    // Never the other way.
    expect(frames.some((f) => /-right$/.test(f.her.pose as string))).toBe(false)
    const hops = frames.filter((f) => f.her.pose === 'hop')
    expect(hops.length).toBeGreaterThan(0)
    expect(hops[0]!.monsters).toEqual([]) // only once they’re all gone
    expect(frames.at(-1)!.done).toBe(true)
  })

  it('has each come on, square up, wind up, attack and recover, before it’s hit', () => {
    const plan = planBattle(standingAt(60), () => 0.7)
    const frames = moments(plan)
    for (const kind of MONSTER_KINDS) {
      const seen = frames.flatMap((f) => f.monsters.filter((m) => m.kind === kind))
      const order = seen.map((m) => m.action).filter((a, i, all) => a !== all[i - 1])
      expect(order).toEqual([
        'walk',
        'idle',
        'windup',
        'attack',
        'recover',
        'idle',
        'hurt',
        'tumble',
      ])
      // Facing her all the way.
      expect(new Set(seen.map((m) => m.facing))).toEqual(new Set(['left']))
      for (const m of seen) {
        expect(m.phase).toBeGreaterThanOrEqual(0)
        expect(m.phase).toBeLessThan(1.0001)
      }
    }
  })

  it('throws each monster’s blow at her shield, which is up before it lands and pushes her back', () => {
    const plan = planBattle(standingAt(1800), () => 0.5)
    const frames = moments(plan)
    const shield = shieldAt(plan)
    for (const kind of MONSTER_KINDS) {
      const attack = MONSTERS[kind].attack
      const flying = frames.filter((f) =>
        f.projectiles.some((p) => p.kind === attack && p.held === undefined),
      )
      expect(flying.length).toBeGreaterThan(5)
      // From the monster to her shield, going her way.
      const first = flying[0]!.projectiles.find((p) => p.kind === attack)!
      const last = flying.at(-1)!.projectiles.find((p) => p.kind === attack)!
      expect(first.way).toBe(1)
      expect(Math.abs(first.x - shield.x)).toBeGreaterThan(Math.abs(last.x - shield.x))
      expect(Math.abs(last.x - shield.x)).toBeLessThan(15)
      // Her shield's all the way up when it lands, and a burst where it does.
      const landing = frames.find((f) => f.t > flying.at(-1)!.t)!
      expect(landing.shield?.up).toBe(1)
      expect(landing.shield?.struck).not.toBeNull()
      const burst = { glob: 'splash', wave: 'spores', fireball: 'explosion' }[attack]
      expect(landing.effects.some((e) => e.kind === burst)).toBe(true)
      // Pushed back, away from them, and back where she was a moment later.
      const pushed = frames.filter((f) => f.t >= landing.t && f.t < landing.t + BATTLE.pushMs)
      expect(Math.max(...pushed.map((f) => f.her.push))).toBeGreaterThan(2)
      expect(battleFrame(plan, landing.t + BATTLE.pushMs + 20).her.push).toBe(0)
    }
    // The imp calls up its fire over its head before it throws it.
    const held = frames.filter((f) => f.projectiles.some((p) => p.held !== undefined))
    expect(held.length).toBeGreaterThan(5)
    const growing = held.map((f) => f.projectiles.find((p) => p.held !== undefined)!.held!)
    expect(growing[0]!).toBeLessThan(growing.at(-1)!)
  })

  it('sends each bolt from her hand to a monster, which freezes, flashing, as it bursts, then tumbles off the screen', () => {
    const plan = planBattle(standingAt(1800), () => 0.5)
    const frames = moments(plan)
    const wand = wandAt(plan)
    const flying = frames.filter((f) => f.bolts.length > 0)
    expect(flying.length).toBeGreaterThan(0)
    for (const f of flying) {
      for (const bolt of f.bolts) {
        expect(bolt.way).toBe(-1)
        expect(bolt.x).toBeLessThanOrEqual(wand.x + 1)
      }
    }
    const first = flying[0]!.bolts[0]!
    expect(Math.hypot(first.x - wand.x, first.y - wand.y)).toBeLessThan(30)
    for (const kind of MONSTER_KINDS) {
      const seen = frames.flatMap((f) =>
        f.monsters.filter((m) => m.kind === kind).map((m) => ({ ...m, f })),
      )
      const hurt = seen.filter((m) => m.action === 'hurt')
      // Frozen where it stood, flashing at first.
      expect(new Set(hurt.map((m) => m.x)).size).toBe(1)
      expect(hurt[0]!.flash).toBe(true)
      expect(hurt.at(-1)!.flash).toBe(false)
      expect(hurt[0]!.f.effects.some((e) => e.kind === 'burst')).toBe(true)
      // Then knocked back off the screen the way it came, turned over and over, up and down.
      const knocked = seen.filter((m) => m.action === 'tumble')
      expect(knocked.length).toBeGreaterThan(10)
      expect(Math.abs(knocked.at(-1)!.x - plan.edge)).toBeLessThan(40)
      expect(Math.abs(knocked.at(-1)!.spin)).toBeGreaterThan(Math.PI * 2)
      expect(Math.min(...knocked.map((m) => m.y))).toBeLessThan(knocked[0]!.y - 20)
      const flung = { slime: 'goo', toadstool: 'crumbs', imp: 'embers' }[kind]
      expect(knocked[0]!.f.effects.some((e) => e.kind === flung)).toBe(true)
    }
  })

  it('shakes only for a moment as blows land', () => {
    const plan = planBattle(standingAt(900), () => 0.4)
    const frames = moments(plan)
    const shaking = frames.filter((f) => f.shake.x !== 0 || f.shake.y !== 0)
    expect(shaking.length).toBeGreaterThan(0)
    expect(shaking.length).toBeLessThan(frames.length / 8)
    for (const f of shaking) expect(Math.abs(f.shake.x)).toBeLessThanOrEqual(3)
  })

  it('brings each on in a few seconds, however far it has to come, and stops further off when she’s bigger', () => {
    const near = planBattle(standingAt(900), () => 0.5)
    const far = planBattle(standingAt(60), () => 0.5)
    for (const plan of [near, far]) {
      for (const monster of plan.monsters) {
        expect(monster.walk).toBeGreaterThanOrEqual(BATTLE.walkMs * 0.8)
        expect(monster.walk).toBeLessThanOrEqual(BATTLE.walkMs + 1_200)
        // The slime comes in whole hops.
        if (monster.kind === 'slime') expect(monster.walk % MONSTERS.slime.stepMs).toBe(0)
      }
    }
    expect(battleLength(far)).toBeLessThan(20_000)
    const big = planBattle(standingAt(60, 2), () => 0.5)
    expect(big.monsters[0]!.stop - 60).toBeGreaterThan(far.monsters[0]!.stop - 60)
  })
})

describe('Battle', () => {
  it('opens its window along the bottom of her screen, holds her where she stands in step, and closes', () => {
    const close = vi.fn()
    const open = vi.fn<(bounds: Rect, query: Record<string, string>) => { close(): void }>(() => ({
      close,
    }))
    const battle = new Battle({ open, random: () => 0.5, now: () => 1_000 })
    const standing = standingAt(1700)
    const performance = battle.prepare(standing)
    const [bounds, query] = open.mock.calls[0]!
    expect(bounds.x).toBe(AREA.x)
    expect(bounds.width).toBe(AREA.width)
    expect(bounds.y + bounds.height).toBe(AREA.y + AREA.height)
    expect(bounds.height).toBeGreaterThan(size + pad * 2)
    expect(query['starts']).toBe('1000')
    const plan = JSON.parse(query['plan']!) as BattlePlan
    expect(plan).toEqual(planBattle(standing, () => 0.5))
    expect(performance.at(0)).toEqual({ ...standing.box, pose: 'startle' })
    expect(performance.at(BATTLE.noticeMs + 10)!.pose).toMatch(/-left$/)
    // Pushed back (to the right: they're on her left) as a blow lands on her shield.
    let pushed = false
    for (let t = 0; t < battleLength(plan); t += 10) {
      const at = performance.at(t)!
      expect(at.y).toBe(standing.box.y)
      if (at.x > standing.box.x) pushed = true
      expect(at.x).toBeGreaterThanOrEqual(standing.box.x)
    }
    expect(pushed).toBe(true)
    expect(performance.at(battleLength(plan))).toBeNull()
    expect(close).not.toHaveBeenCalled()
    performance.end(true)
    expect(close).toHaveBeenCalledOnce()
  })
})
