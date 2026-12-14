import { FIDGET_MS, REACTION_MS, type Pose } from './character'
import { bubbleMetrics, type Point, type Rect } from './geometry'

// Her battle (a rare performance: see wander.ts PERFORMANCES): three monsters of my own design
// come along the taskbar from the far side of her screen, one after another. Each stops, squares up
// to her, winds up and attacks: the slime spits a glob of itself in an arc, the mushroom brute
// pounds the ground and sends a shockwave rolling along it, the imp calls up a ball of fire over its
// head and hurls it. She throws up a shield of magic in time (the blow pushing her back a step) and
// answers with a bolt, which bursts on the monster: it freezes for an instant, flashing, and is
// knocked tumbling head over heels off the screen the way it came. Then she gives a little hop of
// triumph. It's a timeline worked out the same way, from the same plan and the same clock, by the
// main process (her poses, and the push: she stays where she stands) and by the battle's page (the
// monsters, their attacks, her shield and spells, in a see-through window along the bottom of her
// screen). Everything is in DIPs on the screen.

export const MONSTER_KINDS = ['slime', 'toadstool', 'imp'] as const
export type MonsterKind = (typeof MONSTER_KINDS)[number]

/** How many pixels wide her picture is (rig.ts GRID): the monsters' pixels are the size of hers. */
export const ART_COLUMNS = 96

/** How big a pixel of the monsters' pictures is on the screen (DIP): the size of one of hers. */
export const artPixel = (plan: { size: number }): number => plan.size / ART_COLUMNS

/** How a monster attacks: a glob spat in an arc, a shockwave along the ground, or a ball of fire. */
export type Attack = 'glob' | 'wave' | 'fireball'

/**
 * Each monster: its picture's frame (pixels the size of hers; its feet on the bottom row, in the
 * middle), where its middle is (above its feet: where her bolt hits it), whether it flies (the imp,
 * a little above the taskbar); how it attacks, how long it winds up (ms), how far through its
 * attack the blow leaves it, from where (pixels from its feet, toward her), and how fast it flies
 * (DIP a second at her usual size); how long a step of its walk takes (a hop, a stride, a beat of
 * its wings) and a round of its waiting (ms).
 */
export const MONSTERS: Record<
  MonsterKind,
  {
    width: number
    height: number
    middle: number
    flies: boolean
    attack: Attack
    windupMs: number
    strike: number
    from: Point
    speed: number
    stepMs: number
    idleMs: number
  }
> = {
  slime: {
    width: 46,
    height: 40,
    middle: 12,
    flies: false,
    attack: 'glob',
    windupMs: 650,
    strike: 0.15,
    from: { x: 10, y: 17 },
    speed: 230,
    stepMs: 700,
    idleMs: 1_200,
  },
  toadstool: {
    width: 54,
    height: 54,
    middle: 20,
    flies: false,
    attack: 'wave',
    windupMs: 750,
    strike: 0.28,
    from: { x: 18, y: 0 },
    speed: 260,
    stepMs: 900,
    idleMs: 1_400,
  },
  imp: {
    width: 56,
    height: 48,
    middle: 24,
    flies: true,
    attack: 'fireball',
    windupMs: 850,
    strike: 0.3,
    from: { x: 17, y: 24 },
    speed: 320,
    stepMs: 450,
    idleMs: 600,
  },
}

/**
 * The battle's timetable (ms) and sizes (DIP at her usual size):
 * - she's startled as the first comes on (`noticeMs`); each takes `walkMs` or a little more to come
 *   on, and the next arrives `overlapMs` after the last is hit;
 * - each squares up to her for `tauntMs`, winds up (MONSTERS), attacks for `attackMs` and recovers
 *   for `recoverMs`; the slime's glob flies `arcHeight` up at the top of its arc;
 * - she raises her shield `reactMs` after the blow leaves it, taking `shieldMs` to come up, and
 *   holds it `guardMs` after the blow lands, which pushes her `push` back for `pushMs`;
 * - she casts `counterMs` after lowering it; a cast takes `castMs`, the bolt leaving her hand
 *   `launchMs` into it and flying at `boltSpeed`;
 * - a monster hit freezes for `hitStopMs` (flashing for `flashMs`), its burst lasting `burstMs`,
 *   then it's knocked off the screen in `flyMs`, `knockHeight` up at the top of its tumble, turning
 *   round every `tumbleMs`; the imp flies `flyHeight` above the taskbar;
 * - then her hop of triumph.
 */
export const BATTLE = {
  noticeMs: REACTION_MS.startle,
  walkMs: 2_600,
  overlapMs: 700,
  tauntMs: 450,
  attackMs: 480,
  recoverMs: 520,
  arcHeight: 30,
  reactMs: 60,
  shieldMs: 140,
  guardMs: 260,
  push: 5,
  pushMs: 320,
  counterMs: 180,
  castMs: 700,
  launchMs: 260,
  boltSpeed: 900,
  hitStopMs: 110,
  flashMs: 70,
  burstMs: 560,
  flyMs: 1_050,
  knockHeight: 46,
  tumbleMs: 280,
  flyHeight: 26,
  cheerMs: FIDGET_MS.hop,
} as const

/** What a battle is worked out from (see planBattle). */
export interface BattlePlan {
  /** How big she is (1 is her usual size), for sizes and distances. */
  scale: number
  /** Her box's top-left (it doesn't move) and its size. */
  her: Point
  size: number
  /** The top of the taskbar: where her feet are, and the monsters'. */
  ground: number
  /** The side they come from, the far side of her screen: 1 the right, -1 the left. */
  side: 1 | -1
  /** Just off the screen on that side: where they come on, and are knocked off to. */
  edge: number
  /**
   * Each monster, in the order they come: what it is, how long it takes to come on (ms), and where
   * it stands (the middle of its feet, across) when it stops to face her.
   */
  monsters: { kind: MonsterKind; walk: number; stop: number }[]
}

/** A battle for her where she stands: the monsters from the far side of her screen, in a random order. */
export function planBattle(
  standing: { workArea: Rect; box: Point; scale: number },
  random: () => number,
): BattlePlan {
  const { workArea: area, box, scale } = standing
  const { size, pad } = bubbleMetrics(scale)
  const pixel = size / ART_COLUMNS
  const middle = box.x + size / 2
  const side = middle > area.x + area.width / 2 ? -1 : 1
  const edge = side === 1 ? area.x + area.width + 60 * scale : area.x - 60 * scale
  const kinds = [...MONSTER_KINDS].sort(() => random() - 0.5)
  const monsters = kinds.map((kind, k) => {
    const shape = MONSTERS[kind]
    // Each a little further off than the last, so the next can come on before the last is gone.
    const far = (160 + k * 38 + random() * 30) * scale
    const room = (shape.width / 2) * pixel
    const stop =
      side === 1
        ? Math.min(middle + far, area.x + area.width - room)
        : Math.max(middle - far, area.x + room)
    // However far it is, it comes on in a few seconds (the imp, flying, a little quicker), the
    // slime in a whole number of hops.
    let walk = (BATTLE.walkMs + random() * 800) * (shape.flies ? 0.85 : 1)
    if (kind === 'slime') walk = Math.round(walk / shape.stepMs) * shape.stepMs
    return { kind, walk, stop }
  })
  return {
    scale,
    her: { x: box.x, y: box.y },
    size,
    ground: box.y + size + pad,
    side,
    edge,
    monsters,
  }
}

/** Where her hand is as she casts (the bolts start there): out in front of her, toward them. */
export function wandAt(plan: BattlePlan): Point {
  return {
    x: plan.her.x + plan.size / 2 + plan.side * plan.size * 0.3,
    y: plan.her.y + plan.size * 0.46,
  }
}

/** Where her shield stands (its middle), in front of her toward them; their blows land on it. */
export function shieldAt(plan: BattlePlan): Point {
  return {
    x: plan.her.x + plan.size / 2 + plan.side * plan.size * 0.4,
    y: plan.her.y + plan.size * 0.64,
  }
}

/** How high a monster's blow lands on her shield: the shockwave at its foot, the rest at its middle. */
function strikeYOf(plan: BattlePlan, k: number): number {
  return MONSTERS[plan.monsters[k]!.kind].attack === 'wave'
    ? plan.ground - 4 * plan.scale
    : shieldAt(plan).y
}

/** How high a monster's feet are off the taskbar (the imp flies). */
const liftOf = (plan: BattlePlan, kind: MonsterKind) =>
  MONSTERS[kind].flies ? BATTLE.flyHeight * plan.scale : 0

/** Where a monster is hit: its middle, standing (or flying) where it stopped. */
function targetOf(plan: BattlePlan, k: number): Point {
  const { kind, stop } = plan.monsters[k]!
  return { x: stop, y: plan.ground - liftOf(plan, kind) - MONSTERS[kind].middle * artPixel(plan) }
}

/** Where a monster's blow leaves it, where it stopped. */
function launchOf(plan: BattlePlan, k: number): Point {
  const { kind, stop } = plan.monsters[k]!
  const { from } = MONSTERS[kind]
  return {
    x: stop - plan.side * from.x * artPixel(plan),
    y: plan.ground - liftOf(plan, kind) - from.y * artPixel(plan),
  }
}

/** Where the imp's fire is as it calls it up: over its head, between its hands. */
function overheadOf(plan: BattlePlan, k: number): Point {
  const { kind, stop } = plan.monsters[k]!
  return {
    x: stop - plan.side * 3 * artPixel(plan),
    y: plan.ground - liftOf(plan, kind) - 44 * artPixel(plan),
  }
}

/**
 * Each monster's moments (ms): on, at its stop, winding up, attacking, its blow away, landing on
 * her shield, her shield down; her cast at it, her bolt away, it's hit, knocked flying, and gone.
 */
interface Moments {
  enter: number
  arrive: number
  windup: number
  release: number
  launch: number
  impact: number
  lowered: number
  cast: number
  bolt: number
  hit: number
  knocked: number
  gone: number
}

/** A burst of something at a moment (an effect: see Effect), worked out with the timetable. */
type Event = Omit<Effect, 'age'> & { at: number }

const timetables = new WeakMap<BattlePlan, { moments: Moments[]; events: Event[] }>()

/** A number from 0 to 1 for each whole number, the same every time (for effects' scatter). */
const seedOf = (n: number) => {
  const x = Math.sin(n * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

function timetableOf(plan: BattlePlan): { moments: Moments[]; events: Event[] } {
  const known = timetables.get(plan)
  if (known) return known
  const wand = wandAt(plan)
  const shield = shieldAt(plan)
  const toward = -plan.side as 1 | -1 // toward her, from them
  const events: Event[] = []
  let free = BATTLE.noticeMs // when she can cast next
  let next = BATTLE.noticeMs * 0.5 // when the next comes on
  const moments = plan.monsters.map((monster, k): Moments => {
    const shape = MONSTERS[monster.kind]
    const enter = next
    const arrive = enter + monster.walk
    // Squaring up to her, but not winding up till she's done with the last one.
    const windup = Math.max(arrive + BATTLE.tauntMs, free)
    const release = windup + shape.windupMs
    const launch = release + shape.strike * BATTLE.attackMs
    const from = launchOf(plan, k)
    const flight =
      (Math.hypot(shield.x - from.x, shield.y - from.y) / (shape.speed * plan.scale)) * 1000
    const impact = launch + flight
    const lowered = impact + BATTLE.guardMs
    const cast = lowered + BATTLE.counterMs
    free = cast + BATTLE.castMs
    const bolt = cast + BATTLE.launchMs
    const target = targetOf(plan, k)
    const hit =
      bolt +
      (Math.hypot(target.x - wand.x, target.y - wand.y) / (BATTLE.boltSpeed * plan.scale)) * 1000
    const knocked = hit + BATTLE.hitStopMs
    const gone = knocked + BATTLE.flyMs
    const seed = (n: number) => seedOf(k * 97 + n)
    // Dust as it comes: where the slime lands from each hop, under the brute's feet each stride.
    if (!shape.flies) {
      const steps = monster.walk / shape.stepMs
      const plants = monster.kind === 'slime' ? [0.65] : [0, 0.5]
      for (let i = 0; i < steps; i++) {
        for (const plant of plants) {
          const at = enter + (i + plant) * shape.stepMs
          if (at > arrive) continue
          const x = walkX(plan, k, at - enter)
          events.push({
            kind: 'dust',
            at,
            ms: 420,
            x,
            y: plan.ground,
            way: toward,
            seed: seed(i * 2 + plant * 2),
            size: 0.6,
          })
        }
      }
    }
    // Its blow leaving it, and landing on her shield.
    const blow = { at: launch, x: from.x, y: from.y, way: toward, seed: seed(50) }
    if (shape.attack === 'glob') events.push({ ...blow, kind: 'spit', ms: 320, size: 1 })
    if (shape.attack === 'wave') {
      events.push({ ...blow, kind: 'slam', ms: 700, size: 1, shake: 3 })
    }
    if (shape.attack === 'fireball') events.push({ ...blow, kind: 'flare', ms: 300, size: 1 })
    events.push({
      kind: shape.attack === 'glob' ? 'splash' : shape.attack === 'wave' ? 'spores' : 'explosion',
      at: impact,
      ms: 650,
      x: shield.x,
      y: strikeYOf(plan, k),
      way: plan.side as 1 | -1,
      seed: seed(51),
      size: 1,
      shake: 2,
    })
    // Her bolt leaving her hand, bursting on it, and bits of it flying as it's knocked away.
    events.push({
      kind: 'sparkle',
      at: bolt,
      ms: 260,
      x: wand.x,
      y: wand.y,
      way: toward,
      seed: seed(52),
      size: 1,
    })
    events.push({
      kind: 'burst',
      at: hit,
      ms: BATTLE.burstMs,
      x: target.x,
      y: target.y,
      way: plan.side as 1 | -1,
      seed: seed(53),
      size: 1,
      shake: 3,
    })
    events.push({
      kind: monster.kind === 'slime' ? 'goo' : monster.kind === 'toadstool' ? 'crumbs' : 'embers',
      at: knocked,
      ms: 900,
      x: target.x,
      y: target.y,
      way: plan.side as 1 | -1,
      seed: seed(54),
      size: 1,
    })
    // The next comes on to arrive a moment after this one's hit.
    const after = plan.monsters[k + 1]
    if (after) next = Math.max(enter + 800, hit + BATTLE.overlapMs - after.walk)
    return {
      enter,
      arrive,
      windup,
      release,
      launch,
      impact,
      lowered,
      cast,
      bolt,
      hit,
      knocked,
      gone,
    }
  })
  const table = { moments, events }
  timetables.set(plan, table)
  return table
}

const clamp01 = (t: number) => Math.min(1, Math.max(0, t))
const smooth = (t: number) => t * t * (3 - 2 * t)

/** Where a monster coming on is across, `ms` into its walk: the slime moves only in its hops. */
function walkX(plan: BattlePlan, k: number, ms: number): number {
  const monster = plan.monsters[k]!
  const shape = MONSTERS[monster.kind]
  let progress = clamp01(ms / monster.walk)
  if (monster.kind === 'slime') {
    const steps = monster.walk / shape.stepMs
    const c = Math.min(steps, ms / shape.stepMs)
    const hop = Math.floor(c)
    progress = clamp01((hop + smooth(clamp01((c - hop - 0.2) / 0.45))) / steps)
  }
  return plan.edge + (monster.stop - plan.edge) * progress
}

/** How long the battle lasts (ms): until the last monster's gone and her hop's over. */
export function battleLength(plan: BattlePlan): number {
  const last = Math.max(...timetableOf(plan).moments.map((m) => m.gone))
  return last + 300 + BATTLE.cheerMs
}

/**
 * What a monster's doing (see lib/battle/monsters.ts): walking (or flying) on, waiting, winding up,
 * attacking, recovering, hurt (frozen as it's hit), or tumbling (knocked flying).
 */
export type MonsterAction = 'walk' | 'idle' | 'windup' | 'attack' | 'recover' | 'hurt' | 'tumble'

/** A monster at a moment: what it is, where its feet are, which way it faces, and what it's doing. */
export interface MonsterNow {
  kind: MonsterKind
  x: number
  y: number
  facing: 'left' | 'right'
  /** What it's doing, and how far through it (0 to 1; round and round for walking and waiting). */
  action: MonsterAction
  phase: number
  /** Turned in the picture as it tumbles (radians). */
  spin: number
  /** Flashing white, as it's hit. */
  flash: boolean
}

/** A monster's blow in flight (its middle): the imp's fire `held` (0 to 1, growing) before it's thrown. */
export interface Projectile {
  kind: Attack
  x: number
  y: number
  /** Which way it's going (1 right, -1 left), how fast (DIP a second), and how long it's been going (ms). */
  way: 1 | -1
  vx: number
  vy: number
  age: number
  held?: number
}

/**
 * A burst of something (all drawn in lib/battle/effects.ts), `age` ms into its `ms`: dust kicked up;
 * the slime's spit, the brute's slam and the imp's flare as their blows leave them; a splash of
 * goo, a cloud of spores or an explosion of fire as they land on her shield; a sparkle as her bolt
 * leaves her hand and its burst as it hits; goo, crumbs or embers flying off a monster knocked
 * away. Each is thrown `way` (1 right, -1 left), scattered by its `seed` (0 to 1), `size` big, and
 * shakes things `shake` DIP (at her usual size) as it starts.
 */
export interface Effect {
  kind:
    | 'dust'
    | 'spit'
    | 'slam'
    | 'flare'
    | 'splash'
    | 'spores'
    | 'explosion'
    | 'sparkle'
    | 'burst'
    | 'goo'
    | 'crumbs'
    | 'embers'
  x: number
  y: number
  age: number
  ms: number
  way: 1 | -1
  seed: number
  size: number
  shake?: number
}

/** A moment of the battle. */
export interface BattleFrame {
  /** Her pose (she stays where she stands), and how far a blow has pushed her across (DIP). */
  her: { pose: Pose; push: number }
  monsters: MonsterNow[]
  projectiles: Projectile[]
  /**
   * Her shield: where (its middle), facing which way, how far up (0 to 1), ms since a blow landed
   * on it, and how high that blow lands (the shockwave at its foot, the others at its middle).
   */
  shield: {
    x: number
    y: number
    way: 1 | -1
    up: number
    struck: number | null
    strikeY: number
  } | null
  /** Her bolts in flight (their middles), which way they're going, and how long they've been going. */
  bolts: { x: number; y: number; way: 1 | -1; age: number }[]
  effects: Effect[]
  /** How far everything's shaken this moment (DIP, across and down). */
  shake: Point
  done: boolean
}

/** The battle `t` ms in. */
export function battleFrame(plan: BattlePlan, t: number): BattleFrame {
  const { moments, events } = timetableOf(plan)
  const way = plan.side === 1 ? 'right' : 'left'
  const done = t >= battleLength(plan)
  const lastGone = Math.max(...moments.map((m) => m.gone))
  const shieldMoment = moments.find((m) => t >= m.launch + BATTLE.reactMs && t < m.lowered)
  const casting = moments.some((m) => t >= m.cast && t < m.cast + BATTLE.castMs)
  const pose: Pose = done
    ? 'idle'
    : t < BATTLE.noticeMs
      ? 'startle'
      : casting
        ? `cast-${way}`
        : shieldMoment
          ? `block-${way}`
          : t >= lastGone + 300
            ? 'hop'
            : `ready-${way}`
  // Pushed back as a blow lands: quickly, then easing back.
  let push = 0
  for (const m of moments) {
    const age = t - m.impact
    if (age < 0 || age > BATTLE.pushMs) continue
    const amount = age < 50 ? age / 50 : (1 - (age - 50) / (BATTLE.pushMs - 50)) ** 2
    push = -plan.side * BATTLE.push * plan.scale * amount
  }
  const monsters: MonsterNow[] = []
  const projectiles: Projectile[] = []
  const bolts: BattleFrame['bolts'] = []
  const wand = wandAt(plan)
  const shield = shieldAt(plan)
  const facing = plan.side === 1 ? 'left' : 'right'
  const toward = -plan.side as 1 | -1
  moments.forEach((m, k) => {
    const monster = plan.monsters[k]!
    const shape = MONSTERS[monster.kind]
    const lift = liftOf(plan, monster.kind)
    const ground = plan.ground - lift
    if (t >= m.enter && t < m.gone) {
      const now = (
        action: MonsterAction,
        phase: number,
        x = monster.stop,
        y = ground,
      ): MonsterNow => ({
        kind: monster.kind,
        x,
        y,
        facing,
        action,
        phase,
        spin: 0,
        flash: false,
      })
      const cycle = (from: number, ms: number) => ((((t - from) / ms) % 1) + 1) % 1
      if (t < m.arrive)
        monsters.push(now('walk', cycle(m.enter, shape.stepMs), walkX(plan, k, t - m.enter)))
      else if (t < m.windup) monsters.push(now('idle', cycle(m.arrive, shape.idleMs)))
      else if (t < m.release) monsters.push(now('windup', (t - m.windup) / shape.windupMs))
      else if (t < m.release + BATTLE.attackMs)
        monsters.push(now('attack', (t - m.release) / BATTLE.attackMs))
      else if (t < m.release + BATTLE.attackMs + BATTLE.recoverMs) {
        monsters.push(now('recover', (t - m.release - BATTLE.attackMs) / BATTLE.recoverMs))
      } else if (t < m.hit) monsters.push(now('idle', cycle(m.release, shape.idleMs)))
      else if (t < m.knocked)
        monsters.push({ ...now('hurt', 0), flash: t < m.hit + BATTLE.flashMs })
      else {
        // Knocked back the way it came, tumbling, in an arc, off the screen.
        const u = (t - m.knocked) / BATTLE.flyMs
        monsters.push({
          ...now(
            'tumble',
            cycle(m.knocked, BATTLE.tumbleMs),
            monster.stop + (plan.edge - monster.stop) * (1 - (1 - u) ** 1.6),
            ground - BATTLE.knockHeight * plan.scale * 4 * u * (1 - u),
          ),
          spin: plan.side * u * Math.PI * 2.5,
        })
      }
    }
    // Its blow: the imp's fire called up over its head and thrown; then in flight to her shield.
    if (shape.attack === 'fireball' && t >= m.windup + shape.windupMs * 0.3 && t < m.launch) {
      const over = overheadOf(plan, k)
      const from = launchOf(plan, k)
      const thrown = clamp01((t - m.release) / (m.launch - m.release))
      projectiles.push({
        kind: 'fireball',
        x: over.x + (from.x - over.x) * smooth(thrown),
        y: over.y + (from.y - over.y) * smooth(thrown),
        way: toward,
        vx: 0,
        vy: 0,
        age: t - (m.windup + shape.windupMs * 0.3),
        held: clamp01((t - m.windup - shape.windupMs * 0.3) / (shape.windupMs * 0.6)),
      })
    }
    if (t >= m.launch && t < m.impact) {
      const from = launchOf(plan, k)
      const u = (t - m.launch) / (m.impact - m.launch)
      const to = { x: shield.x, y: shape.attack === 'wave' ? plan.ground : strikeYOf(plan, k) }
      const arc = shape.attack === 'glob' ? BATTLE.arcHeight * plan.scale * 4 * u * (1 - u) : 0
      const seconds = (m.impact - m.launch) / 1000
      const rise = shape.attack === 'glob' ? BATTLE.arcHeight * plan.scale * 4 * (1 - 2 * u) : 0
      projectiles.push({
        kind: shape.attack,
        x: from.x + (to.x - from.x) * u,
        y: from.y + (to.y - from.y) * u - arc,
        way: toward,
        vx: (to.x - from.x) / seconds,
        vy: (to.y - from.y - rise) / seconds,
        age: t - m.launch,
      })
    }
    if (t >= m.bolt && t < m.hit) {
      const target = targetOf(plan, k)
      const u = (t - m.bolt) / (m.hit - m.bolt)
      bolts.push({
        x: wand.x + (target.x - wand.x) * u,
        y: wand.y + (target.y - wand.y) * u,
        way: plan.side,
        age: t - m.bolt,
      })
    }
  })
  const effects: Effect[] = []
  let shaking = 0
  for (const event of events) {
    const { at, ...effect } = event
    const age = t - at
    if (age < 0 || age >= event.ms) continue
    effects.push({ ...effect, age })
    if (event.shake) shaking = Math.max(shaking, event.shake * plan.scale * (1 - age / 260))
  }
  const shake =
    shaking > 0
      ? {
          x: Math.round(Math.sin(t * 0.11) * shaking),
          y: Math.round(Math.cos(t * 0.13) * shaking * 0.6),
        }
      : { x: 0, y: 0 }
  return {
    her: { pose, push },
    monsters,
    projectiles,
    shield: shieldMoment
      ? {
          ...shield,
          way: plan.side,
          up:
            smooth(clamp01((t - shieldMoment.launch - BATTLE.reactMs) / BATTLE.shieldMs)) *
            (t > shieldMoment.lowered - 90 ? clamp01((shieldMoment.lowered - t) / 90) : 1),
          struck: t >= shieldMoment.impact ? t - shieldMoment.impact : null,
          strikeY: strikeYOf(plan, moments.indexOf(shieldMoment)),
        }
      : null,
    bolts,
    effects,
    shake,
    done,
  }
}
