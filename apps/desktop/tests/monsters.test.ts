import { describe, expect, it } from 'vitest'
import { MONSTER_KINDS, MONSTERS } from '@shared/battle'
import {
  FRAMES,
  MATERIALS,
  monsterFrames,
  monsterParts,
  turnParts,
} from '../src/renderer/src/lib/battle/monsters'
import { mirrorParts, sculpt, type Part } from '../src/renderer/src/lib/battle/sculpt'

/** How bright a colour is (0 to 765). */
const brightness = (colour: string | null | undefined) =>
  colour ? [1, 3, 5].reduce((sum, i) => sum + parseInt(colour.slice(i, i + 2), 16), 0) : -1

describe('sculpting the monsters', () => {
  const ball: Part = {
    kind: 'ball',
    at: { x: 10, y: 10, z: 0 },
    r: { x: 7, y: 7, z: 7 },
    mat: 'stem',
  }

  it('lights a ball from the upper left, outlines it, and leaves the rest see-through', () => {
    const sprite = sculpt(20, 20, [ball], MATERIALS)
    const at = (x: number, y: number) => sprite.pixels[y * 20 + x]
    expect(brightness(at(7, 7))).toBeGreaterThan(brightness(at(13, 13)))
    expect(at(0, 0)).toBeNull()
    // Its outline, dark, just outside it at the bottom right.
    const edge = at(10, 17) ?? at(10, 18)
    expect(edge).toBe(MATERIALS.stem!.line)
  })

  it('mirrors parts to face the other way', () => {
    const parts: Part[] = [{ ...ball, at: { x: 6, y: 10, z: 0 } }]
    const [mirrored] = mirrorParts(parts, 20)
    expect(mirrored).toMatchObject({ kind: 'ball', at: { x: 14, y: 10 } })
  })

  it('makes every frame of every action, the size of its monster, facing either way', () => {
    for (const kind of MONSTER_KINDS) {
      for (const way of ['left', 'right'] as const) {
        const frames = monsterFrames(kind, way)
        for (const action of Object.keys(FRAMES) as (keyof typeof FRAMES)[]) {
          expect(frames[action]).toHaveLength(FRAMES[action])
          frames[action].forEach((sprite, i) => {
            expect(sprite.width).toBe(MONSTERS[kind].width)
            expect(sprite.height).toBe(MONSTERS[kind].height)
            // Something's drawn, and (on its feet: not hopping, nor jumping to attack) it stands on
            // the bottom of its frame.
            const rows = sprite.pixels
              .map((p, k) => (p ? Math.floor(k / sprite.width) : -1))
              .filter((y) => y >= 0)
            expect(rows.length).toBeGreaterThan(200)
            const standing =
              action === 'idle' || action === 'recover' || (action === 'windup' && i === 0)
            if (!MONSTERS[kind].flies && standing) {
              expect(Math.max(...rows)).toBeGreaterThanOrEqual(sprite.height - 2)
            }
          })
        }
      }
    }
  })

  it('shows a monster’s face only while it faces us, not as it tumbles away', () => {
    for (const kind of MONSTER_KINDS) {
      const face = (t: number) =>
        monsterParts(kind, 'tumble', t, 'left').filter((p) => p.kind === 'pixels')
      expect(face(0).length).toBeGreaterThan(0) // facing us
      expect(face(0.25)).toEqual([]) // side on
      expect(face(0.5)).toEqual([]) // its back to us
      expect(face(0.75)).toEqual([])
    }
    // Its front is round the back as it turns away (the imp's belly).
    const { width, height } = MONSTERS.imp
    const belly = (yaw: number) =>
      sculpt(
        width,
        height,
        turnParts(monsterParts('imp', 'hurt', 0, 'right'), width, yaw),
        MATERIALS,
      ).pixels.filter((p) => p !== null && MATERIALS.belly!.ramp.includes(p)).length
    expect(belly(0)).toBeGreaterThan(10)
    expect(belly(Math.PI)).toBe(0)
  })

  it('hides a face behind whatever is in front of it', () => {
    const face: Part = {
      kind: 'pixels',
      x: 0,
      y: 9,
      rows: ['kkkkkkkkkkkkkkkk'],
      colours: { k: '#ff0000' },
      on: 'head',
    }
    const head: Part = { ...ball, group: 'head' }
    const arm: Part = {
      kind: 'tube',
      a: { x: 12, y: 2, z: 9 },
      b: { x: 12, y: 18, z: 9 },
      ra: 2,
      rb: 2,
      mat: 'stem',
    }
    const { pixels } = sculpt(20, 20, [head, arm, face], MATERIALS)
    expect(pixels[9 * 20 + 6]).toBe('#ff0000') // on its head
    expect(pixels[9 * 20 + 12]).not.toBe('#ff0000') // behind its arm
    expect(pixels[9 * 20 + 1]).not.toBe('#ff0000') // not off its head
  })
})
