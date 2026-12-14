import { MONSTERS, type MonsterAction, type MonsterKind } from '@shared/battle'
import {
  flashOf,
  mirrorParts,
  sculpt,
  type Material,
  type Part,
  type Point,
  type Sprite,
  type Vec3,
} from './sculpt'

// The monsters of her battle (shared/battle.ts), my own designs, sculpted (sculpt.ts) from rounded
// parts: a slime of glossy see-through jelly, a stocky mushroom brute with a spotted cap, and a
// horned imp on bat wings. Each is drawn facing right (toward her when they come from the left;
// mirrored, with the light kept where it is, from the right) in each of its actions (MonsterAction),
// as a function of how far through the action it is; tumbling, it turns round and round, its face
// hidden while its back is to us.

/** How many frames each action is sculpted in (walking and idling go round; the rest play once). */
export const FRAMES: Record<MonsterAction, number> = {
  walk: 8,
  idle: 8,
  windup: 6,
  attack: 6,
  recover: 6,
  hurt: 1,
  tumble: 8,
}

/** Each monster's frame (its feet on the bottom row, in the middle): MONSTERS has their sizes. */
const FRAME = MONSTERS

/** Their materials: each a ramp from shadow to light, the shadows cooler and the lights warmer. */
export const MATERIALS: Record<string, Material> = {
  gel: {
    ramp: ['#0b2f33', '#0f4a45', '#16684f', '#258c58', '#43b15f', '#7fd26e', '#c3ef9a'],
    line: '#061c20',
    rim: '#a6f4ff',
    shine: '#ffffff',
    gloss: 26,
    dither: true,
    translucent: 0.9,
  },
  cap: {
    ramp: ['#2d0a1e', '#4e1124', '#7a1a2a', '#a72b2d', '#d24a35', '#ee7a4b', '#ffb37a'],
    line: '#1e0716',
    rim: '#f6b9d6',
    dither: true,
  },
  spot: {
    ramp: ['#7a6b86', '#a99cb0', '#d6ccce', '#f1ebe2', '#fffbf2'],
    line: '#4e1124',
  },
  gill: {
    ramp: ['#2c1824', '#4a2c34', '#6c4640', '#8f6450', '#b08566'],
    line: '#1a0e18',
  },
  stem: {
    ramp: ['#3a2c3a', '#5d4a51', '#856d69', '#ad927f', '#d3b894', '#eedcb4'],
    line: '#221722',
  },
  skin: {
    ramp: ['#170d2c', '#281745', '#3f2566', '#5c3887', '#7f52a8', '#a675c6', '#d0a6e2'],
    line: '#0e0820',
    rim: '#f0a8c8',
  },
  belly: {
    ramp: ['#2c1846', '#4a2a62', '#6d4584', '#9265a2', '#b98cbf', '#dfb6d8'],
    line: '#0e0820',
  },
  wing: {
    ramp: ['#1f0b22', '#361236', '#521b46', '#712757', '#943a69', '#b8577c'],
    line: '#12061a',
    rim: '#ff8f5a',
    translucent: 0.35,
  },
  horn: {
    ramp: ['#3e3226', '#66553e', '#917a56', '#bea77a', '#e4d3a6', '#fff4d4'],
    line: '#1e1810',
    shine: '#ffffff',
    gloss: 18,
  },
  ember: {
    ramp: ['#ff7a1f', '#ffb83a', '#ffe680'],
    line: '#5a1a08',
    glow: true,
  },
}

const ease = (t: number) => t * t * (3 - 2 * t)
const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const span = (t: number, from: number, to: number) => clamp01((t - from) / (to - from))

// ------------------------------------------------------------------------------------- the slime

/** A dark oval, `w` × `h`, as rows of letters: a mouth, with a lighter tongue at its bottom. */
function mouthRows(w: number, h: number): string[] {
  const rows: string[] = []
  for (let y = 0; y < h; y++) {
    let row = ''
    for (let x = 0; x < w; x++) {
      const inside = ((x + 0.5 - w / 2) / (w / 2)) ** 2 + ((y + 0.5 - h / 2) / (h / 2)) ** 2 <= 1
      row += !inside
        ? '.'
        : y >= h - 2 && Math.abs(x + 0.5 - w / 2) < w / 3
          ? 't'
          : y === 0
            ? 'l'
            : 'm'
    }
    rows.push(row)
  }
  return rows
}

/**
 * The slime: a dome of glossy green jelly on a puddle of itself, a darker core and bubbles seen
 * through it, two bright eyes. It hops along (squashing before, stretching up through the hop,
 * squashing as it lands), rears up to spit (stretching tall, its mouth opening), lurches forward as
 * it spits a glob, and wobbles back.
 */
function slime(action: MonsterAction, t: number): Part[] {
  const { width, height } = FRAME.slime
  const ground = height - 1
  let squash = 1 // height against width
  let lift = 0
  let lean = 0
  let mouth = 0
  let angry = false
  let shut = false
  let wobble = 0
  let airborne = 0 // 0 to 1: off the ground, its puddle drawn up under it
  switch (action) {
    case 'walk': {
      // Squash, spring up stretched, land squashed, settle.
      const up = t < 0.2 ? 0 : t < 0.65 ? Math.sin(((t - 0.2) / 0.45) * Math.PI) : 0
      lift = up * 7
      airborne = Math.min(1, up * 2)
      squash =
        t < 0.2
          ? 1 - 0.18 * Math.sin((t / 0.2) * Math.PI)
          : t < 0.65
            ? 1 + 0.16 * up
            : 1 - 0.2 * Math.sin(span(t, 0.65, 1) * Math.PI)
      lean = up * 1.5
      break
    }
    case 'idle':
      wobble = Math.sin(t * Math.PI * 2)
      squash = 1 + 0.05 * wobble
      break
    case 'windup':
      squash = 1 + 0.32 * ease(t)
      lean = -3 * ease(t)
      mouth = span(t, 0.4, 1)
      angry = true
      break
    case 'attack':
      squash = lerp(1.32, 0.78, ease(span(t, 0, 0.35))) + 0.2 * span(t, 0.35, 1)
      lean = lerp(-3, 4, ease(span(t, 0, 0.3))) - 2 * span(t, 0.4, 1)
      mouth = t < 0.5 ? 1 : 1 - span(t, 0.5, 0.9)
      angry = true
      break
    case 'recover':
      wobble = Math.sin(t * Math.PI * 3) * (1 - t)
      squash = 1 + 0.12 * wobble
      lean = 2 * (1 - t)
      break
    case 'hurt':
      squash = 0.82
      lean = -3
      shut = true
      airborne = 1
      break
  }
  const rx = 15.5 / Math.sqrt(squash)
  const ry = 12.5 * Math.sqrt(squash) * squash ** 0.3
  const base = ground - lift
  const cx = width / 2 + lean * 0.5
  const top = { x: cx + lean * 0.5, y: base - ry * 0.9 }
  const parts: Part[] = [
    // The puddle it sits in, and the dome.
    {
      kind: 'ball',
      at: { x: cx, y: base - lerp(3, 4, airborne), z: 0 },
      r: { x: lerp(rx + 2.5, rx - 2, airborne), y: lerp(3.5, 4, airborne), z: 9 },
      mat: 'gel',
      group: 'body',
    },
    {
      kind: 'ball',
      at: { x: top.x, y: top.y, z: 0 },
      r: { x: rx, y: ry, z: 12 },
      mat: 'gel',
      group: 'body',
    },
    // Its core, darker, seen through the jelly; bubbles, lighter.
    {
      kind: 'tint',
      on: 'gel',
      at: { x: top.x - 2, y: top.y + 2 },
      rx: rx * 0.45,
      ry: ry * 0.42,
      shift: -1,
    },
    {
      kind: 'tint',
      on: 'gel',
      at: { x: top.x - 3, y: top.y + 2.5 },
      rx: rx * 0.2,
      ry: ry * 0.2,
      shift: -1,
    },
    { kind: 'tint', on: 'gel', at: { x: top.x - 7, y: top.y + 4 }, rx: 1.4, ry: 1.4, shift: 2 },
    { kind: 'tint', on: 'gel', at: { x: top.x + 3, y: top.y + 6 }, rx: 1, ry: 1, shift: 2 },
    {
      kind: 'tint',
      on: 'gel',
      at: { x: top.x - 4, y: top.y - 4 + wobble },
      rx: 0.9,
      ry: 0.9,
      shift: 2,
    },
  ]
  // Its eyes, toward the way it faces: dark ovals, each with a glint; narrowed when it's angry.
  const eyeY = Math.round(top.y - ry * 0.12)
  const eyeX = Math.round(top.x + rx * 0.12)
  const eye = shut
    ? ['kk.', '.kk', 'kk.']
    : angry
      ? ['kkk.', '.kwk', '.kkk']
      : ['.kk.', 'kwkk', 'kkkk', '.kk.']
  const colours = { k: '#071618', w: '#ffffff', m: '#0a1f22', l: '#062a24', t: '#d2507a' }
  parts.push({ kind: 'pixels', x: eyeX - 2, y: eyeY - 2, rows: eye, colours, on: 'body' })
  parts.push({
    kind: 'pixels',
    x: eyeX + 5,
    y: eyeY - 2,
    rows: shut ? ['.kk', 'kk.', '.kk'] : eye,
    colours,
    on: 'body',
  })
  if (angry && !shut) {
    // Brows, slanting down toward the middle.
    parts.push({
      kind: 'pixels',
      x: eyeX - 2,
      y: eyeY - 4,
      rows: ['kk..', '..kk'],
      colours,
      on: 'body',
    })
    parts.push({
      kind: 'pixels',
      x: eyeX + 5,
      y: eyeY - 4,
      rows: ['..kk', 'kk..'],
      colours,
      on: 'body',
    })
  }
  if (mouth > 0.05) {
    const w = Math.round(3 + 4 * mouth)
    const h = Math.round(2 + 4 * mouth)
    parts.push({
      kind: 'pixels',
      x: eyeX + 4 - w / 2,
      y: eyeY + 3,
      rows: mouthRows(w, h),
      colours,
      on: 'body',
    })
  } else if (!shut) {
    parts.push({
      kind: 'pixels',
      x: eyeX + 2,
      y: eyeY + 4,
      rows: ['m...m', '.mmm.'],
      colours,
      on: 'body',
    })
  }
  return parts
}

// ------------------------------------------------------------------------------ the mushroom brute

/** The spots on its cap, from the middle of the cap (fractions of its radii). */
const SPOTS: readonly [number, number, number][] = [
  [-0.55, -0.35, 0.18],
  [-0.12, -0.72, 0.15],
  [0.32, -0.42, 0.2],
  [0.72, -0.18, 0.13],
  [-0.84, -0.06, 0.1],
  [0.08, -0.15, 0.1],
]

/** Where an elbow goes, between a shoulder and a hand, for arm bones `upper` and `lower` long. */
function elbow(shoulder: Point, hand: Point, upper: number, lower: number, bend: 1 | -1): Point {
  const dx = hand.x - shoulder.x
  const dy = hand.y - shoulder.y
  const d = Math.min(upper + lower - 0.01, Math.hypot(dx, dy) || 0.01)
  const along = (upper * upper - lower * lower + d * d) / (2 * d)
  const out = Math.sqrt(Math.max(0, upper * upper - along * along))
  const ux = dx / (Math.hypot(dx, dy) || 1)
  const uy = dy / (Math.hypot(dx, dy) || 1)
  return {
    x: shoulder.x + ux * along - uy * out * bend,
    y: shoulder.y + uy * along + ux * out * bend,
  }
}

/** A limb from `a` through a joint to `b`: two tubes, thick to thin, and the joint between. */
function limb(
  parts: Part[],
  a: Vec3,
  joint: Point,
  b: Vec3,
  r: [number, number, number],
  mat: string,
  group?: string,
): void {
  const mid = { ...joint, z: (a.z + b.z) / 2 }
  const g = group === undefined ? {} : { group }
  parts.push({ kind: 'tube', a, b: mid, ra: r[0], rb: r[1], mat, ...g })
  parts.push({ kind: 'tube', a: mid, b, ra: r[1], rb: r[2], mat, ...g })
}

/**
 * The mushroom brute: a red cap spotted with cream over dark gills, a stout cream stem for a body,
 * long heavy arms and stubby legs, and a cross face with little tusks in the shadow of its cap. It
 * waddles along (legs in turn, arms swinging, its body bobbing and its cap wobbling); to attack it
 * crouches with its fists swung back, springs up with them raised, and comes down pounding them
 * into the ground in front of it, its cap squashing with the blow; then it straightens up.
 */
function toadstool(action: MonsterAction, t: number): Part[] {
  const { width, height } = FRAME.toadstool
  const ground = height - 1
  let lean = 0 // the body toward (+) or away from (-) the way it faces
  let bob = 0 // the body down (+, its legs bending) or up (-)
  let lift = 0 // off the ground altogether, jumping
  let step = 0 // -1 to 1: which leg is forward
  let capTilt = 0
  let capSquash = 0
  let shut = false
  let roar = false
  // Its hands, from the shoulder: as they hang (swinging), swung back, raised, pounding the ground
  // (where, across, from its middle), or flung up as it's hit; one pose to the next.
  type Reach = 'hang' | 'back' | 'raised' | 'pound' | 'flung'
  let reach: [Reach, Reach, number] = ['hang', 'hang', 0]
  let swing = 0
  switch (action) {
    case 'walk':
      step = Math.sin(t * Math.PI * 2)
      bob = Math.abs(Math.sin(t * Math.PI * 2)) * 1.2 - 0.6
      capTilt = Math.sin(t * Math.PI * 2) * 0.04
      swing = step
      break
    case 'idle':
      bob = Math.sin(t * Math.PI * 2) * 0.6
      capTilt = Math.sin(t * Math.PI * 2) * 0.02
      swing = Math.sin(t * Math.PI * 2) * 0.15
      break
    case 'windup': {
      const crouch = ease(span(t, 0, 0.5))
      const spring = ease(span(t, 0.6, 1))
      bob = 3.5 * crouch * (1 - spring) - spring
      lift = 7 * spring
      capSquash = 1.6 * crouch * (1 - spring) - 1.2 * spring
      lean = -3 * crouch * (1 - spring) + spring
      capTilt = -0.06 * crouch - 0.1 * spring
      reach = spring > 0 ? ['back', 'raised', spring] : ['hang', 'back', crouch]
      roar = t > 0.3
      break
    }
    case 'attack': {
      const fall = span(t, 0, MONSTERS.toadstool.strike)
      const after = span(t, MONSTERS.toadstool.strike, 0.8)
      lift = 7 * (1 - fall * fall)
      lean = lerp(1, 5, ease(fall)) - 2 * after
      bob = fall < 1 ? -1 : 3 * (1 - after) * (1 - after)
      capTilt = lerp(-0.16, 0.1, ease(fall)) - 0.06 * after
      // The blow squashes its cap flat, and it springs back a little past.
      capSquash = fall < 1 ? -1.2 : 3.5 * Math.cos(after * Math.PI * 1.4) * (1 - after)
      reach = ['raised', 'pound', ease(fall)]
      roar = true
      break
    }
    case 'recover':
      lean = lerp(3, 0, ease(t))
      capTilt = lerp(0.04, 0, ease(t))
      reach = ['pound', 'hang', ease(t)]
      break
    case 'hurt':
      lean = -5
      capTilt = -0.24
      reach = ['flung', 'flung', 1]
      shut = true
      break
  }
  const cx = width / 2 - 2
  const body = { x: cx + lean * 0.6, y: ground - 15 + bob - lift }
  const hip = { x: cx + lean * 0.3, y: ground - 8 + bob * 0.6 - lift }
  const capAt = { x: cx + lean, y: body.y - 12 + capSquash * 0.5 }
  const capR = { x: 17 + capSquash * 0.8, y: 12.5 - capSquash, z: 13 }
  const parts: Part[] = []
  // Legs, the far one behind: stubby, a dark clog of a foot.
  const leg = (side: number, z: number) => {
    const forward = step * side * 2.5
    const raised = Math.max(0, step * side) * 2
    const top = { x: hip.x + side * 3.5, y: hip.y, z }
    const foot = { x: top.x + forward + 0.5, y: ground - 2.5 - raised - lift, z }
    parts.push({ kind: 'tube', a: top, b: foot, ra: 3.8, rb: 3.2, mat: 'stem' })
    parts.push({
      kind: 'ball',
      at: { x: foot.x + 1.5, y: foot.y + 0.5, z: z + 1 },
      r: { x: 4.4, y: 2.6, z: 3.5 },
      mat: 'gill',
    })
  }
  // Arms, long and heavy, from its shoulders at either side (the near one at the back of its body
  // as it faces, the far one at the front): upper arm, forearm and a big fist.
  const arm = (side: 1 | -1, z: number) => {
    const shoulder = {
      x: body.x + (side > 0 ? 6 : -6.5) + lean * 0.6,
      y: body.y - 4.5 + Math.max(0, lean) * 0.3,
      z,
    }
    const at = (pose: Reach): Point => {
      switch (pose) {
        case 'hang':
          return { x: shoulder.x + side * 3.5 - swing * side * 3.5, y: ground - 7 - lift }
        case 'back':
          return { x: shoulder.x - 8, y: shoulder.y + 9 }
        case 'raised':
          return { x: shoulder.x + side * 11, y: shoulder.y - 7 }
        case 'pound':
          return { x: shoulder.x + 9, y: ground - 3.5 - lift }
        case 'flung':
          return { x: shoulder.x + side * 9, y: shoulder.y - 1.5 }
      }
    }
    const [from, to, k] = reach
    const a = at(from)
    const b = at(to)
    const hand = { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) }
    const joint = elbow(shoulder, hand, 7, 7, from === 'raised' || to === 'raised' ? side : 1)
    limb(parts, shoulder, joint, { ...hand, z: z + 1 }, [2.7, 2.2, 2.5], 'stem')
    parts.push({
      kind: 'ball',
      at: { ...hand, z: z + 1.5 },
      r: { x: 4.3, y: 4, z: 4 },
      mat: 'gill',
    })
  }
  leg(-1, -3)
  arm(1, -6)
  leg(1, 3)
  // The body, its top in the shadow of the cap.
  parts.push({
    kind: 'ball',
    at: { x: body.x, y: body.y, z: 0 },
    r: { x: 10, y: 11, z: 9 },
    mat: 'stem',
    group: 'body',
  })
  parts.push({
    kind: 'tint',
    on: 'stem',
    at: { x: capAt.x, y: capAt.y + 4 },
    rx: capR.x * 0.7,
    ry: 3.5,
    shift: -2,
  })
  // The gills under the cap, and the cap, spotted.
  parts.push({
    kind: 'ball',
    at: { x: capAt.x, y: capAt.y + 1, z: 0 },
    r: { x: capR.x - 2, y: 3.5, z: 11 },
    turn: capTilt,
    mat: 'gill',
  })
  parts.push({
    kind: 'ball',
    at: { x: capAt.x, y: capAt.y, z: 2 },
    r: capR,
    turn: capTilt,
    cut: capAt.y + 1.5,
    mat: 'cap',
  })
  for (const [sx, sy, sr] of SPOTS) {
    const c = Math.cos(capTilt)
    const s = Math.sin(capTilt)
    const ox = sx * capR.x
    const oy = sy * capR.y
    parts.push({
      kind: 'spot',
      on: 'cap',
      at: { x: capAt.x + ox * c - oy * s, y: capAt.y + ox * s + oy * c },
      rx: sr * capR.x,
      ry: sr * capR.x * 0.8,
      mat: 'spot',
    })
  }
  arm(-1, 7)
  // Its face, on the front of its body in the shadow of the cap (and hidden by an arm in front):
  // eyes that glow under cross brows, and a scowl with two little tusks; roaring, its mouth opens.
  const colours = { k: '#1a0e16', y: '#fff1b0', o: '#ff8a3a', m: '#4a1420', t: '#f3e6c8' }
  const fx = Math.round(body.x)
  const fy = Math.round(body.y - 7)
  parts.push({
    kind: 'pixels',
    x: fx,
    y: fy,
    rows: shut
      ? ['........', '.kk...k.', '...k.k..']
      : ['kk....kk', '.kkk.kk.', '.kyy.ky.', '..oo..o.'],
    colours,
    on: 'body',
  })
  parts.push({
    kind: 'pixels',
    x: fx + 1,
    y: fy + 5,
    rows: roar
      ? ['.kkkk.', 'ktmmtk', 'kmmmmk', '.kkkk.']
      : shut
        ? ['..kk..', '.k..k.']
        : ['.t..t.', '.kkkk.'],
    colours,
    on: 'body',
  })
  return parts
}

// -------------------------------------------------------------------------------------- the imp

/**
 * The imp: a little purple devil with curling pale horns and a pointed ear, glowing eyes and a
 * toothy grin on a snub snout, a round lighter belly, an arrow-tipped tail, and bat wings it beats
 * as it flies. It flies along beating its wings, raises its hands over its head to call up a ball
 * of fire between them, hurls it, and flutters back.
 */
function imp(action: MonsterAction, t: number): Part[] {
  const { width } = FRAME.imp
  let flap = Math.sin(t * Math.PI * 2) // -1 down, 1 up
  let bob = -flap * 1.4
  let lean = 0
  let hands = 0 // 0 at its sides, 1 up over its head, 2 thrown forward
  let lower = 0 // 0 to 1: its hands from thrown forward straight back down to its sides
  let shut = false
  let grin = true
  let legs = 0 // 0 dangling, 1 kicked back (as it's hit)
  switch (action) {
    case 'walk':
      flap = Math.sin(t * Math.PI * 4)
      bob = -flap * 1.4
      lean = 0.12
      break
    case 'idle':
      break
    case 'windup':
      hands = ease(span(t, 0, 0.5))
      lean = -0.14 * ease(t)
      flap = Math.sin(t * Math.PI * 4) * 0.8
      bob = -flap
      break
    case 'attack':
      hands = 1 + ease(span(t, 0, 0.3))
      lean = lerp(-0.14, 0.22, ease(span(t, 0, 0.3)))
      flap = Math.sin(t * Math.PI * 4)
      bob = -flap
      break
    case 'recover':
      hands = 2
      lower = ease(t)
      lean = 0.22 * (1 - t)
      break
    case 'hurt':
      shut = true
      grin = false
      flap = -0.6
      lean = -0.3
      bob = 0
      legs = 1
      break
  }
  const torso = { x: width / 2 + 3, y: 29 + bob }
  // Turned about its middle by `lean` (forward, toward the way it faces, is positive).
  const tilt = (p: Point, z = 0): Vec3 => {
    const dx = p.x - torso.x
    const dy = p.y - torso.y
    const c = Math.cos(lean)
    const s = Math.sin(lean)
    return { x: torso.x + dx * c - dy * s, y: torso.y + dx * s + dy * c, z }
  }
  const parts: Part[] = []
  // A wing, behind it: skin stretched between finger bones from the wrist, beating about the
  // shoulder; the far one higher and turned away from the light.
  const wing = (z: number, raised: number, far: boolean) => {
    const shoulder = tilt({ x: torso.x - 2.5, y: torso.y - 5 })
    const angle = raised - flap * 0.6
    const fold = 0.8 + 0.2 * flap
    const at = (dx: number, dy: number): Point => {
      const c = Math.cos(angle)
      const s = Math.sin(angle)
      return { x: shoulder.x + dx * fold * c - dy * s, y: shoulder.y + dx * fold * s + dy * c }
    }
    const wrist = at(-10, -9)
    const tips = [at(-23, -12), at(-22, 0), at(-15, 6)]
    const dips = [at(-17, -4), at(-15, 3), at(-8, 6)]
    const root = at(-1, 5)
    const tone = far ? { x: 0.35, y: -0.1, z: 0.7 } : { x: -0.2, y: -0.25, z: 0.95 }
    const group = far ? 'far wing' : 'near wing'
    const panels: Point[][] = [
      [wrist, tips[0]!, dips[0]!, tips[1]!],
      [wrist, tips[1]!, dips[1]!, tips[2]!],
      [wrist, tips[2]!, dips[2]!, root, shoulder],
    ]
    panels.forEach((points, i) =>
      parts.push({
        kind: 'plate',
        points,
        z: z - i * 0.1,
        normal: { x: tone.x + (i - 1) * 0.18, y: tone.y, z: tone.z },
        bend: 0.03,
        mat: 'wing',
        group,
      }),
    )
    // Its bones: the arm to the wrist, and a finger out to each point.
    parts.push({
      kind: 'tube',
      a: { ...shoulder, z: z + 0.5 },
      b: { ...wrist, z: z + 0.5 },
      ra: 1.5,
      rb: 1,
      mat: 'skin',
      group,
    })
    for (const tip of tips) {
      parts.push({
        kind: 'tube',
        a: { ...wrist, z: z + 0.4 },
        b: { ...tip, z: z + 0.4 },
        ra: 0.8,
        rb: 0.4,
        mat: 'skin',
        group,
      })
    }
  }
  wing(-10, -0.15, true)
  wing(-6, 0.15, false)
  // Tail, curling down behind, an arrowhead at its end.
  const tailRoot = tilt({ x: torso.x - 3.5, y: torso.y + 5 }, -3)
  const sway = Math.sin(t * Math.PI * 2 + 1) * 2
  const tail: Vec3[] = [
    tailRoot,
    { x: tailRoot.x - 5, y: tailRoot.y + 6, z: -3 },
    { x: tailRoot.x - 11, y: tailRoot.y + 7 + sway, z: -3 },
    { x: tailRoot.x - 15, y: tailRoot.y + 2 + sway, z: -3 },
  ]
  for (let i = 0; i < tail.length - 1; i++) {
    parts.push({
      kind: 'tube',
      a: tail[i]!,
      b: tail[i + 1]!,
      ra: 1.7 - i * 0.3,
      rb: 1.4 - i * 0.3,
      mat: 'skin',
    })
  }
  const end = tail[tail.length - 1]!
  parts.push({
    kind: 'plate',
    points: [
      { x: end.x - 4, y: end.y - 4 },
      { x: end.x + 2, y: end.y - 1 },
      { x: end.x - 2, y: end.y + 3 },
      { x: end.x - 1.5, y: end.y - 0.5 },
    ],
    z: -2,
    normal: { x: -0.3, y: -0.5, z: 0.8 },
    mat: 'skin',
  })
  // Legs, dangling as it flies: thigh, knee forward, shin, a pointed foot.
  for (const side of [-1, 1]) {
    const z = side * 2.5
    const hip = tilt({ x: torso.x + side * 1.5 + 0.5, y: torso.y + 5 }, z)
    const knee = tilt({ x: torso.x + side * 1.5 + lerp(4, -1, legs), y: torso.y + 8.5 }, z)
    const foot = tilt({ x: torso.x + side * 1.5 + lerp(2.5, -4.5, legs), y: torso.y + 12.5 }, z)
    limb(parts, hip, knee, foot, [2.6, 1.9, 1.3], 'skin')
    parts.push({
      kind: 'tube',
      a: foot,
      b: { x: foot.x + 2.5, y: foot.y + 1, z },
      ra: 1.3,
      rb: 0.5,
      mat: 'skin',
    })
  }
  // Its body: a chest over a round belly, the belly lighter in front.
  parts.push({
    kind: 'ball',
    at: tilt({ x: torso.x + 0.5, y: torso.y - 2.5 }),
    r: { x: 4.8, y: 4.6, z: 4.4 },
    turn: lean,
    mat: 'skin',
    group: 'torso',
  })
  parts.push({
    kind: 'ball',
    at: tilt({ x: torso.x + 0.8, y: torso.y + 2 }),
    r: { x: 5.4, y: 5, z: 5 },
    mat: 'skin',
    group: 'torso',
  })
  parts.push({
    kind: 'ball',
    at: tilt({ x: torso.x + 1.8, y: torso.y + 0.8 }, 1.6),
    r: { x: 3.4, y: 5.2, z: 3.4 },
    mat: 'belly',
    group: 'torso',
  })
  // A neck, and its head on it: a snub snout toward the way it faces, a pointed ear behind, and two
  // horns curling up.
  const head = tilt({ x: torso.x + 3, y: torso.y - 13 })
  parts.push({
    kind: 'tube',
    a: tilt({ x: torso.x + 1, y: torso.y - 5 }),
    b: tilt({ x: torso.x + 2, y: torso.y - 9 }),
    ra: 2.4,
    rb: 2.2,
    mat: 'skin',
    group: 'torso',
  })
  const horn = (points: Point[], z: number, radii: number[]) => {
    for (let i = 0; i < points.length - 1; i++) {
      parts.push({
        kind: 'tube',
        a: { x: head.x + points[i]!.x, y: head.y + points[i]!.y, z },
        b: { x: head.x + points[i + 1]!.x, y: head.y + points[i + 1]!.y, z },
        ra: radii[i]!,
        rb: radii[i + 1]!,
        mat: 'horn',
      })
    }
  }
  horn(
    [
      { x: 2.5, y: -3.5 },
      { x: 4.5, y: -7.5 },
      { x: 4, y: -10.5 },
    ],
    -2,
    [1.7, 1, 0.3],
  )
  parts.push({
    kind: 'tube',
    a: { x: head.x - 3.5, y: head.y + 0.5, z: -1 },
    b: { x: head.x - 10, y: head.y - 3, z: -1 },
    ra: 2.3,
    rb: 0.4,
    mat: 'skin',
  })
  parts.push({
    kind: 'ball',
    at: { ...head, z: 1 },
    r: { x: 6.4, y: 5.9, z: 6 },
    turn: lean,
    mat: 'skin',
    group: 'head',
  })
  parts.push({
    kind: 'ball',
    at: { x: head.x + 4.6, y: head.y + 2, z: 2.5 },
    r: { x: 2.8, y: 2.2, z: 2.6 },
    mat: 'skin',
    group: 'head',
  })
  horn(
    [
      { x: -1.5, y: -3.8 },
      { x: -3.5, y: -8.5 },
      { x: -2.5, y: -12 },
    ],
    3,
    [2, 1.2, 0.3],
  )
  // Arms: at its sides, up over its head, or thrown forward; upper arm, forearm and a clawed hand.
  for (const [side, z] of [
    [1, -4],
    [-1, 6],
  ] as const) {
    const shoulder = tilt({ x: torso.x + (side > 0 ? 3.5 : -3), y: torso.y - 5 }, z)
    const down = { x: shoulder.x + (side > 0 ? 2.5 : -1.5), y: shoulder.y + 9 }
    const up = { x: head.x + (side > 0 ? 6 : -8), y: 10.5 }
    const forward = { x: shoulder.x + 11, y: shoulder.y + 1 }
    const thrown =
      hands <= 1
        ? { x: lerp(down.x, up.x, hands), y: lerp(down.y, up.y, hands) }
        : { x: lerp(up.x, forward.x, hands - 1), y: lerp(up.y, forward.y, hands - 1) }
    const hand = { x: lerp(thrown.x, down.x, lower), y: lerp(thrown.y, down.y, lower) }
    // Elbows back as they hang, out to the side with its hands up, down with them thrown forward.
    const joint = elbow(shoulder, hand, 7, 7, hands > 0.5 && hands < 1.5 ? side : 1)
    limb(parts, shoulder, joint, { ...hand, z }, [2.1, 1.7, 1.5], 'skin')
    parts.push({
      kind: 'ball',
      at: { ...hand, z: z + 0.5 },
      r: { x: 2.3, y: 2.2, z: 2.2 },
      mat: 'skin',
    })
  }
  // Its face, on the front of its head (and hidden by a hand in front): eyes that glow under a
  // scowl (shut when it's hurt) and a toothy grin along its snout.
  const colours = { y: '#fff27a', o: '#ff8a2a', k: '#120818', w: '#fff8ea', m: '#3a0f2a' }
  const fx = Math.round(head.x - 1)
  const fy = Math.round(head.y - 3)
  parts.push({
    kind: 'pixels',
    x: fx,
    y: fy,
    rows: shut ? ['.......', '.kkk.kk', '.......'] : ['kk...kk', '.kkk.kk', '.kyy.ky', '..oo..o'],
    colours,
    on: 'head',
  })
  parts.push({
    kind: 'pixels',
    x: fx + 2,
    y: fy + 5,
    rows: grin ? ['k.....k', '.kwkwkw', '..kkkk.'] : ['...kk..', '..k..k.', '...kk..'],
    colours,
    on: 'head',
  })
  return parts
}

const RIGS: Record<MonsterKind, (action: MonsterAction, t: number) => Part[]> = {
  slime,
  toadstool,
  imp,
}

/**
 * Parts turned `yaw` radians about the frame's middle (a vertical axis): squeezed across as they
 * turn side on, and what was in front behind once they're past side on. What's painted on the
 * front (its face: the pixels laid on top, and marks with `front`) only shows while it faces us.
 */
export function turnParts(parts: readonly Part[], width: number, yaw: number): Part[] {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const mid = width / 2
  const x = (p: { x: number }, z: number) => mid + (p.x - mid) * c + z * s
  const z = (p: { x: number }, depth: number) => -(p.x - mid) * s + depth * c
  const facing = c > 0.35
  const out: Part[] = []
  for (const part of parts) {
    switch (part.kind) {
      case 'ball':
        out.push({
          ...part,
          at: { x: x(part.at, part.at.z), y: part.at.y, z: z(part.at, part.at.z) },
          r: {
            x: Math.max(0.6, Math.hypot(part.r.x * c, part.r.z * s)),
            y: part.r.y,
            z: Math.max(0.6, Math.hypot(part.r.x * s, part.r.z * c)),
          },
          turn: (part.turn ?? 0) * c,
        })
        break
      case 'tube':
        out.push({
          ...part,
          a: { x: x(part.a, part.a.z), y: part.a.y, z: z(part.a, part.a.z) },
          b: { x: x(part.b, part.b.z), y: part.b.y, z: z(part.b, part.b.z) },
        })
        break
      case 'plate': {
        const n = part.normal ?? { x: 0, y: 0, z: 1 }
        const centre = part.points.reduce((sum, p) => sum + p.x, 0) / part.points.length
        out.push({
          ...part,
          points: part.points.map((p) => ({ x: x(p, part.z), y: p.y })),
          z: z({ x: centre }, part.z),
          // Seen from behind, its other face, turned the other way.
          normal: { x: n.x * c + n.z * s, y: n.y, z: Math.abs(-n.x * s + n.z * c) },
        })
        break
      }
      case 'spot':
      case 'tint':
        if (part.front && !facing) break
        out.push({ ...part, at: { x: x(part.at, 0), y: part.at.y } })
        break
      case 'pixels':
        if (!facing) break
        out.push({ ...part, x: Math.round(mid + (part.x - mid) * c) })
        break
    }
  }
  return out
}

/** A monster's parts at a moment of an action (`t` from 0 to 1 through it), facing `way`. */
export function monsterParts(
  kind: MonsterKind,
  action: MonsterAction,
  t: number,
  way: 'left' | 'right',
): Part[] {
  const { width } = FRAME[kind]
  const parts =
    action === 'tumble'
      ? turnParts(RIGS[kind]('hurt', 0), width, t * Math.PI * 2)
      : RIGS[kind](action, t)
  return way === 'right' ? parts : mirrorParts(parts, width)
}

/** A monster's frames for each action, facing `way`: sculpted once, as a battle starts. */
export function monsterFrames(
  kind: MonsterKind,
  way: 'left' | 'right',
): Record<MonsterAction, Sprite[]> {
  const { width, height } = FRAME[kind]
  const frames = {} as Record<MonsterAction, Sprite[]>
  for (const action of Object.keys(FRAMES) as MonsterAction[]) {
    const count = FRAMES[action]
    frames[action] = Array.from({ length: count }, (_, i) =>
      sculpt(
        width,
        height,
        monsterParts(kind, action, count === 1 ? 0 : i / count, way),
        MATERIALS,
      ),
    )
  }
  return frames
}

/** The slime's glob of itself in flight: a ball of its jelly, wobbling (frames round and round). */
export function globFrames(): Sprite[] {
  return [0, 1, 2, 3].map((i) => {
    const wobble = Math.sin((i / 4) * Math.PI * 2)
    return sculpt(
      17,
      17,
      [
        {
          kind: 'ball',
          at: { x: 8.5, y: 8.5, z: 0 },
          r: { x: 6 + wobble * 0.8, y: 6 - wobble * 0.8, z: 6 },
          mat: 'gel',
        },
        { kind: 'tint', on: 'gel', at: { x: 7.5, y: 9.5 }, rx: 2.5, ry: 2.5, shift: -1 },
      ],
      MATERIALS,
    )
  })
}

/** A sprite flashed white (as a monster's hit). */
export const flash = (sprite: Sprite): Sprite => flashOf(sprite, '#fff4f0')
