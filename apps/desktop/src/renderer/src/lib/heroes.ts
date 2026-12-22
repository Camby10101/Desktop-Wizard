import { VISION } from '@shared/character'
import { sculpt, type Material, type Part, type Sprite, type Vec3 } from './battle/sculpt'
import { plot, twinkle, type Painter } from './pixels'

// The heroes of her `vision` habit: a gacha-style hero comes down a column of light to her, a
// different one at random each time, drawn full length in a game's proportions (about five heads
// tall, long in the leg), not as a chibi. Six of my own (not any game's characters), each with an
// element, an outfit of their own and something in hand: Rinka the fire duelist, Yukine the frost
// mage, Momo the bubble idol, Kaito the storm runner, Ciel the cat-eared tinkerer and Lumi the
// star priestess. Each is sculpted (battle/sculpt.ts) from rounded parts, lit from the upper left,
// in a few poses: at rest, blinking, and waving (two frames, and a happy one, eyes shut). As they
// land, a little summoning: a burst of sparkles and five stars over their head, one at a time.

/** Each hero's frame (pixels): their feet on the bottom row, in the middle. */
export const HERO_SIZE = { width: 49, height: 96 } as const

export const HERO_POSES = ['rest', 'blink', 'wave', 'wave2', 'happy'] as const
export type HeroPose = (typeof HERO_POSES)[number]

export interface Hero {
  id: string
  name: string
  /** Their element's light (#rrggbb), for the column they come down and their sparkles. */
  light: string
}

type Pose = { blink: boolean; wave: 0 | 1 | 2; happy: boolean }
const POSES: Record<HeroPose, Pose> = {
  rest: { blink: false, wave: 0, happy: false },
  blink: { blink: true, wave: 0, happy: false },
  wave: { blink: false, wave: 1, happy: false },
  wave2: { blink: false, wave: 2, happy: false },
  happy: { blink: true, wave: 1, happy: true },
}

const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z })
const W = HERO_SIZE.width
/** Their middle, across: a column of pixels of its own, so what's in the middle is one pixel. */
const MID = W / 2
/** Mirrors an x across their middle. */
const flip = (x: number) => W - x
/** How far down a leg `y` is, 0 at the hip to 1 at the ankle (for a leg's bands). */
const down = (y: number) => (y - 46.6) / (88.4 - 46.6)

// ------------------------------------------------------------------------------------ materials

/** What every hero shares: skin, and what glows white-hot. */
const COMMON: Record<string, Material> = {
  skin: {
    ramp: ['#b86a64', '#d88a7a', '#efaa90', '#f9c4a8', '#fdd6be', '#ffe6d4'],
    line: '#6a3438',
  },
  spark: { ramp: ['#fff4c0', '#ffffff'], line: '#c89a30', glow: true },
}

const LASH = '#2a1428'
const MOUTH = '#9a3444'
const TONGUE = '#e2707a'
const BLUSH = '#f8b0a4'
const NOSE = '#eaa48c'

/** A look: a hero's colours and what makes them who they are. */
interface Look extends Hero {
  /** Their eyes' colours, dark to bright, and the pupil. */
  eyes: { dark: string; iris: string; bright: string; pupil: string }
  materials: Record<string, Material>
  /** Everything of their own (hair, clothes, what they hold), in a pose. */
  parts: (pose: Pose) => Part[]
}

// --------------------------------------------------------------------------------- shared parts

type Joint = readonly [at: Vec3, r: number]
type Band = readonly [until: number, mat: string]

/**
 * A limb through its joints (each a point and how thick it is there), in bands of material, such
 * as a sleeve and its cuff, or a stocking and a boot: each band to a fraction of the way along it
 * (0 to 1). Its parts make one group, so the bands and joints meet with no line between them.
 */
function limb(joints: readonly Joint[], bands: readonly Band[], group: string): Part[] {
  const lengths = joints.slice(1).map(([b], i) => {
    const [a] = joints[i]!
    return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
  })
  const total = lengths.reduce((sum, length) => sum + length, 0)
  const marks = [0]
  for (const length of lengths) marks.push(marks.at(-1)! + length / total)
  const at = (f: number): Joint => {
    let i = 0
    while (i < lengths.length - 1 && f > marks[i + 1]!) i++
    const t = (f - marks[i]!) / (marks[i + 1]! - marks[i]! || 1)
    const [a, ra] = joints[i]!
    const [b, rb] = joints[i + 1]!
    return [
      v(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t),
      ra + (rb - ra) * t,
    ]
  }
  const parts: Part[] = []
  let from = 0
  for (const [until, mat] of bands) {
    const cuts = [from, ...marks.filter((m) => m > from && m < until), until]
    for (let i = 0; i + 1 < cuts.length; i++) {
      const [a, ra] = at(cuts[i]!)
      const [b, rb] = at(cuts[i + 1]!)
      parts.push({ kind: 'tube', a, b, ra, rb, mat, group })
    }
    from = until
  }
  return parts
}

/** What a hero wears on their arms, legs and hips (the rest is their own parts). */
interface Outfit {
  /** Broader in the shoulder and narrower in the hip. */
  boy?: boolean
  /** The arms' bands, shoulder to wrist, and the hands' (skin, or gloves). */
  arms: readonly Band[]
  hands?: string
  /** Sleeves that widen to the wrist (a robe's), or rolled up to the elbow. */
  bell?: boolean
  rolled?: boolean
  /** The legs' bands, hip to ankle (see `down`), and the feet's (shoes or boots). */
  legs: readonly Band[]
  feet: string
  /** A skirt (material 'skirt') from the waist to `hem`, flaring out; without, shorts or trousers. */
  skirt?: { hem: number; flare?: number; pleats?: boolean }
}

/**
 * Their arms' joints: shoulder, elbow and wrist. The left holds whatever they hold, a little out
 * from their side; the right hangs at their side, or is up and waving.
 */
function arm(boy: boolean, wave: Pose['wave'], right: boolean): Joint[] {
  if (!right)
    return boy
      ? [
          [v(17.4, 29.8, -1.2), 2.2],
          [v(14.2, 39.2, 1.2), 1.8],
          [v(12.2, 47.6, 3.4), 1.45],
        ]
      : [
          [v(18.4, 29.6, -1.2), 2],
          [v(15.2, 38.8, 1.2), 1.65],
          [v(13.2, 47, 3.4), 1.3],
        ]
  if (wave) {
    const out = wave === 2 ? 1.8 : 0
    return boy
      ? [
          [v(31.6, 29.8, -1.2), 2.2],
          [v(38.6, 36.8, 0.6), 1.8],
          [v(39.6 + out, 28 + out * 0.4, 1.6), 1.45],
        ]
      : [
          [v(30.6, 29.6, -1.2), 2],
          [v(37.4, 36.4, 0.6), 1.65],
          [v(38.4 + out, 27.6 + out * 0.4, 1.6), 1.3],
        ]
  }
  return boy
    ? [
        [v(31.6, 29.8, -1.2), 2.2],
        [v(33.8, 39.6, 1.2), 1.8],
        [v(34.6, 48.6, 3.4), 1.45],
      ]
    : [
        [v(30.6, 29.6, -1.2), 2],
        [v(32.6, 39.2, 1.2), 1.65],
        [v(33.2, 48, 3.4), 1.3],
      ]
}

/**
 * The figure: neck, torso and hips; arms (the right one waving), hands; legs and feet; and a
 * skirt. Materials: 'top' (the torso), 'hips' (under a skirt, or the shorts), 'skirt', and what
 * the outfit names.
 */
function figure(pose: Pose, o: Outfit): Part[] {
  const boy = !!o.boy
  const parts: Part[] = [
    {
      kind: 'tube',
      a: v(MID, 21, -2.4),
      b: v(MID, 27.6, -2),
      ra: 1.8,
      rb: 2.1,
      mat: 'skin',
      group: 'neck',
    },
    {
      kind: 'tube',
      a: v(MID, 29.8, -1.6),
      b: v(MID, 40, -1.6),
      ra: boy ? 6.6 : 5.6,
      rb: boy ? 5.2 : 4.1,
      mat: 'top',
      group: 'torso',
    },
    {
      kind: 'ball',
      at: v(MID, 32.6, -0.6),
      r: boy ? v(6.2, 3.2, 4.4) : v(5.4, 3.4, 4.4),
      mat: 'top',
      group: 'torso',
    },
    {
      kind: 'ball',
      at: v(MID, 44.6, -1.6),
      r: boy ? v(5.3, 3.8, 4) : v(5.9, 3.9, 4.3),
      mat: o.skirt ? 'hips' : o.legs[0]![1],
      group: 'hips',
    },
  ]
  for (const right of [false, true]) {
    const joints = arm(boy, right ? pose.wave : 0, right)
    const shoulder = v(right ? flip(boy ? 17.5 : 18.6) : boy ? 17.5 : 18.6, 29.8, -1.6)
    const [elbow, re] = joints[1]!
    const [wrist, rw] = joints[2]!
    parts.push({
      kind: 'ball',
      at: shoulder,
      r: v(2.7, 2.5, 2.5),
      mat: o.arms[0]![1],
      group: 'torso',
    })
    parts.push(...limb(joints, o.arms, right ? 'armR' : 'armL'))
    if (o.rolled) {
      const roll = v(
        elbow.x + (wrist.x - elbow.x) * 0.16,
        elbow.y + (wrist.y - elbow.y) * 0.16,
        elbow.z + 0.4,
      )
      parts.push({
        kind: 'tube',
        a: elbow,
        b: roll,
        ra: re + 0.7,
        rb: re + 0.6,
        mat: o.arms[0]![1],
        group: right ? 'armR' : 'armL',
      })
    }
    if (o.bell) {
      const cuff = v(
        elbow.x + (wrist.x - elbow.x) * 0.92,
        elbow.y + (wrist.y - elbow.y) * 0.92,
        wrist.z + 0.6,
      )
      parts.push({
        kind: 'tube',
        a: elbow,
        b: cuff,
        ra: re + 0.3,
        rb: rw + 1.9,
        mat: o.arms.at(-1)![1],
        group: right ? 'armR' : 'armL',
      })
    }
    // The hand: up by their head, open, when waving; otherwise at their side.
    const up = right && pose.wave
    const dir = up ? -1 : 1
    parts.push({
      kind: 'ball',
      at: v(wrist.x + (up ? 0.2 : -0.2), wrist.y + dir * 1.9, wrist.z + 0.4),
      r: boy ? v(1.7, 2.2, 1.5) : v(1.5, 2, 1.4),
      mat: o.hands ?? 'skin',
      group: right ? 'armR' : 'armL',
    })
  }
  for (const right of [false, true]) {
    const x = (n: number) => (right ? flip(n) : n)
    const joints: Joint[] = boy
      ? [
          [v(x(21.6), 46.4, -1.6), 3.1],
          [v(x(22), 67.4, 0.2), 2.4],
          [v(x(21.9), 72.6, 0), 2.45],
          [v(x(21.7), 88.4, 0.2), 1.6],
        ]
      : [
          [v(x(21.4), 46.6, -1.6), 3],
          [v(x(22), 67.4, 0.2), 2.15],
          [v(x(21.8), 72.6, 0), 2.3],
          [v(x(21.6), 88.4, 0.2), 1.35],
        ]
    const group = right ? 'legR' : 'legL'
    parts.push(...limb(joints, o.legs, group))
    const [ankle] = joints.at(-1)!
    parts.push({
      kind: 'ball',
      at: v(ankle.x + (right ? 0.1 : -0.1), 92.4, 1.8),
      r: boy ? v(2.4, 2.6, 3.4) : v(2.1, 2.6, 3.2),
      mat: o.feet,
      group,
    })
  }
  if (o.skirt) {
    const { hem, flare = 1, pleats } = o.skirt
    const spread = (hem - 41.4) * 0.22 * flare
    parts.push({
      kind: 'plate',
      points: [
        { x: 18.2, y: 41.2 },
        { x: flip(18.2), y: 41.2 },
        { x: flip(18.2 - spread), y: hem },
        { x: 18.2 - spread, y: hem },
      ],
      z: 3.6,
      normal: v(0, 0.22, 1),
      bend: 0.06,
      mat: 'skirt',
      group: 'skirt',
    })
    // Its pleats: shadowed folds, fanning out to the hem.
    if (pleats)
      for (const i of [-2, -1, 1, 2])
        for (const t of [0.35, 0.65, 0.92])
          parts.push({
            kind: 'tint',
            on: 'skirt',
            at: { x: MID + i * (2.4 + spread * 0.32 * t), y: 41.4 + (hem - 41.4) * t },
            rx: 0.5,
            ry: (hem - 41.4) * 0.2,
            shift: -1,
          })
  }
  return parts
}

/** The head and the face's shape (one soft group, 'face'), the eyes, blush, nose and mouth. */
function face(look: Look, pose: Pose): Part[] {
  const parts: Part[] = [
    // The skull, and the cheeks narrowing to a small chin.
    { kind: 'ball', at: v(MID, 14.2, 0), r: v(6.6, 7.4, 6.2), mat: 'skin', group: 'face' },
    { kind: 'ball', at: v(MID, 18.6, 0.5), r: v(4.6, 4.3, 5), mat: 'skin', group: 'face' },
  ]
  const { dark, iris, bright, pupil } = look.eyes
  const colours = { L: LASH, l: dark, d: dark, i: iris, b: bright, p: pupil, w: '#ffffff' }
  const eyes = pose.happy ? HAPPY_EYES : pose.blink ? SHUT_EYES : OPEN_EYES
  parts.push(
    { kind: 'pixels', x: 18, y: 12, rows: eyes.left, colours, on: 'face' },
    { kind: 'pixels', x: 25, y: 12, rows: eyes.right, colours, on: 'face' },
    { kind: 'pixels', x: 19, y: 18, rows: ['kk.......kk'], colours: { k: BLUSH }, on: 'face' },
    { kind: 'pixels', x: 25, y: 18, rows: ['n'], colours: { n: NOSE }, on: 'face' },
    {
      kind: 'pixels',
      x: 23,
      y: 20,
      rows: pose.happy ? ['mmm', '.t.'] : pose.wave ? ['m.m', '.m.'] : ['.m.'],
      colours: { m: MOUTH, t: TONGUE },
      on: 'face',
    },
  )
  return parts
}

/**
 * Their eyes, 6 × 6 from the top left of each: a heavy upper lash winging out at the outer
 * corner, the highlights up and to the left on both (toward the light), the iris brightening
 * toward the bottom.
 */
const OPEN_EYES = {
  left: ['LLLLL.', 'Lwddd.', '.wppd.', '.ippi.', '.ibbi.', '..ll..'],
  right: ['.LLLLL', '.wdddL', '.wppd.', '.ippi.', '.ibbi.', '..ll..'],
}
/** Blinking: shut, the lids curving down. */
const SHUT_EYES = {
  left: ['......', '......', '......', 'L.....', '.LLLL.', '......'],
  right: ['......', '......', '......', '.....L', '.LLLL.', '......'],
}
/** Shut with a smile: curving up. */
const HAPPY_EYES = {
  left: ['......', '......', '..LL..', '.L..L.', '......', '......'],
  right: ['......', '......', '..LL..', '.L..L.', '......', '......'],
}

/** The hair's cap over the skull (see hairCap): where its top is across, for the fringe. */
const CAP = { at: v(MID, 13.4, 0.2), r: v(8.3, 7.9, 7) }
const capTop = (x: number) =>
  CAP.at.y - CAP.r.y * Math.sqrt(Math.max(0, 1 - ((x - CAP.at.x) / CAP.r.x) ** 2))

/**
 * A fringe: locks of hair over the forehead, each from the hairline (inside the cap's curve) down
 * to its tip (`tip` wide). Flat, and a little in front of the face, so the locks run together
 * into one fringe that shades as one, part of the rest of the hair, and casts a line of shadow on
 * the forehead.
 */
function fringe(
  locks: readonly (readonly [x: number, tipX: number, tipY: number, tip?: number])[],
  mat = 'hair',
): Part[] {
  return locks.map(([x, tipX, tipY, tip = 0.4]) => {
    const left = Math.max(x - 2.6, CAP.at.x - CAP.r.x + 1.2)
    const right = Math.min(x + 2.6, CAP.at.x + CAP.r.x - 1.2)
    return {
      kind: 'plate' as const,
      points: [
        { x: left, y: capTop(left) + 2.4 },
        { x: (left + right) / 2, y: capTop((left + right) / 2) + 2.4 },
        { x: right, y: capTop(right) + 2.4 },
        { x: tipX + tip, y: tipY },
        { x: tipX - tip, y: tipY },
      ],
      z: 9.4,
      normal: v(0, -0.45, 1),
      bend: 0.06,
      mat,
      group: 'hair',
    }
  })
}

/**
 * The hair on top of the head, down to the brow (a cap, with a band of sheen across it), and
 * behind it (framing the face); `long`, falling behind them to that row, cut straight across.
 */
function hairCap(options: { back?: number; long?: number; wide?: number } = {}): Part[] {
  const parts: Part[] = [
    { kind: 'ball', at: CAP.at, r: CAP.r, cut: 10.6, mat: 'hair', group: 'hair' },
    {
      kind: 'ball',
      at: v(MID, 18, -4.2),
      r: v(8.2, options.back ?? 8.4, 4.6),
      mat: 'hair',
      group: 'hair',
    },
    { kind: 'tint', on: 'hair', at: { x: MID - 1.5, y: 8.4 }, rx: 6, ry: 0.9, shift: 1 },
  ]
  if (options.long) {
    const half = (options.long - 12) / 2
    parts.push({
      kind: 'ball',
      at: v(MID, 12 + half, -8),
      r: v(options.wide ?? 9.4, half + 3, 3),
      cut: options.long,
      mat: 'hair',
      group: 'hair',
    })
  }
  return parts
}

/**
 * Locks down either side of the face, from the temple to `tipY`, `width` thick, their inner edge
 * just clear of the eyes.
 */
function sideLocks(tipY: number, width = 1.9, out = 0.4, tip = 0.9): Part[] {
  return [18 - width, flip(18 - width)].map((x) => ({
    kind: 'tube' as const,
    a: v(x, 12.6, 4.6),
    b: v(x + (x < MID ? -out : out), tipY, 3.8),
    ra: width,
    rb: tip,
    mat: 'hair',
    group: 'hair',
  }))
}

/** A material from its ramp and line (and anything else). */
const mat = (ramp: string[], line: string, more: Partial<Material> = {}): Material => ({
  ramp,
  line,
  ...more,
})

const GOLD = mat(['#5a3a10', '#8a6018', '#b88a28', '#e0b840', '#fff090'], '#2e1c06', {
  shine: '#ffffff',
  gloss: 16,
})

// ----------------------------------------------------------------------------------- the heroes

const rinka: Look = {
  id: 'rinka',
  name: 'Rinka',
  light: '#ffc4a0',
  eyes: { dark: '#8a3200', iris: '#e2861a', bright: '#ffd25a', pupil: '#3e1200' },
  materials: {
    hair: mat(
      ['#2a0a1a', '#4d0f22', '#7c1628', '#ac2230', '#d63c3a', '#f16a4a', '#ffa070'],
      '#1c0612',
      {
        rim: '#ffc4a8',
      },
    ),
    top: mat(['#6e5a5a', '#a08a86', '#c8b4ac', '#e6d8d0', '#f8f0ea', '#fffaf6'], '#3a2a2a'),
    trim: mat(['#4a0e1a', '#721626', '#9c2232', '#c4383e', '#e45a50'], '#16040a'),
    skirt: mat(['#2a0810', '#4a0e1a', '#721626', '#9c2232', '#c4383e', '#e45a50'], '#16040a'),
    hips: mat(['#2a0810', '#4a0e1a', '#721626', '#9c2232', '#c4383e'], '#16040a'),
    legs: mat(['#0c0a14', '#18141f', '#26202e', '#3a3042', '#524458'], '#06040a'),
    boot: mat(['#3a0a10', '#6a1418', '#9a2020', '#c83a2a', '#ee6a4a'], '#1c0408', {
      shine: '#ffd8c8',
      gloss: 20,
    }),
    gold: GOLD,
    grip: mat(['#1a0a08', '#2e1410', '#4a2418', '#6a3a24'], '#0a0404'),
    blade: mat(['#3a4058', '#5c6680', '#8a96b0', '#bcc8dc', '#e8f0ff'], '#1c2032', {
      shine: '#ffffff',
      gloss: 14,
    }),
  },
  parts: (pose) => [
    ...hairCap({ back: 9.6 }),
    // Twin tails, tied high with crimson ribbons, falling past her hips.
    ...[0, 1].flatMap((s): Part[] => {
      const x = (n: number) => (s ? flip(n) : n)
      return [
        ...limb(
          [
            [v(x(16.4), 7.6, -3), 2.4],
            [v(x(13.4), 20, -5.5), 3],
            [v(x(12.4), 36, -6.5), 2.8],
            [v(x(14), 54, -6.5), 0.8],
          ],
          [[1, 'hair']],
          'tails',
        ),
        {
          kind: 'ball',
          at: v(x(17.2), 6.8, 1.6),
          r: v(2, 1.4, 1.4),
          turn: s ? 0.5 : -0.5,
          mat: 'trim',
        },
      ]
    }),
    ...fringe([
      [18.6, 18.2, 12.2],
      [21.6, 21, 11.6],
      [24.5, 23.4, 13.2],
      [27.4, 26.6, 11.6],
      [30.4, 30.8, 12.4],
    ]),
    ...sideLocks(25),
    // A flame-shaped pin in her hair.
    {
      kind: 'pixels',
      x: 28,
      y: 5,
      rows: ['..f..', '.fFf.', '.FyF.', '..F..'],
      colours: { f: '#ff6a1a', F: '#ffb43a', y: '#fff2a0' },
    },
    // Her white tailcoat's tails, behind her legs.
    {
      kind: 'plate',
      points: [
        { x: 17.8, y: 40 },
        { x: flip(17.8), y: 40 },
        { x: flip(15), y: 62 },
        { x: MID, y: 58 },
        { x: 15, y: 62 },
      ],
      z: -4.4,
      normal: v(0, 0.1, 1),
      bend: 0.05,
      mat: 'top',
    },
    ...figure(pose, {
      arms: [
        [0.82, 'top'],
        [1, 'trim'],
      ],
      legs: [
        [down(57), 'skin'],
        [down(76), 'legs'],
        [1, 'boot'],
      ],
      feet: 'boot',
      skirt: { hem: 53, flare: 1.1, pleats: true },
    }),
    // A crimson bow and sash, and gold buttons down her coat.
    { kind: 'ball', at: v(22.8, 29, 4), r: v(1.9, 1.3, 1.2), turn: -0.35, mat: 'trim' },
    { kind: 'ball', at: v(flip(22.8), 29, 4), r: v(1.9, 1.3, 1.2), turn: 0.35, mat: 'trim' },
    { kind: 'ball', at: v(MID, 29.2, 4.6), r: v(0.9, 0.9, 0.9), mat: 'trim' },
    { kind: 'ball', at: v(MID, 40.4, 1.6), r: v(4.8, 1, 3.2), mat: 'trim' },
    {
      kind: 'pixels',
      x: 22,
      y: 33,
      rows: ['g...g', '.....', '.....', 'g...g'],
      colours: { g: '#e0b840' },
    },
    // Her sword in her left hand, held low and out: pommel, grip, gold guard, blade.
    { kind: 'ball', at: v(14.2, 46.4, 4.8), r: v(0.9, 0.9, 0.9), mat: 'gold' },
    { kind: 'tube', a: v(13.8, 47.2, 4.6), b: v(12.2, 50.8, 4.6), ra: 0.8, rb: 0.8, mat: 'grip' },
    { kind: 'tube', a: v(10, 50.6, 5), b: v(13.6, 52.2, 5), ra: 0.8, rb: 0.8, mat: 'gold' },
    { kind: 'tube', a: v(11.6, 52, 4.8), b: v(3.4, 71, 4), ra: 1.1, rb: 0.4, mat: 'blade' },
  ],
}

const yukine: Look = {
  id: 'yukine',
  name: 'Yukine',
  light: '#cce8ff',
  eyes: { dark: '#1a5a8a', iris: '#3aa8d8', bright: '#a8ecff', pupil: '#0c2a4a' },
  materials: {
    hair: mat(
      ['#1a2440', '#2c3c64', '#46608c', '#6a8cb4', '#98b8d8', '#c8e0f4', '#f0f8ff'],
      '#0e1428',
      {
        rim: '#e0f4ff',
      },
    ),
    top: mat(['#0c1430', '#162454', '#22387a', '#3452a0', '#4c72c0', '#7298dc'], '#060a1c'),
    skirt: mat(['#0c1430', '#162454', '#22387a', '#3452a0', '#4c72c0', '#7298dc'], '#060a1c', {
      dither: true,
    }),
    hips: mat(['#0c1430', '#162454', '#22387a', '#3452a0', '#4c72c0'], '#060a1c'),
    fur: mat(['#6a7a98', '#98a8c4', '#c4d2e4', '#e6eef8', '#ffffff'], '#3a4664', { dither: true }),
    legs: mat(['#8a98b4', '#b4c0d6', '#d6dfec', '#eef3fa', '#ffffff'], '#4a5878'),
    boot: mat(['#0c1430', '#162454', '#22387a', '#3452a0', '#5a84cc'], '#060a1c', {
      shine: '#e0f0ff',
      gloss: 18,
    }),
    ice: mat(['#6ad8ff', '#bff2ff', '#ffffff'], '#1a5a8a', { glow: true }),
  },
  parts: (pose) => [
    // Very long, straight hair, cut level behind her, swept to one side in front, and long locks
    // either side of her face.
    ...hairCap({ back: 9.8, long: 76, wide: 9.8 }),
    ...fringe([
      [18.6, 17.4, 13],
      [21.4, 19.8, 12.4],
      [24.2, 22.2, 12.8],
      [27, 25.4, 11.6],
      [29.8, 28.6, 12],
      [31.4, 31.6, 13.4],
    ]),
    ...sideLocks(36, 1.8, 0.6, 0.8),
    // A snowflake clip.
    {
      kind: 'pixels',
      x: 16,
      y: 5,
      rows: ['.i.i.', '..I..', 'iIwIi', '..I..', '.i.i.'],
      colours: { i: '#8adcff', I: '#d4f4ff', w: '#ffffff' },
    },
    ...figure(pose, {
      arms: [
        [0.8, 'top'],
        [1, 'fur'],
      ],
      legs: [
        [down(80), 'legs'],
        [1, 'boot'],
      ],
      feet: 'boot',
      skirt: { hem: 73, flare: 1.05 },
    }),
    // A fur collar and hem on her long coat, a clasp at her throat, and silver buttons.
    { kind: 'ball', at: v(MID, 28.2, 0.4), r: v(6.8, 2.2, 4.2), mat: 'fur' },
    { kind: 'ball', at: v(MID, 72.8, 4.2), r: v(13.8, 1.5, 1.6), mat: 'fur' },
    {
      kind: 'pixels',
      x: 23,
      y: 30,
      rows: ['.a.', 'aAa', '.a.'],
      colours: { a: '#4ab8e8', A: '#c8f4ff' },
    },
    {
      kind: 'pixels',
      x: 24,
      y: 34,
      rows: ['s', '.', '.', 's', '.', '.', 's'],
      colours: { s: '#c8e0f4' },
    },
    // An ice crystal hovering over her left hand, and frost round it.
    {
      kind: 'plate',
      points: [
        { x: 8.4, y: 36 },
        { x: 10.6, y: 40.6 },
        { x: 8.4, y: 45.4 },
        { x: 6.2, y: 40.6 },
      ],
      z: 7,
      mat: 'ice',
    },
    {
      kind: 'pixels',
      x: 3,
      y: 34,
      rows: [
        'w.........',
        '..........',
        '.........c',
        '..........',
        'c.........',
        '..........',
        '.........w',
      ],
      colours: { w: '#ffffff', c: '#9ce6ff' },
    },
  ],
}

const momo: Look = {
  id: 'momo',
  name: 'Momo',
  light: '#c4f6ee',
  eyes: { dark: '#0e6a6a', iris: '#22b4a4', bright: '#9cf6dc', pupil: '#063434' },
  materials: {
    hair: mat(
      ['#4a1a2c', '#7a2a44', '#b04a64', '#e07488', '#f8a0ac', '#ffc8c8', '#fff0ea'],
      '#2c0c1a',
      {
        rim: '#fff0f0',
      },
    ),
    top: mat(
      ['#0a2a3a', '#12465a', '#1c6a7c', '#2c94a0', '#4cbcbc', '#88e0d4', '#c8fff0'],
      '#041a24',
    ),
    skirt: mat(
      ['#0a2a3a', '#12465a', '#1c6a7c', '#2c94a0', '#4cbcbc', '#88e0d4', '#c8fff0'],
      '#041a24',
      {
        dither: true,
      },
    ),
    hips: mat(['#7a86a4', '#a8b4cc', '#d0dcea', '#eef4fa', '#ffffff'], '#3e4a68'),
    frill: mat(['#7a86a4', '#a8b4cc', '#d0dcea', '#eef4fa', '#ffffff'], '#3e4a68'),
    ribbon: mat(['#0c1a5a', '#1a2e8a', '#2c4cba', '#4a72e0', '#7aa0f8'], '#060c30', {
      shine: '#dce8ff',
      gloss: 18,
    }),
    legs: mat(['#a8b4cc', '#d0dcea', '#eef4fa', '#ffffff'], '#4a5878'),
    shoe: mat(['#0c1a5a', '#1a2e8a', '#2c4cba', '#4a72e0', '#7aa0f8'], '#060c30', {
      shine: '#ffffff',
      gloss: 18,
    }),
    wand: mat(['#8a7aa4', '#c4b8d8', '#f0ecf8', '#ffffff'], '#3e3456'),
  },
  parts: (pose) => [
    ...hairCap({ back: 10.6 }),
    // Shoulder-length hair behind, and two buns on top, each with a ribbon.
    { kind: 'ball', at: v(MID, 22, -6), r: v(9.2, 10, 3.6), cut: 33, mat: 'hair', group: 'hair' },
    ...[0, 1].flatMap((s): Part[] => {
      const x = (n: number) => (s ? flip(n) : n)
      return [
        { kind: 'ball', at: v(x(16.6), 5, 0.4), r: v(3.4, 3.2, 3), mat: 'hair', group: 'buns' },
        {
          kind: 'ball',
          at: v(x(18.8), 6.6, 3.6),
          r: v(1.8, 1.2, 1.2),
          turn: s ? 0.5 : -0.5,
          mat: 'ribbon',
        },
        {
          kind: 'ball',
          at: v(x(20), 8, 3.6),
          r: v(1.8, 1.2, 1.2),
          turn: s ? -0.5 : 0.5,
          mat: 'ribbon',
        },
      ]
    }),
    ...fringe([
      [18.6, 19, 12.6],
      [21.4, 21.4, 11.6],
      [24.5, 24.5, 12.8],
      [27.6, 27.6, 11.6],
      [30.4, 30, 12.6],
    ]),
    ...sideLocks(27, 1.9, 0.6),
    // A frilled petticoat under a short, full skirt.
    {
      kind: 'plate',
      points: [
        { x: 18, y: 43.6 },
        { x: flip(18), y: 43.6 },
        { x: flip(14.6), y: 55 },
        { x: 14.6, y: 55 },
      ],
      z: 3.2,
      normal: v(0, 0.3, 1),
      bend: 0.06,
      mat: 'frill',
    },
    ...figure(pose, {
      arms: [
        [0.28, 'frill'],
        [0.72, 'skin'],
        [1, 'frill'],
      ],
      hands: 'frill',
      legs: [
        [down(60), 'skin'],
        [1, 'legs'],
      ],
      feet: 'shoe',
      skirt: { hem: 53, flare: 1.4, pleats: true },
    }),
    // Puffed sleeves.
    { kind: 'ball', at: v(18.2, 30.4, -0.4), r: v(3.2, 2.8, 3), mat: 'frill' },
    { kind: 'ball', at: v(flip(18.2), 30.4, -0.4), r: v(3.2, 2.8, 3), mat: 'frill' },
    // A white sailor collar, and a bow.
    {
      kind: 'plate',
      points: [
        { x: 18.6, y: 27.6 },
        { x: flip(18.6), y: 27.6 },
        { x: flip(21), y: 32.4 },
        { x: MID, y: 30.8 },
        { x: 21, y: 32.4 },
      ],
      z: 4.6,
      normal: v(0, -0.2, 1),
      bend: 0.06,
      mat: 'frill',
    },
    { kind: 'ball', at: v(22.8, 32, 5.4), r: v(1.8, 1.3, 1.2), turn: -0.4, mat: 'ribbon' },
    { kind: 'ball', at: v(flip(22.8), 32, 5.4), r: v(1.8, 1.3, 1.2), turn: 0.4, mat: 'ribbon' },
    { kind: 'ball', at: v(MID, 32.2, 5.8), r: v(0.9, 0.9, 0.9), mat: 'ribbon' },
    // A bubble wand in her left hand, and bubbles from it.
    { kind: 'tube', a: v(13.6, 50.6, 4.4), b: v(8.8, 36.4, 4.4), ra: 0.6, rb: 0.6, mat: 'wand' },
    {
      kind: 'pixels',
      x: 6,
      y: 31,
      rows: ['.bbb.', 'b...b', 'b...b', 'b...b', '.bbb.'],
      colours: { b: '#9cf2f8' },
    },
    {
      kind: 'pixels',
      x: 1,
      y: 16,
      rows: [
        '.c..',
        'c.w.',
        '.c..',
        '....',
        '....',
        '...c',
        '..c.c',
        '...c',
        '....',
        '.c..',
        'c.c.',
        '.c..',
      ],
      colours: { c: '#9cf2f8', w: '#ffffff' },
    },
  ],
}

const kaito: Look = {
  id: 'kaito',
  name: 'Kaito',
  light: '#fff0b0',
  eyes: { dark: '#7a5400', iris: '#e0b020', bright: '#fff07a', pupil: '#3a2400' },
  materials: {
    hair: mat(['#08081a', '#121832', '#1c2850', '#2a3c6e', '#3e548c', '#5c74ac'], '#04040e', {
      rim: '#ffe88a',
    }),
    streak: mat(['#6a5000', '#a68000', '#d8b020', '#f8dc50', '#fff6a0'], '#2e2000'),
    top: mat(['#120a24', '#20123e', '#301c5a', '#442a7a', '#5c3e9a', '#7a5aba'], '#080414'),
    shirt: mat(['#08080e', '#121218', '#1c1c26', '#2a2a36'], '#020204'),
    legs: mat(['#0c0c14', '#181822', '#262634', '#383848', '#4e4e62'], '#04040a'),
    belt: mat(['#1a1008', '#2e1e10', '#4a321c', '#6a4a2c'], '#0a0604'),
    scarf: mat(['#6a4400', '#a06a00', '#d0960a', '#f0c030', '#ffe070'], '#2e1c00', {
      dither: true,
    }),
    boot: mat(['#1a1a22', '#2c2c3a', '#4a4a5e', '#7a7a90', '#b0b0c4'], '#08080e', {
      shine: '#ffffff',
      gloss: 20,
    }),
  },
  parts: (pose) => [
    ...hairCap({ back: 9.6 }),
    // Spikes, swept up and back.
    ...(
      [
        [17.6, 8, 12.4, 3],
        [20.4, 5.6, 17.2, 0],
        [24.5, 5, 24.8, 0],
        [28.6, 5.6, 32.4, 0.4],
        [31.4, 8.2, 36.6, 4.4],
        [17.2, 12.6, 12.4, 12.4],
        [31.8, 12.6, 36.8, 14],
      ] as const
    ).map(([x, y, tx, ty]): Part => ({
      kind: 'tube',
      a: v(x, y + 2, -2),
      b: v(tx, ty, -3),
      ra: 3.2,
      rb: 0.7,
      mat: 'hair',
      group: 'hair',
    })),
    ...fringe([
      [18.6, 17.8, 12.6],
      [21.4, 20.2, 12],
      [24.4, 23.2, 13.4],
      [27.4, 26, 12],
      [30.4, 29.6, 12.4],
    ]),
    // A lightning-yellow streak in his fringe (after it: of locks as near, the last is on top).
    ...fringe([[21.2, 20.2, 12.4]], 'streak'),
    ...sideLocks(21, 1.8, 0.6, 0.7),
    // His jacket's skirts, open over his legs.
    ...[0, 1].map((s): Part => ({
      kind: 'plate',
      points: [
        { x: s ? flip(18.6) : 18.6, y: 39.6 },
        { x: s ? flip(23.6) : 23.6, y: 39.6 },
        { x: s ? flip(23) : 23, y: 54 },
        { x: s ? flip(16.2) : 16.2, y: 54 },
      ],
      z: 3.2,
      normal: v(s ? 0.25 : -0.25, 0.1, 1),
      bend: 0.05,
      mat: 'top',
    })),
    ...figure(pose, {
      boy: true,
      arms: [[1, 'top']],
      legs: [
        [down(78), 'legs'],
        [1, 'boot'],
      ],
      feet: 'boot',
    }),
    // A black shirt under the open jacket, and a belt.
    {
      kind: 'plate',
      points: [
        { x: 22.4, y: 29.2 },
        { x: flip(22.4), y: 29.2 },
        { x: flip(22.8), y: 40.4 },
        { x: 22.8, y: 40.4 },
      ],
      z: 4.4,
      normal: v(0, 0, 1),
      bend: 0.08,
      mat: 'shirt',
    },
    { kind: 'ball', at: v(MID, 41.2, 0.8), r: v(5.6, 1.1, 3.8), mat: 'belt' },
    { kind: 'pixels', x: 24, y: 40, rows: ['y', 'y'], colours: { y: '#e0b840' } },
    // A long scarf: one end hanging down his front, the other streaming out behind.
    { kind: 'ball', at: v(MID, 27.6, 0.6), r: v(6.4, 2.6, 4.2), mat: 'scarf', group: 'scarf' },
    ...limb(
      [
        [v(21.4, 29.2, 4.4), 2],
        [v(20.6, 38.2, 5.4), 1.9],
        [v(20.8, 46.2, 5.6), 1.7],
      ],
      [[1, 'scarf']],
      'scarf',
    ),
    ...limb(
      [
        [v(29.4, 28, -4), 2],
        [v(36, 30.8, -6), 1.8],
        [v(42.6, 28.6, -6), 1.2],
        [v(46.6, 30.8, -6), 0.6],
      ],
      [[1, 'scarf']],
      'scarf',
    ),
    // A lightning bolt crackling in his left hand.
    {
      kind: 'pixels',
      x: 3,
      y: 38,
      rows: ['....BB', '...BB.', '..BBBB', '....B.', '...B..', '..B...', '.B....'],
      colours: { B: '#fff07a' },
    },
  ],
}

const ciel: Look = {
  id: 'ciel',
  name: 'Ciel',
  light: '#ceffd6',
  eyes: { dark: '#1a6a2a', iris: '#3cbc4c', bright: '#b6f8a0', pupil: '#0a3414' },
  materials: {
    hair: mat(
      ['#3a1408', '#62240c', '#8e3a12', '#bc5a1a', '#e07e2a', '#f6a648', '#ffd080'],
      '#200a04',
      {
        rim: '#ffe0a8',
      },
    ),
    ear: mat(
      ['#3a1408', '#62240c', '#8e3a12', '#bc5a1a', '#e07e2a', '#f6a648', '#ffd080'],
      '#200a04',
    ),
    inner: mat(['#a84a5a', '#d47a82', '#f4a8a8'], '#4a1a24'),
    top: mat(['#0a2a2a', '#124242', '#1c5e5a', '#2a7c74', '#40a092', '#66c4b0'], '#041818'),
    shorts: mat(['#1a1410', '#2c221a', '#423428', '#5a4838', '#74604c'], '#0a0806'),
    legs: mat(['#0c0a10', '#18141c', '#26202c', '#383040'], '#04040a'),
    belt: mat(['#2a1608', '#4a2a12', '#6e421e', '#94602e', '#ba8444'], '#140a04'),
    boot: mat(['#2a1608', '#4a2a12', '#6e421e', '#94602e', '#ba8444'], '#140a04', {
      shine: '#ffe4c0',
      gloss: 18,
    }),
    lens: mat(['#10141e', '#1a2232', '#263248', '#34465e'], '#06080e'),
    brass: mat(['#4a3010', '#7a5418', '#a87a24', '#d4a83a', '#f6d870'], '#24180a', {
      shine: '#fff8d0',
      gloss: 16,
    }),
    steel: mat(['#2a3040', '#4a5468', '#727e94', '#a2aec0', '#d4dce8'], '#141820', {
      shine: '#ffffff',
      gloss: 14,
    }),
  },
  parts: (pose) => [
    ...hairCap({ back: 9 }),
    // Cat ears, on top.
    ...[0, 1].flatMap((s): Part[] => {
      const x = (n: number) => (s ? flip(n) : n)
      return [
        {
          kind: 'plate',
          points: [
            { x: x(15.2), y: 10 },
            { x: x(16.2), y: 0.4 },
            { x: x(22.2), y: 5.6 },
          ],
          z: -1,
          normal: v(s ? 0.3 : -0.3, -0.4, 1),
          bend: 0.12,
          mat: 'ear',
        },
        { kind: 'spot', on: 'ear', at: { x: x(17.2), y: 5.2 }, rx: 1.2, ry: 2.2, mat: 'inner' },
      ]
    }),
    // A bob, curling in at her chin.
    ...fringe([
      [18.6, 18.6, 11.8],
      [21.6, 21.2, 12.8],
      [24.5, 24.8, 11.4],
      [27.4, 27.8, 12.8],
      [30.4, 30.6, 11.8],
    ]),
    ...sideLocks(23.6, 2.4, -0.6),
    // Goggles pushed up on her head: a strap, brass rims and dark lenses.
    {
      kind: 'tube',
      a: v(16.6, 8.2, 5.6),
      b: v(flip(16.6), 8.2, 5.6),
      ra: 0.9,
      rb: 0.9,
      mat: 'belt',
    },
    { kind: 'ball', at: v(21, 5.8, 8.6), r: v(2.6, 2.2, 1.8), mat: 'brass' },
    { kind: 'ball', at: v(flip(21), 5.8, 8.6), r: v(2.6, 2.2, 1.8), mat: 'brass' },
    { kind: 'ball', at: v(21, 5.8, 9.6), r: v(1.7, 1.4, 1.4), mat: 'lens' },
    { kind: 'ball', at: v(flip(21), 5.8, 9.6), r: v(1.7, 1.4, 1.4), mat: 'lens' },
    ...figure(pose, {
      arms: [
        [0.5, 'top'],
        [1, 'skin'],
      ],
      rolled: true,
      hands: 'belt',
      legs: [
        [down(53), 'shorts'],
        [down(77), 'legs'],
        [1, 'boot'],
      ],
      feet: 'boot',
    }),
    // The jacket's collar and zip.
    { kind: 'ball', at: v(MID, 28.2, 0.6), r: v(6.4, 2, 4), mat: 'top' },
    {
      kind: 'pixels',
      x: 24,
      y: 30,
      rows: ['d', 'd', 'd', 'd', 'd', 'd', 'd', 'd', 'd'],
      colours: { d: '#041818' },
    },
    // A tool belt, with a pouch.
    { kind: 'ball', at: v(MID, 42.6, 1.8), r: v(6.4, 1.2, 3.8), mat: 'belt' },
    { kind: 'ball', at: v(30.8, 45.2, 3.4), r: v(1.8, 2.2, 1.6), mat: 'belt' },
    { kind: 'pixels', x: 23, y: 41, rows: ['bbb', 'b.b', 'bbb'], colours: { b: '#d4a83a' } },
    // A big spanner in her left hand.
    { kind: 'tube', a: v(13.6, 51, 4.6), b: v(8, 35.4, 4.2), ra: 1, rb: 1, mat: 'steel' },
    { kind: 'ball', at: v(7.6, 33.8, 4.4), r: v(2.6, 2.6, 1.4), mat: 'steel' },
    { kind: 'pixels', x: 6, y: 31, rows: ['dd', 'dd'], colours: { d: '#141820' } },
  ],
}

const lumi: Look = {
  id: 'lumi',
  name: 'Lumi',
  light: '#fff6d6',
  eyes: { dark: '#5a2a8a', iris: '#9a5ad4', bright: '#e0bcff', pupil: '#2a0e44' },
  materials: {
    hair: mat(
      ['#5a4630', '#86704e', '#b09a72', '#d2bf96', '#ecdcbc', '#fff4e0', '#ffffff'],
      '#3a2a1a',
      {
        rim: '#fff8e8',
      },
    ),
    top: mat(['#6a6488', '#9a96b4', '#c6c4da', '#e6e4f2', '#fbfaff'], '#3a3456'),
    skirt: mat(['#6a6488', '#9a96b4', '#c6c4da', '#e6e4f2', '#fbfaff'], '#3a3456', {
      dither: true,
    }),
    hips: mat(['#6a6488', '#9a96b4', '#c6c4da', '#e6e4f2', '#fbfaff'], '#3a3456'),
    legs: mat(['#c6c4da', '#e6e4f2', '#fbfaff'], '#3a3456'),
    gold: GOLD,
    shoe: GOLD,
  },
  parts: (pose) => [
    // A halo over her head.
    {
      kind: 'pixels',
      x: 17,
      y: 0,
      rows: ['..hhhhhhhhhhh..', '.hH.........Hh.', '..hhhhhhhhhhh..'],
      colours: { h: '#ffd84a', H: '#fff6c0' },
    },
    ...hairCap({ back: 9.8, long: 60, wide: 9.6 }),
    // Parted in the middle, falling either side.
    ...fringe([
      [19, 17.8, 12.6],
      [21.6, 20.4, 12.4],
      [23.6, 22.2, 11],
      [flip(23.6), flip(22.2), 11],
      [flip(21.6), flip(20.4), 12.4],
      [flip(19), flip(17.8), 12.6],
    ]),
    ...sideLocks(40, 2.1, 0.8, 1.1),
    // A star in her hair.
    {
      kind: 'pixels',
      x: 29,
      y: 5,
      rows: ['..s..', 'sSSSs', '.SwS.', 's...s'],
      colours: { s: '#ffd23a', S: '#fff090', w: '#ffffff' },
    },
    ...figure(pose, {
      arms: [[1, 'top']],
      bell: true,
      legs: [[1, 'legs']],
      feet: 'shoe',
      skirt: { hem: 89.6, flare: 0.62 },
    }),
    // Gold trim: a collar, a sash, and the robe's hem.
    { kind: 'ball', at: v(MID, 28.4, 0.8), r: v(5.2, 1.8, 3.6), mat: 'gold' },
    { kind: 'tube', a: v(19.2, 40.6, 4.2), b: v(flip(19.2), 40.6, 4.2), ra: 1, rb: 1, mat: 'gold' },
    {
      kind: 'tube',
      a: v(MID - 1, 41.2, 4.6),
      b: v(MID - 1.8, 55, 4.4),
      ra: 1,
      rb: 0.8,
      mat: 'gold',
    },
    { kind: 'ball', at: v(MID, 89.6, 3.8), r: v(12.6, 1, 1.4), mat: 'gold' },
    // A tall staff topped with a star, in her left hand.
    { kind: 'tube', a: v(12.8, 93, 5), b: v(12.4, 9.6, 5), ra: 0.75, rb: 0.75, mat: 'gold' },
    {
      kind: 'pixels',
      x: 9,
      y: 3,
      rows: ['...s...', '..sSs..', 'sSSwSSs', '.sSwSs.', '..SSS..', '.sS.Ss.', '.s...s.'],
      colours: { s: '#ffd23a', S: '#fff090', w: '#ffffff' },
    },
  ],
}

const LOOKS: readonly Look[] = [rinka, yukine, momo, kaito, ciel, lumi]

/** Who they are (without how they're drawn). */
export const HEROES: readonly Hero[] = LOOKS.map(({ id, name, light }) => ({ id, name, light }))

/** A hero's parts in a pose. */
export function heroParts(id: string, pose: HeroPose): Part[] {
  const look = LOOKS.find((l) => l.id === id) ?? LOOKS[0]!
  const p = POSES[pose]
  // Behind first, so the face's pixels land on the face: their own parts, then the face.
  return [...look.parts(p), ...face(look, p)]
}

/** A hero's materials. */
export function heroMaterials(id: string): Record<string, Material> {
  const look = LOOKS.find((l) => l.id === id) ?? LOOKS[0]!
  return { ...COMMON, ...look.materials }
}

/** A hero's frames, one for each pose: sculpted once, as the vision starts. */
export function heroFrames(id: string): Record<HeroPose, Sprite> {
  const materials = heroMaterials(id)
  return Object.fromEntries(
    HERO_POSES.map((pose) => [
      pose,
      sculpt(HERO_SIZE.width, HERO_SIZE.height, heroParts(id, pose), materials),
    ]),
  ) as Record<HeroPose, Sprite>
}

/** A hero at random (`random` from 0 to 1), never the one last time if there's a choice. */
export function pickHero(random: number, last?: string | null): Hero {
  const pool = HEROES.filter((h) => h.id !== last)
  const from = pool.length ? pool : HEROES
  return from[Math.min(from.length - 1, Math.floor(random * from.length))]!
}

// ------------------------------------------------------------------------------ the summoning

/** When they land, and when they leave (ms from the vision's start: VISION). */
const LAND = VISION.descend[1]
const LEAVE = VISION.ascend[0]
/** How long they wave as they land, a wave's every frame, and how often they blink. */
const WAVE_MS = 1400
const FLAP_MS = 220
const BLINK = { everyMs: 1800, forMs: 150 }

/**
 * Their pose `ms` into the vision: still as they come down; waving as they land; at rest,
 * blinking now and then, while they hover; a happy smile just before they go, and a wave goodbye
 * as they rise away.
 */
export function heroPose(ms: number): HeroPose {
  const flap = (from: number): HeroPose =>
    Math.floor((ms - from) / FLAP_MS) % 2 ? 'wave2' : 'wave'
  if (ms < LAND) return 'rest'
  if (ms < LAND + WAVE_MS) return flap(LAND)
  if (ms >= LEAVE) return flap(LEAVE)
  if (ms >= LEAVE - 600) return 'happy'
  return (ms - LAND - WAVE_MS) % BLINK.everyMs >= BLINK.everyMs - BLINK.forMs ? 'blink' : 'rest'
}

/** A star, 5 × 5: gold, its heart white. */
const STAR = ['..y..', '..Y..', 'yYWYy', '.YYY.', '.Y.Y.']
const STAR_COLOURS: Record<string, string> = { y: '#f0a020', Y: '#ffd84a', W: '#fff8d0' }
/** The stars over their head: how many, how far apart (pixels), and the time between each. */
export const STARS = { count: 5, gap: 7, everyMs: 110 }
const BURST = { count: 12, ms: 700, reach: 30 }

/**
 * The summoning, `ms` into the vision, round a hero whose frame's top middle is at `head` (in
 * pixels): a ring of sparkles in their `light` bursting out as they land, and STARS' stars popping
 * in, one at a time, in an arc over their head (each a white twinkle for a moment first). `still`
 * (Windows' reduced motion): just the stars.
 */
export function drawSummon(
  p: Painter,
  head: { x: number; y: number },
  ms: number,
  light: string,
  still = false,
): void {
  const since = ms - LAND
  if (!still && since >= 0 && since < BURST.ms) {
    const t = since / BURST.ms
    const out = 1 - (1 - t) ** 3
    const cy = head.y + HERO_SIZE.height * 0.4
    for (let i = 0; i < BURST.count; i++) {
      const a = (i / BURST.count) * Math.PI * 2 + 0.3
      const r = 8 + BURST.reach * out
      twinkle(p, head.x + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r, light, 1 - t)
      plot(p, head.x + Math.cos(a) * r * 0.56, cy + Math.sin(a) * r * 0.7, light, (1 - t) * 0.6)
    }
  }
  for (let i = 0; i < STARS.count; i++) {
    const shown = still ? Infinity : since - 120 - i * STARS.everyMs
    if (shown < 0) continue
    const middle = (STARS.count - 1) / 2
    const x = Math.round(head.x + (i - middle) * STARS.gap) - 2
    const y = Math.round(head.y - 6 + Math.abs(i - middle) * 1.5) - 2
    if (shown < 80) {
      twinkle(p, x + 2, y + 2, light, 1)
      continue
    }
    STAR.forEach((row, dy) =>
      [...row].forEach((letter, dx) => {
        const colour = STAR_COLOURS[letter]
        if (colour) plot(p, x + dx, y + dy, colour)
      }),
    )
  }
}
