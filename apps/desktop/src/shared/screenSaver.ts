// The screen saver, from the icon beside her: every screen fades to white, then a scene fades in
// out of the white. On her screen, a pixel sunset over rolling hills, with her standing on the
// nearest, her back to us, watching it; on the others, stars falling through the night sky.
// Moving the mouse, clicking or pressing a key ends it: the scenes fade away and she's back.
// Shared by the main process (which opens and closes its windows) and their page.

export const SCREEN_SAVER = {
  /** Every screen fades to white over this long (ms)... */
  whiteMs: 1_500,
  /** ...then its scene fades in out of the white over this long. */
  sceneMs: 3_500,
  /** Woken, the scenes fade away over this long, back to the desktop, and she forms again. */
  fadeOutMs: 800,
  /**
   * The mouse moving less than this far (DIPs) doesn't wake it: a bump of the desk. Measured from
   * where it last came to rest (see pointerWaker).
   */
  wakeMove: 30,
  /** The mouse still for this long (ms) has come to rest: the next move is measured from there. */
  restMs: 500,
  /** Its window losing the focus wakes it too, but not this soon after it opens (ms). */
  blurGraceMs: 1_000,
} as const

/** Which scene a screen shows: hers, the sunset, or the others', the starfall. */
export type SaverScene = 'sunset' | 'stars'

/**
 * Tells, move by move, whether the mouse has gone far enough to wake the screen saver: more than
 * `wakeMove` from where it last came to rest. A bump moves it a little and stops, and the next bump
 * is measured from where that one left it, so bumps never add up to a wake; moving it on purpose
 * does.
 */
export function pointerWaker(
  limits: { wakeMove: number; restMs: number } = SCREEN_SAVER,
): (x: number, y: number, now: number) => boolean {
  let rest: { x: number; y: number } | null = null
  let last = 0
  return (x, y, now) => {
    if (!rest || now - last > limits.restMs) rest = { x, y }
    last = now
    return Math.hypot(x - rest.x, y - rest.y) > limits.wakeMove
  }
}
