# Shared code and the preload bridge

[← Code Guide](CODE_GUIDE.md)

The app runs as two kinds of process: the **main process** (Node.js, which owns the windows,
files, the Google sign-in and Gmail, and handing questions to Claude Desktop) and a **renderer**
for each window (Chromium, which draws the React UI). They talk over **IPC** (inter-process
communication): one side sends a message on a named _channel_ and the other side listens on it.
`src/shared` holds the TypeScript both sides must agree on (window sizes, the character's poses
and spells, the screen saver's timings, action names, Google's apps, data shapes and the list of
channels), imported as `@shared/...` and bundled into each part. `src/preload/index.ts` is the
small script that turns that list of channels into `window.assist`, the only way a page can reach
the main process.

## `src/shared/geometry.ts`: sizes and positions

Every size and offset the bubble and the panel use, plus a few helpers built on them. The main
process uses these numbers to size and place the two windows (`src/main/index.ts` and
`src/main/bubble/layout.ts`). The renderer uses the same numbers to place elements inside those
windows (`ActionStack.tsx`, `ChatBox.tsx`, `SettingsMenu.tsx`, `SpellsMenu.tsx`). Because both
read one file, a window can never be the wrong size for what is drawn in it.

The character comes in several sizes, which the user picks under Size in the settings menu (the
gear icon). A size is a _scale_: a multiple of her usual size, such as 2 for twice as big. The fixed
numbers in `UI` are her usual size (a scale of 1), and the helpers further down
(`bubbleMetrics()`, `panelLayout()` and the rest) take a scale and work out the sizes and offsets
for it. The bubble's box, its padding and the headroom above it grow with her; the action icons,
the chat card and the gaps between things stay the same size.

All values are **DIPs** (device-independent pixels): pixels before Windows display scaling. On a
display scaled to 150%, one DIP is 1.5 real pixels. Electron's window and screen functions and
the page's CSS pixels both work in DIPs, so one number means the same thing on both sides.

The key idea is that the panel's layout is measured from the corner the bubble sits in, not from
the top-left of the window. That way one set of numbers works in all four screen corners. (The
bubble is now a character that only ever stands near one of the two bottom corners, but the
layout still works from any of the four.)

### `Point`, `Size` and `Rect`

<!-- code: apps/desktop/src/shared/geometry.ts#Point,Size,Rect -->

[`src/shared/geometry.ts`, lines 1–14](../../apps/desktop/src/shared/geometry.ts#L1-L14)

```ts
// Geometry shared by the main process (which sizes and moves windows) and the renderer (which
// positions elements inside them). All values are DIPs (device-independent pixels).

export interface Point {
  x: number
  y: number
}

export interface Size {
  width: number
  height: number
}

export interface Rect extends Point, Size {}
```

<!-- /code -->

Plain shapes for positions and sizes, used all over the main process and the renderer.

- `export interface Rect extends Point, Size {}`: an interface can extend several others. `Rect`
  adds nothing of its own; it is `x`, `y`, `width` and `height` together, the same shape
  Electron uses for window bounds, so a `Rect` can be passed straight to `win.setBounds()` (see
  `src/main/bubble/windows.ts`).

### `Corner`, `isLeftCorner()` and `isTopCorner()`

<!-- code: apps/desktop/src/shared/geometry.ts#Corner,isLeftCorner,isTopCorner -->

[`src/shared/geometry.ts`, lines 23–30](../../apps/desktop/src/shared/geometry.ts#L23-L30)

```ts
/**
 * A screen corner. The character lives near a bottom one; the panel lays itself out from the
 * bubble's corner (any of the four) to open toward the screen's middle.
 */
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export const isLeftCorner = (corner: Corner): boolean => corner.endsWith('left')

export const isTopCorner = (corner: Corner): boolean => corner.startsWith('top')
```

<!-- /code -->

`Corner` is a _union of string literals_: a value of this type can only be one of those four
strings, and TypeScript rejects anything else at compile time. As the comment says, the
character lives near one of the two bottom corners, standing on the taskbar, so in practice the
corner is always `bottom-left` or `bottom-right` (the round bubble she replaced could rest in any
of the four); the panel's layout still handles all four. Everything else opens toward the middle
of the screen from the corner. The two helpers
answer "which side is the bubble on?", which is all the layout code needs in order to mirror
itself.

- `corner.endsWith('left')`: every name is "vertical-horizontal", so the horizontal side is the
  end of the string and the vertical side is the start.
- Callers: `restPosition()`, `insetAt()` and `panelWindowBounds()` in
  `src/main/bubble/layout.ts`; `bottomOf()` and `walkTo()` in `BubbleController.ts` (turning a
  saved top corner into the bottom one, and choosing which way the character faces as it walks);
  `anchored()` in `src/renderer/src/lib/anchor.ts`, which turns an offset into CSS `left`/`right`
  and `top`/`bottom`; `ActionStack` and `ChatBox` in `src/renderer/src/components` (which way the
  icons stack and where a toast goes); and `BubbleView` (which way the character faces while she
  stands).

### `UI`

<!-- code: apps/desktop/src/shared/geometry.ts#UI -->

[`src/shared/geometry.ts`, lines 32–59](../../apps/desktop/src/shared/geometry.ts#L32-L59)

```ts
export const UI = {
  /** Gap between the character and the side of the work area when it's right in its corner. */
  edgeMargin: 16,
  /** The bubble's box, which its position is measured from (its top-left corner). */
  bubbleSize: 80,
  /**
   * The bubble's window is this much bigger than the box on every side. The character is drawn
   * across the whole window, its feet on the window's bottom edge.
   */
  bubblePad: 8,
  /**
   * And this much taller again, above that: room for her hat when she rises off the taskbar (a
   * hop, levitating, being carried), which would otherwise go out of the top of her window.
   */
  bubbleHeadroom: 8,
  /** Space between the bubble and the chat card / action stack. */
  gap: 12,
  /** The chat card. It starts as just the text box and grows away from the bubble to this height. */
  panelWidth: 400,
  panelMaxHeight: 520,
  /** Room beyond the chat card for a toast message, even when the card is at full height. */
  toastRoom: 40,
  actionSize: 40,
  actionGap: 8,
  /** Room for drop shadows along the panel window's far edges. */
  shadowPad: 16,
  settingsMenuWidth: 248,
} as const
```

<!-- /code -->

Every fixed measurement of the UI in one object, in DIPs. The character's measurements
(`bubbleSize`, `bubblePad` and `bubbleHeadroom`) are for her usual size; `bubbleMetrics()` below
scales them.

- `as const`: makes the object read-only and keeps each value's exact type (`80` rather than
  `number`). Nothing can change these numbers at runtime by accident.
- `edgeMargin: 16`: as the comment says, how far the character stands from the side of the work
  area when it's right in its corner (`restPosition()` in `src/main/bubble/layout.ts`).
- `bubbleSize: 80`: the bubble's box, which positions are measured from. It started as the size of
  the round bubble she replaced (56); at 80, the box and its padding make a window 96 DIPs wide,
  the width of the character's pixel grid, so at her usual size each of her pixels is one DIP.
- `bubblePad: 8`: the bubble's window is this much bigger than the box on every side. As the
  comment says, the character is drawn across the whole window, and `restPosition()` uses
  `bubblePad` to put the window's bottom edge, where the character's feet are, on the taskbar.
- `bubbleHeadroom: 8`: as the comment says, the window is this much taller again, above the
  padding over her box: room for her hat when she rises off the taskbar (at the top of a hop,
  levitating, or carried by the mouse). Without it, the tip of her hat went out of the top of the
  window and was cut off. Her feet stay on the window's bottom edge, so the extra room is all at
  the top: at her usual size the window is 96 wide and 104 tall. The rig draws 8 rows more above
  her grid to match (`HEADROOM` in `character/rig.ts`).
- `panelWidth: 400` and `panelMaxHeight: 520`: the chat card's width and its tallest height.
  `ChatBox.tsx` sets them as the card's CSS `width` and `maxHeight`; the card starts as just the
  text box and grows as the conversation fills it.
- `toastRoom: 40`: toasts ("Screenshot saved") appear just outside the card, on the side away
  from the screen edge. The window keeps this much room for them even when the card is full height.
- `actionSize: 40` and `actionGap: 8`: the round action icons and the space between them
  (`ActionStack.tsx`).
- `shadowPad: 16`: transparent room along the panel window's far edges so shadows there aren't
  cut off.

### `BUBBLE_BOX`

<!-- code: apps/desktop/src/shared/geometry.ts#BUBBLE_BOX -->

[`src/shared/geometry.ts`, lines 61–65](../../apps/desktop/src/shared/geometry.ts#L61-L65)

```ts
/**
 * The bubble window is the bubble plus its padding on every side (and its headroom above, see
 * bubbleMetrics).
 */
export const BUBBLE_BOX = UI.bubbleSize + UI.bubblePad * 2
```

<!-- /code -->

The bubble window's width at her usual size: 80 + 8 + 8 = 96. As the comment says, the window is
also taller than that by her headroom, so it's 96 + 8 = 104 tall; `bubbleMetrics()` below gives
both numbers for her scale (it multiplies this one by the scale as `box`, and adds `headroom`).
`start()` in `src/main/index.ts` creates the bubble window from them, and `bubbleWindowBounds()` in
`src/main/bubble/layout.ts` places it and sizes it for her scale. So the window moves as she
walks, and changes size only when she does. At her usual size, `BubbleView`'s button and the
`Character` drawing are 96 DIPs wide and 104 tall too, filling the window: the character's grid of
pixels, 96 wide (`SPRITE_SIZE` in `character/sprite.ts`) and 104 tall with the 8 rows of headroom
above it (`SPRITE_HEADROOM`), one pixel a DIP.

### `CHARACTER_SIZES` and `DEFAULT_SIZE`

<!-- code: apps/desktop/src/shared/geometry.ts#CHARACTER_SIZES,DEFAULT_SIZE -->

[`src/shared/geometry.ts`, lines 67–72](../../apps/desktop/src/shared/geometry.ts#L67-L72)

```ts
/**
 * The sizes she comes in, as multiples of her usual size (1): from half as big to six times as
 * big. Each keeps every measurement below a whole number of DIPs.
 */
export const CHARACTER_SIZES = [0.5, 0.75, 1, 1.5, 2, 3, 4, 5, 6] as const

export const DEFAULT_SIZE = 1
```

<!-- /code -->

The sizes she comes in, and the one she starts at.

- `CHARACTER_SIZES`: as the comment says, multiples of her usual size, from half as big (0.5) to six
  times as big (6). `as const` keeps the exact numbers, and makes the list read-only. Each one keeps
  the bubble's measurements whole numbers of DIPs (at 0.75 the box is 60, its padding 6 and its
  window 72), so the window never lands between two pixels. Size in the settings menu
  (`SizeControl.tsx`) steps through this list, `registerIpc()` in `src/main/ipc.ts` refuses any
  other number, and `snapSize()` below rounds anything else to one of these.
- `DEFAULT_SIZE = 1`: her usual size, used until the user picks another. It is also the default
  for every `scale` parameter below, so code that doesn't care about her size (or a test) can
  leave it out.

### `CharacterSize`

<!-- code: apps/desktop/src/shared/geometry.ts#CharacterSize -->

[`src/shared/geometry.ts`, lines 74–78](../../apps/desktop/src/shared/geometry.ts#L74-L78)

```ts
/** How big she is, and the biggest she can be on her screen (see largestSize). */
export interface CharacterSize {
  scale: number
  max: number
}
```

<!-- /code -->

How big she is now (`scale`), and the biggest she can be on the display she's on (`max`, from
`largestSize()` below). `BubbleController.size` builds it in the main process; it travels to the
pages in `AppState.size` and on `assist:size-changed`, and `window.assist.character.setSize()`
answers with it. The size
menu needs both numbers: `scale` to show, and `max` to know when to grey out Bigger.

### `snapSize()`

<!-- code: apps/desktop/src/shared/geometry.ts#snapSize -->

[`src/shared/geometry.ts`, lines 80–86](../../apps/desktop/src/shared/geometry.ts#L80-L86)

```ts
/** The nearest of CHARACTER_SIZES to `scale` (a saved size from an older version, say). */
export function snapSize(scale: number): number {
  if (!Number.isFinite(scale)) return DEFAULT_SIZE
  return CHARACTER_SIZES.reduce((best, size) =>
    Math.abs(size - scale) < Math.abs(best - scale) ? size : best,
  )
}
```

<!-- /code -->

As the comment says, the one of `CHARACTER_SIZES` nearest to any number, such as a size saved by
an older version with a different list.

- `if (!Number.isFinite(scale)) return DEFAULT_SIZE`: `NaN` (from text that isn't a number, say)
  or infinity means her usual size.
- `CHARACTER_SIZES.reduce(...)`: goes through the list keeping whichever size is closest so far.
  With no starting value, `reduce()` starts from the first size (0.5). On a tie the smaller size,
  which came first, is kept, because only a strictly closer size replaces it.
- Callers: `BubbleController` (the saved size it starts with, and every size it's asked for), and
  `ClonesView`, which reads her size from its window's address.

### `bubbleMetrics()`

<!-- code: apps/desktop/src/shared/geometry.ts#bubbleMetrics -->

[`src/shared/geometry.ts`, lines 88–105](../../apps/desktop/src/shared/geometry.ts#L88-L105)

```ts
/**
 * The bubble at a size: its box, the padding round it, its window's width (box plus padding,
 * `box`) and the room above that for her hat (`headroom`, so the window is `box` + `headroom`
 * tall).
 */
export function bubbleMetrics(scale: number = DEFAULT_SIZE): {
  size: number
  pad: number
  box: number
  headroom: number
} {
  return {
    size: UI.bubbleSize * scale,
    pad: UI.bubblePad * scale,
    box: BUBBLE_BOX * scale,
    headroom: UI.bubbleHeadroom * scale,
  }
}
```

<!-- /code -->

As the comment says, the bubble's four measurements at a size: `size`, the box (80 × scale);
`pad`, the padding round it (8 × scale); `box`, the whole window's width (96 × scale); and
`headroom`, the room above for her hat (8 × scale), so the window is `box + headroom` tall (104 ×
scale). Everything that places or draws her at her size starts here: the layout functions in
`src/main/bubble/layout.ts`, `start()` in `src/main/index.ts` (the window's first size),
`BubbleController`, `BubbleView` (the size of its button and drawing) and `ClonesView` (the size
of each clone). Note the names: `box` here is the window's width, while elsewhere in the guide
"the box" is the 80-DIP square that positions are measured from (here, `size`).

- `scale: number = DEFAULT_SIZE`: a _default parameter_. Called with no argument, `scale` is 1.
- `headroom: UI.bubbleHeadroom * scale`: like the others, it grows with her, so at twice her size
  there are 16 DIPs above her padding, and her hat has room in the same proportion at every size.

### `PanelLayout` and `panelLayout()`

<!-- code: apps/desktop/src/shared/geometry.ts#PanelLayout,panelLayout -->

[`src/shared/geometry.ts`, lines 107–130](../../apps/desktop/src/shared/geometry.ts#L107-L130)

```ts
/**
 * Where things sit inside the panel window, for her size. The panel window shares one corner with
 * the bubble window (the corner of the screen the bubble is in), and these offsets are measured
 * from that corner: `X` across, `Y` away from the screen edge. So the same numbers work in every
 * corner. The bigger she is, the further out the chat card and the action stack sit.
 */
export interface PanelLayout {
  actionsX: number
  actionsY: number
  chatX: number
  chatY: number
  settingsX: number
}

export function panelLayout(scale: number = DEFAULT_SIZE): PanelLayout {
  const { size, pad } = bubbleMetrics(scale)
  return {
    actionsX: pad + (size - UI.actionSize) / 2,
    actionsY: pad + size + UI.gap,
    chatX: pad + size + UI.gap,
    chatY: pad,
    settingsX: pad + (size + UI.actionSize) / 2 + UI.actionGap,
  }
}
```

<!-- /code -->

Where the parts of the panel (the action icons, the chat card, and the settings and spells menus)
sit inside the panel window, for her size. The panel window and the bubble window share one corner:
in the bottom-right of the screen, their bottom-right corners are in the same place
(`panelWindowBounds()` in `src/main/bubble/layout.ts`). Every offset here is measured from that
shared corner: `X` across, `Y` away from the screen edge (upward in a bottom corner, downward in a
top corner). In the renderer, `anchored()` (`src/renderer/src/lib/anchor.ts`) turns an `(X, Y)`
pair into CSS `right`/`bottom`, `left`/`top` and so on, so the same numbers mirror into every
corner. As the comment says, the bigger she is, the further out the chat card and the action stack
sit: they are placed beside and above her box, which grows with her.

`PanelView` works out `panelLayout(scale)` for her current size and passes it to `ChatBox`,
`ActionStack`, `SettingsMenu` and `SpellsMenu` as their `layout`; `panelWindowSize()` below uses it
for the window's size.

Here is the bottom-right case with four icons (not to scale; the other corners are mirror
images):

```text
+-----------------------------------------------------+
|  +------------------------------+                   |
|  |                              |                   |
|  |  chat card                   |        [ icon 4 ] |
|  |  (grows upward,              |        [ icon 3 ] |
|  |   at most 520 tall)          |        [ icon 2 ] |
|  |                              |        [ icon 1 ] |
|  |  [ text box ]                |                   |
|  +------------------------------+        ( bubble ) |
+-----------------------------------------------------+
```

The numbers below are at her usual size (a scale of 1), where `size` is 80 and `pad` is 8:

- `const { size, pad } = bubbleMetrics(scale)`: the box and its padding at this size. A
  _destructuring_ assignment takes those two fields out of the object into variables of the same
  names.
- `actionsX: pad + (size - UI.actionSize) / 2`: 8 + 20 = 28, which centres the 40-DIP icons on the
  80-DIP box.
- `actionsY: pad + size + UI.gap`: 100. The first icon starts one gap beyond the box.
- `chatX: pad + size + UI.gap`: also 100. The chat card starts one gap to the side of the box,
  toward the middle of the screen.
- `chatY: pad`: 8, so the card's near edge is level with the box's near edge.
- `settingsX: pad + (size + UI.actionSize) / 2 + UI.actionGap`: 8 + 60 + 8 = 76. The first two
  terms reach the far side of the icon column; one more `actionGap` puts the menu just beside its
  icon. The settings menu and the spells menu both use it. Their other coordinate depends on where
  their icon is in the stack, so it comes from `actionOffset()` instead.

At twice her size (`size` 160, `pad` 16), the icons start 16 + 60 = 76 across (still centred on
her box) and 16 + 160 + 12 = 188 up, and the chat card starts 188 across.

### `actionStackHeight()` and `actionOffset()`

<!-- code: apps/desktop/src/shared/geometry.ts#actionStackHeight,actionOffset -->

[`src/shared/geometry.ts`, lines 132–139](../../apps/desktop/src/shared/geometry.ts#L132-L139)

```ts
export function actionStackHeight(actionCount: number): number {
  return actionCount > 0 ? actionCount * UI.actionSize + (actionCount - 1) * UI.actionGap : 0
}

/** Distance from the bubble's edge of the panel window to the near side of the action at `index`. */
export function actionOffset(index: number, scale: number = DEFAULT_SIZE): number {
  return panelLayout(scale).actionsY + index * (UI.actionSize + UI.actionGap)
}
```

<!-- /code -->

Two small sums over the icon stack.

- `actionCount > 0 ?`: `n` icons have `n - 1` gaps between them. With no icons the formula
  would give -8, so zero is handled separately. Only `panelWindowSize()` below uses this.
- `panelLayout(scale).actionsY + index * (UI.actionSize + UI.actionGap)`: icon `index` (0 is
  nearest the bubble) starts this far from the bubble's edge of the window, at her size `scale`
  (her usual size if left out). `PanelView.tsx` passes `actionOffset(settingsIndex, scale)` to
  `SettingsMenu` as its `offset`, and `actionOffset(spellsIndex, scale)` to `SpellsMenu`, so each
  menu lines up with its icon wherever the tenant put it in its list.

### `panelWindowSize()`

<!-- code: apps/desktop/src/shared/geometry.ts#panelWindowSize -->

[`src/shared/geometry.ts`, lines 141–149](../../apps/desktop/src/shared/geometry.ts#L141-L149)

```ts
export function panelWindowSize(actionCount: number, scale: number = DEFAULT_SIZE): Size {
  const layout = panelLayout(scale)
  const width = layout.chatX + UI.panelWidth + UI.shadowPad
  const contentHeight = Math.max(
    layout.chatY + UI.panelMaxHeight + UI.toastRoom,
    layout.actionsY + actionStackHeight(actionCount),
  )
  return { width, height: contentHeight + UI.shadowPad }
}
```

<!-- /code -->

How big the panel window must be to hold everything at its largest, for her size `scale`. The
window is created at her usual size (`start()` in `src/main/index.ts`), and
`panelWindowBounds()` in `src/main/bubble/layout.ts` sizes it for her scale whenever it places
it. It never resizes when the chat card grows, so there is no flicker; it changes size only when
she does. The unused parts are transparent and let clicks through to whatever is underneath (the
_click-through_ handled by `useClickThrough()` in the renderer).

The numbers below are at her usual size:

- `const layout = panelLayout(scale)`: the offsets for her size (see above).
- `layout.chatX + UI.panelWidth + UI.shadowPad`: 100 + 400 + 16 = 516 wide.
- `Math.max(`: the height is whichever reaches further from the screen edge: the chat card at
  full height plus room for a toast (8 + 520 + 40 = 568), or the icon stack. With the
  `desktop-wizard` tenant's seven icons the stack is 7 × 40 + 6 × 8 = 328 long and ends at
  100 + 328 = 428, so the card decides and the window is 584 tall. At her usual size the stack only
  matters with 10 or more icons. The bigger she is, the sooner it does: at twice her size, nine
  icons would end at 188 + 424 = 612, beyond the card's 16 + 520 + 40 = 576. Seven end at
  188 + 328 = 516, so the card still decides, and the window is 592 tall (and 188 + 400 + 16 = 604
  wide).

### `largestSize()`

<!-- code: apps/desktop/src/shared/geometry.ts#largestSize -->

[`src/shared/geometry.ts`, lines 151–166](../../apps/desktop/src/shared/geometry.ts#L151-L166)

```ts
/**
 * The biggest of CHARACTER_SIZES she can be on a work area: standing in it with room at the
 * sides, and with the panel (its chat card and every action, above her) fitting on the screen,
 * so Settings can always be reached to make her smaller again.
 */
export function largestSize(workArea: Size, actionCount: number): number {
  const fitting = CHARACTER_SIZES.filter((scale) => {
    const panel = panelWindowSize(actionCount, scale)
    return (
      panel.width <= workArea.width &&
      panel.height <= workArea.height &&
      UI.bubbleSize * scale + 2 * UI.edgeMargin <= workArea.width
    )
  })
  return fitting.at(-1) ?? CHARACTER_SIZES[0]
}
```

<!-- /code -->

The biggest she may be on a display, so she can never be made too big to use. As the comment says,
a size fits a work area when both of these hold:

- `panel.width <= workArea.width && panel.height <= workArea.height`: the panel window at that size
  (`panelWindowSize()`, with all the tenant's icons) fits on the screen. Size is in the settings
  menu, in the panel, so this is what keeps it reachable to make her smaller again.
- `UI.bubbleSize * scale + 2 * UI.edgeMargin <= workArea.width`: her box, with the 16-DIP margin
  on both sides, fits across the work area.

How it does it:

- `CHARACTER_SIZES.filter(...)`: every size that fits. The sizes are smallest first, so
  `fitting.at(-1)` (the last item) is the biggest that fits.
- `?? CHARACTER_SIZES[0]`: if none fits, the smallest (0.5) anyway, so there's always an answer.
- `workArea: Size`: only the width and height matter, so any `Rect` (which has them) can be passed.

`BubbleController` calls it (through its private `largestScale()`) with the work area of the
display she's on, to keep her size to what fits there, and it's the `max` in `CharacterSize`.

## `src/shared/character.ts`: the character's poses

The bubble is drawn as a small character standing on the taskbar, and this file names what she
can be doing: her _pose_. As the comment at the top of the file says, the main process decides the
pose (`BubbleController` in `src/main/bubble/BubbleController.ts`) and the bubble's page animates
it (`Character.tsx` in `src/renderer/src/components`), so both import the names from here. The
pose travels to the page on `assist:pose-changed` and in `AppState.pose`. Besides the things she
does on her own, she has three poses for her spells, whose lengths come from the spells' timings
in `spells.ts` (below), the file's only import. At the end of the file, `VISION` holds the
timetable of one of her habits, and `CLONES` the numbers for her clones, which both sides need too.

### `HABIT_LIST`, `HABITS`, `FIDGETS`, `Pose`, `FIDGET_MS` and `isFidget`

<!-- code: apps/desktop/src/shared/character.ts#HabitKind,Habit,HABIT_LIST,Fidget,HABITS,FIDGETS,Pose,FIDGET_MS,isFidget -->

[`src/shared/character.ts`, lines 6–326](../../apps/desktop/src/shared/character.ts#L6-L326)

```ts
/**
 * What kind of habit it is, which says where it's made: its move in character/moves/ (everyday.ts,
 * charms.ts, magic.ts, toys.ts or visitors.ts) and anything it draws round her in the same-named
 * file in character/props/.
 */
export type HabitKind = 'everyday' | 'charm' | 'magic' | 'toy' | 'visitor'

/** One of her habits (see HABITS). */
export interface Habit {
  /** How long it plays (ms): its move's frames add up to exactly this (the tests check). */
  ms: number
  kind: HabitKind
  /** How likely it is to come up, against 1 for most (the vision is a rare treat); 1 if not given. */
  weight?: number
}

/**
 * Her habits: things she does now and then once she's been left alone a while, each played once,
 * for its `ms` (the main process goes back to idle after it). To add one: an entry here, its move
 * in the file for its kind (character/moves/), and anything it draws round her (character/props/);
 * see docs/CUSTOMIZING.md. Two only come up at certain times (yawn and confetti: see TIMED).
 */
const HABIT_LIST = {
  /** A little jump. */
  hop: { ms: 1200, kind: 'everyday' },
  /** Waves at you. */
  wave: { ms: 2000, kind: 'everyday' },
  /** Stretches her arms up and side to side, yawning. */
  stretch: { ms: 2400, kind: 'everyday' },
  /** A sip of tea. */
  sip: { ms: 3200, kind: 'everyday' },
  /**
   * A light shines down from above and brings a gacha-style hero down to her; she looks up at
   * them in wonder for a moment, then they rise away again (see VISION).
   */
  vision: { ms: 8600, kind: 'charm', weight: 0.2 },
  /** Holds her robe out at the sides and dips in a little curtsy, smiling. */
  curtsy: { ms: 2200, kind: 'everyday' },
  /** Gazes into a crystal ball, which swirls and sparkles, then smiles at what she sees. */
  orb: { ms: 4400, kind: 'charm' },
  /** A flame kindles in her palm, flickers and grows; she blows it out in a curl of smoke. */
  flame: { ms: 3600, kind: 'magic' },
  /** A snowflake grows over her cupped hands, glinting, then bursts into glitter. */
  frost: { ms: 4000, kind: 'magic' },
  /**
   * She points at the ground; sparkles drip down and a flower sprouts, blooms and scatters into
   * sparkles.
   */
  bloom: { ms: 4400, kind: 'magic' },
  /** She traces a star in the air in gold light; it flares, glows and fades away. */
  sigil: { ms: 3600, kind: 'magic' },
  /** Her hands sweep apart overhead, painting a rainbow over her, which shimmers and fades. */
  rainbow: { ms: 4000, kind: 'magic' },
  /** Reads her spellbook (and smiles at something in it). */
  read: { ms: 4000, kind: 'everyday' },
  /** A little spell, sparkles circling her hand. */
  spell: { ms: 2400, kind: 'charm' },
  /** Floats up over a glowing magic circle, hovers with her eyes shut, and settles. */
  levitate: { ms: 3600, kind: 'charm' },
  /** Sits on the taskbar, her robe spread round her, swaying, then gets up. */
  sit: { ms: 6000, kind: 'everyday' },
  /** Spins round three times, her robe flaring out, and lands smiling. */
  twirl: { ms: 2200, kind: 'everyday' },
  /** Holds up a finger; a little magic butterfly flutters down to it, rests, and flies off. */
  butterfly: { ms: 4800, kind: 'charm' },
  /** Nods off where she stands (floating z's), wakes with a start and looks about. */
  doze: { ms: 5600, kind: 'everyday' },
  /** Glances one way and the other. */
  look: { ms: 2400, kind: 'everyday' },
  /** Juggles three little glowing orbs, then catches them and smiles. */
  juggle: { ms: 4400, kind: 'charm' },
  /** Blows magic bubbles through a little wand ring; they drift up, wobble and pop. */
  bubbles: { ms: 4400, kind: 'charm' },
  /**
   * A will-o'-wisp goes round her twice, behind her and in front, her eyes following it, then
   * flies off; she waves it goodbye.
   */
  wisp: { ms: 4800, kind: 'charm' },
  /** "ah... ah... choo!", and the sneeze bursts into sparkles; a sheepish smile. */
  sneeze: { ms: 3000, kind: 'everyday' },
  /** Her hat floats up off her head and spins, showering sparkles, then settles back. */
  hat: { ms: 3600, kind: 'magic' },
  /** A falling star drops into her cupped hands, glows there, and she tosses it back up. */
  star: { ms: 4400, kind: 'magic' },
  /** A little cloud gathers over her and rains on her; she shoos it and it bursts into sparkles. */
  rain: { ms: 4400, kind: 'magic' },
  /** A flask in her hand bubbles and changes colour; the cork pops and coloured smoke puffs out. */
  potion: { ms: 4000, kind: 'magic' },
  /**
   * Her spellbook floats open in front of her, its pages turning by themselves and glowing letters
   * rising out of it, then closes and vanishes.
   */
  tome: { ms: 4800, kind: 'magic' },
  /**
   * A glowing yo-yo appears in her hand in a sparkle; she spins it down and up on its silver
   * string, swings it round in a loop, and it vanishes in a twinkle.
   */
  yoyo: { ms: 3600, kind: 'toy' },
  /**
   * A little spinning top appears on her palm, spins there, wobbling, and she flicks it up and
   * catches it.
   */
  top: { ms: 3600, kind: 'toy' },
  /**
   * A deck of cards appears in her hand; she springs them in an arc to her other hand and back,
   * then they vanish.
   */
  cards: { ms: 4000, kind: 'toy' },
  /**
   * A paper plane appears in her hand; she throws it, it flies a loop round her (behind her and
   * back in front), and she catches it.
   */
  plane: { ms: 4400, kind: 'toy' },
  /**
   * A bouncy ball appears in her hand; she bounces it on the taskbar, tosses it up high and
   * catches it.
   */
  ball: { ms: 4000, kind: 'toy' },
  /**
   * A little spirit with leaf wings appears beside her in a swirl of sparkles; it flies to her,
   * lands on her palm (hearts), loops round her head, they wave to each other, and it fades.
   */
  spirit: { ms: 6400, kind: 'visitor' },
  /** A big yawn behind her hand, then a sleepy sway (late at night only: see TIMED). */
  /**
   * A kite appears in her hand in a sparkle; she flies it on its string, swooping and dipping, a
   * tug now and then, and reels it back in.
   */
  kite: { ms: 5200, kind: 'toy' },
  /**
   * Fireflies gather round her, glowing and dimming as they circle; one rests in her cupped hands a
   * moment, and they drift away.
   */
  fireflies: { ms: 5600, kind: 'charm' },
  /**
   * A little owl flies in and lands on her outstretched hand; it blinks, turns to look at her and
   * hoots, and flies off over her head as she waves.
   */
  owl: { ms: 6000, kind: 'visitor' },
  yawn: { ms: 3600, kind: 'everyday' },
  /** A cheer and a burst of confetti (Friday evenings only, and often then: see TIMED). */
  confetti: { ms: 3200, kind: 'everyday' },
  /** A little jig, stepping side to side, an arm up and a hand on her hip, then the other. */
  dance: { ms: 3200, kind: 'everyday' },
} satisfies Record<string, Habit>

export type Fidget = keyof typeof HABIT_LIST

/** Her habits, by name (see HABIT_LIST above for what each one is). */
export const HABITS: Readonly<Record<Fidget, Habit>> = HABIT_LIST

/** Her habits' names, in the order above. */
export const FIDGETS = Object.keys(HABIT_LIST) as readonly Fidget[]

/**
 * - `idle`: standing, breathing, blinking now and then.
 * - `walk-left`, `walk-right`: walking along the taskbar (the window moves with her).
 * - `dragged`: dangling while she's dragged, or falling after a drop.
 * - `flung`: thrown, flying through the air, tumbling head over heels, arms and legs flailing.
 * - `splat`: a hard landing: down on her bottom in a puff of dust, her hat knocked down over her
 *   eyes and stars going round her head; she pushes it back up, shakes her head and gets up, with
 *   a sheepish smile (for LANDING.splatMs).
 * - one of the FIDGETS, the SPELL_POSES, the REACTIONS or the HELD_POSES.
 */
export type Pose =
  | 'idle'
  | 'walk-left'
  | 'walk-right'
  | 'dragged'
  | 'flung'
  | 'splat'
  | Fidget
  | SpellPose
  | Reaction
  | HeldPose

/** How long each habit plays (ms): see HABITS. */
export const FIDGET_MS = Object.fromEntries(
  FIDGETS.map((fidget) => [fidget, HABITS[fidget].ms]),
) as Record<Fidget, number>

export const isFidget = (pose: Pose): pose is Fidget =>
  (FIDGETS as readonly string[]).includes(pose)
```

<!-- /code -->

- `HabitKind` and `Habit`: what one habit is: how long it plays (`ms`), what kind it is, and how
  likely (`weight`, 1 if left out). The kind says where it's made: its move in
  `character/moves/` (`everyday.ts`, `charms.ts`, `magic.ts`, `toys.ts` or `visitors.ts`) and
  anything it draws round her in the same-named file in `character/props/`.
- `HABIT_LIST`: the 41 things she does now and then once she's been left alone a while, one entry
  each, its name the key, each described in the comment above it. Ten are magic (`flame`, `frost`,
  `bloom`, `sigil`, `rainbow`, `hat`, `star`, `rain`, `potion`, `tome`), six are toys she summons
  (`yoyo`, `top`, `cards`, `plane`, `ball`, `kite`), and two visitors (`spirit`, `owl`). `vision`
  is rarer than the rest (`weight: 0.2`), and needs more than her own window: the light and the
  little hero it brings down (one of six, `lib/heroes.ts` in the renderer) are drawn in a
  window of their own above her (see `VISION` below); everything else is drawn in her own window.
  `satisfies Record<string, Habit>` checks every entry is a `Habit` while keeping the table's exact
  names, which a type annotation would forget. Its order only matters to the controller's tests,
  whose fixed dice pick by position.
- `Fidget`: `keyof typeof HABIT_LIST`, the table's names: `'hop' | 'wave' | ... | 'dance'`. Adding a
  habit to the table adds it to the type, and every `Record<Fidget, …>` and `Record<Pose, …>` (her
  moves among them) then fails to compile until it's given a value too.
- `HABITS`: the same table, typed as one `Habit` for each `Fidget`, so code can ask any habit for
  its `weight` (which most leave out).
- `FIDGETS`: their names, in the table's order. It's a real list, not only a type, because code goes
  through it: `nextActivity()` in `src/main/bubble/wander.ts` picks one at random, and the tests go
  through every habit.
- `Pose`: the four poses that aren't fidgets, with what each looks like in the comment above it,
  or any `Fidget`, or any `SpellPose` (see the next section). The mode (`Mode` in `types.ts`) says
  what the app is doing; the pose only says how the figure looks. `idle`, the fidgets and the
  spells' poses happen while she stands; `walk-left` and `walk-right` while the main process moves
  her window along the taskbar; `dragged` whenever she's being moved about (dragged, or falling
  after a drop).
- `FIDGET_MS`: how long each habit plays, from 1.2 seconds for the hop to 8.6 for the vision, taken
  from `HABITS`. Both sides use it. The main process waits this long before setting the pose back to
  `idle`, and the frames of each habit's move (`character/moves/` in the renderer) add up to exactly
  the same time, which a test checks, so the pose changes back just as the last frame ends.
- `isFidget`: whether a pose is one of the fidgets, that is, whether `FIDGETS` includes it.
  `FIDGETS as readonly string[]` lets `includes()` take any pose (on the list's own type it would
  only take a `Fidget`, which is the very thing being checked). The return type, `pose is Fidget`,
  is a _type guard_: where it returns true, TypeScript treats `pose` as a `Fidget`, so
  `FIDGET_MS[pose]` type-checks without a cast.

### `SPELL_POSES`, `SpellPose`, `SPELL_POSE_MS` and `isSpellPose`

<!-- code: apps/desktop/src/shared/character.ts#SPELL_POSES,SpellPose,SPELL_POSE_MS,isSpellPose -->

[`src/shared/character.ts`, lines 160–180](../../apps/desktop/src/shared/character.ts#L160-L180)

```ts
/**
 * Poses of her own for her spells (src/shared/spells.ts), only when one is cast (for most, she
 * plays one of her habits instead: see CAST_POSE):
 * - `chant`: arms raised, eyes shut, a magic circle under her and her hair and robe lifting, as she
 *   chants (round and round, for as long as the explosion's chant lasts).
 * - `vanish`: she dissolves into white motes that drift up and fade (teleporting; and when the app
 *   is closed), and `appear`: the motes come down and she forms out of them (teleporting; and
 *   when the app starts).
 */
export const SPELL_POSES = ['chant', 'vanish', 'appear'] as const

export type SpellPose = (typeof SPELL_POSES)[number]

/** How long each of her spells' poses lasts (ms). */
export const SPELL_POSE_MS: Record<SpellPose, number> = {
  chant: EXPLOSION.chantMs,
  vanish: TELEPORT.vanishMs,
  appear: TELEPORT.appearMs,
}

export const isSpellPose = (pose: Pose): pose is SpellPose =>
  (SPELL_POSES as readonly string[]).includes(pose)
```

<!-- /code -->

What she does when one of her spells is cast. Unlike the fidgets, she never does these on her own:
the main process plays them on purpose (`BubbleController.act()` and `teleport()`), or, for
`vanish`, as the app closes (`farewell()`).

- `SPELL_POSES`: as the comment says, `chant` (arms raised, eyes shut, a magic circle under her and
  her hair and robe lifting, for as long as the explosion's chant lasts), `vanish` (she dissolves
  into white motes that drift up and fade) and `appear` (the motes come down and she forms out of
  them). Vanishing and appearing are her teleport, and also how she leaves when the app is closed
  and arrives when it starts. Most spells use none of these: as she casts the others, she does one
  of her fidgets instead (her little `spell` for the clones, and for the rest see `CAST_POSE` in
  `spells.ts`). `as const`, as for `FIDGETS`, makes it a list of those exact strings, so
  `SpellPose` can be made from it.
- `SPELL_POSE_MS`: as the comment says, how long each lasts: the chant as long as the explosion's
  (`EXPLOSION.chantMs`, 15 seconds), and vanishing and appearing as long as the teleport's two
  halves (`TELEPORT.vanishMs` and `appearMs`, 0.9 seconds each). The numbers live in `spells.ts`
  with the rest of the spells' timings, so changing one there changes her pose to match. As with
  `FIDGET_MS`, her animations (`character/sprite.ts`) take exactly this long, which a test checks
  for vanishing and appearing; the chant goes round and round until the main process stops it.
- `isSpellPose`: whether a pose is one of these, built just like `isFidget`. `BubbleController`
  uses it to stand her back up (`idle`) when something interrupts a spell, as it does a fidget.

### `VISION`

<!-- code: apps/desktop/src/shared/character.ts#VISION -->

[`src/shared/character.ts`, lines 328–339](../../apps/desktop/src/shared/character.ts#L328-L339)

```ts
/**
 * The `vision` habit's timetable (ms from its start), shared by her animation (sprite.ts) and the
 * window that draws the light and the hero above her (VisionView), so she looks up as it comes:
 * the light fades in, the hero comes down and hovers over her head for five seconds, rises away,
 * and the light fades out.
 */
export const VISION = {
  lightIn: [0, 600],
  descend: [300, 1800],
  ascend: [6800, 8000],
  lightOut: [7900, 8600],
} as const
```

<!-- /code -->

The timetable of her `vision` habit, in milliseconds from its start. As the comment says, two
things share it: her animation (`vision()` in `character/sprite.ts`, played in her own window) and
the window above her that draws the light and the hero (`VisionView.tsx`). Keeping the times in
one place is what makes her look up as the hero comes down, though the two are drawn by different
pages. Each entry is a `[from, to]` pair:

- `lightIn: [0, 600]`: the light fades in over the first 0.6 seconds.
- `descend: [300, 1800]`: the hero comes down the light, from 0.3 to 1.8 seconds, and hovers over
  her head for five seconds.
- `ascend: [6800, 8000]`: it rises away again, from 6.8 to 8 seconds.
- `lightOut: [7900, 8600]`: the light fades out, ending at 8.6 seconds, which is the habit's whole
  length (`FIDGET_MS.vision`). A test checks the hero comes down before it rises, and that the
  light is gone within the habit's time.
- `as const`: keeps each pair a fixed pair of numbers, so `VisionView` can take one apart as
  `[from, to]`.

### `CLONES`

<!-- code: apps/desktop/src/shared/character.ts#CLONES -->

[`src/shared/character.ts`, lines 354–358](../../apps/desktop/src/shared/character.ts#L354-L358)

```ts
/**
 * Her clones (the Clones spell): how many, how long they last (ms), and how long they take to
 * fade in and out at either end.
 */
export const CLONES = { count: 10, durationMs: 30_000, fadeMs: 400 } as const
```

<!-- /code -->

The numbers behind her Clones spell, which fills the taskbar with copies of her for a while. As
the comment says:

- `count: 10`: how many clones there are.
- `durationMs: 30_000`: how long they last, 30 seconds. (`_` is just a separator that makes long
  numbers easier to read.) The main process closes their window after this long (`Clones` in
  `src/main/bubble/clones.ts`).
- `fadeMs: 400`: how long they take to fade in at the start and out at the end. The clones' page
  (`ClonesView.tsx`) starts fading them out this long before their time is up, so they've gone by
  the time the window closes.

Both sides import it, which is why it's here: the main process for how long to keep the window,
and the page for how many clones to draw and when to fade them.

## `src/shared/spells.ts`: her spells

Her ten spells, which the user casts from the Spells menu (the wand icon in the stack): what each
is called, the numbers each one runs to, and what she does as she casts it. As the comment at the
top of the file says, both sides need them: the main process casts the spells (moving her, and
opening the windows their effects are drawn in), and the pages draw the menu, her animations and
the effects. `character.ts` (above) takes the lengths of her spells' poses from here too.

The file starts by importing two types from `character.ts`, `Fidget` and `SpellPose`, for
`CAST_POSE` (below). It's `import type`, which is only for the compiler and is left out of the
built code, so although `character.ts` imports from this file too, neither needs the other loaded
first when the app runs.

### `SPELLS`, `Spell` and `SPELL_LABELS`

<!-- code: apps/desktop/src/shared/spells.ts#SPELLS,Spell,SPELL_LABELS -->

[`src/shared/spells.ts`, lines 3–36](../../apps/desktop/src/shared/spells.ts#L3-L36)

```ts
// Her spells, cast from the Spells menu beside the stack of icons above her: what each is called,
// and their timings. Shared by the main process (which casts them, moving her and opening the
// windows their effects are drawn in) and the pages (the menu, her animations, the effects).

/** In the menu's order: her own tricks first, then the sky, then the biggest. */
export const SPELLS = [
  'clones',
  'teleport',
  'familiar',
  'butterflies',
  'starfall',
  'fireworks',
  'blizzard',
  'thunderstorm',
  'phoenix',
  'vortex',
  'explosion',
] as const

export type Spell = (typeof SPELLS)[number]

/** What the Spells menu calls each. */
export const SPELL_LABELS: Record<Spell, string> = {
  clones: 'Clones',
  teleport: 'Teleport',
  familiar: 'Summon familiar',
  butterflies: 'Butterflies',
  starfall: 'Starfall',
  fireworks: 'Fireworks',
  blizzard: 'Blizzard',
  thunderstorm: 'Thunderstorm',
  phoenix: 'Phoenix',
  vortex: 'Vortex',
  explosion: 'Explosion',
}
```

<!-- /code -->

- `SPELLS`: the ten spells, in the order the menu lists them: as its comment says, her own tricks
  first, then the sky, then the biggest. As with `ACTION_IDS` below, it's a real list made
  `as const`, and `Spell` is the type of any item of it. It exists at runtime because code goes
  through it: the menu draws a row for each, and `registerIpc()` in `src/main/ipc.ts` checks the
  spell a page asks for with `z.enum(SPELLS)`. The spells:
  - `clones`: ten of her, wandering the taskbar for thirty seconds (see `CLONES` above).
  - `teleport`: she vanishes, and appears again a little way along the taskbar.
  - `butterflies`: a swarm of little magic butterflies bursts out of her and flutters away.
  - `starfall`: shooting stars across her screen.
  - `fireworks`: rockets bursting high over the screen, then a finale.
  - `blizzard`: snow blowing across the screen, frost in the corners and a drift along the bottom.
  - `thunderstorm`: clouds, rain, and lightning striking down, once beside her.
  - `phoenix`: a bird of fire flies out of her, round a loop and away.
  - `vortex`: a portal swirls open in the middle of the screen, pulls everything in, and implodes.
  - `explosion`: a long chant under a rising pillar of magic circles, then a big bang in the
    middle of the screen.
- `SPELL_LABELS`: as the comment says, what the menu calls each: just its name. `Record<Spell,
string>` makes TypeScript insist on one for every spell.

### `STARFALL`, `EXPLOSION` and `TELEPORT`

<!-- code: apps/desktop/src/shared/spells.ts#STARFALL,EXPLOSION,TELEPORT -->

[`src/shared/spells.ts`, lines 38–52](../../apps/desktop/src/shared/spells.ts#L38-L52)

```ts
/** Starfall: shooting stars across her screen for this long (ms), this many starting a second. */
export const STARFALL = { durationMs: 10_000, perSecond: 7 }

/**
 * Explosion: she chants for `chantMs` while a pillar of magic circles (`circles` of them) rises
 * above her, one after another; then the explosion goes off in the middle of the screen, over
 * `boomMs`.
 */
export const EXPLOSION = { chantMs: 15_000, circles: 7, boomMs: 3_600 }

/**
 * Teleport: she vanishes into white motes over `vanishMs`, moves, and forms out of them again over
 * `appearMs`. (The same as when the app starts, and when it's closed.)
 */
export const TELEPORT = { vanishMs: 900, appearMs: 900 }
```

<!-- /code -->

The numbers each spell runs to, in milliseconds where they're times. `STARFALL` and `EXPLOSION`
are read by the main process (how long to keep the effects' window open) and by the effects' page
(`lib/spellMotion.ts` and `lib/spellArt.ts`, see [The UI components](7-renderer-components.md));
`EXPLOSION` and `TELEPORT` also set how long her poses last (`SPELL_POSE_MS` in `character.ts`).

- `STARFALL`: as the comment says, shooting stars across her screen for `durationMs` (10 seconds),
  `perSecond` (7) of them starting each second.
- `EXPLOSION`: as the comment says, she chants for `chantMs` (15 seconds) while a pillar of
  `circles` (7) magic circles rises above her, one after another; then the explosion goes off in
  the middle of the screen, over `boomMs` (3.6 seconds).
- `TELEPORT`: as the comment says, she vanishes into white motes over `vanishMs` and forms out of
  them again over `appearMs`, 0.9 seconds each. The same two are how she leaves when the app is
  closed and arrives when it starts.

### `FIREWORKS`, `THUNDERSTORM`, `BLIZZARD`, `VORTEX`, `BUTTERFLIES` and `PHOENIX`

<!-- code: apps/desktop/src/shared/spells.ts#FIREWORKS,THUNDERSTORM,BLIZZARD,VORTEX,BUTTERFLIES,PHOENIX -->

[`src/shared/spells.ts`, lines 54–76](../../apps/desktop/src/shared/spells.ts#L54-L76)

```ts
/**
 * Fireworks: `rockets` launched from along the taskbar, one about every `gapMs`, the last `finale`
 * of them together from `finaleAt` (ms), each bursting high over the screen.
 */
export const FIREWORKS = { durationMs: 9_000, rockets: 20, gapMs: 480, finale: 7, finaleAt: 6_200 }

/** Thunderstorm: clouds roll in over the top of the screen, rain, and `strikes` bolts of lightning. */
export const THUNDERSTORM = { durationMs: 9_000, strikes: 7 }

/** Blizzard: `flakes` snowflakes blowing across the screen, frost creeping in, snow piling up. */
export const BLIZZARD = { durationMs: 9_000, flakes: 340 }

/**
 * Vortex: a portal opens in the middle of the screen over `openMs`, swirls, pulling everything in,
 * collapses from `collapseAt` (ms) to `implodeAt`, and goes off in a flash.
 */
export const VORTEX = { durationMs: 8_000, openMs: 1_000, collapseAt: 6_300, implodeAt: 6_900 }

/** Butterflies: `count` magic butterflies burst out of her and flutter away across the screen. */
export const BUTTERFLIES = { durationMs: 8_000, count: 36 }

/** Phoenix: a bird of fire flies out of her, round the screen and away, over `flightMs`. */
export const PHOENIX = { durationMs: 7_500, flightMs: 6_000 }
```

<!-- /code -->

The numbers for the six newer spells, all drawn over the screen like starfall. Each has a
`durationMs`, how long its window stays open, read by the main process (`SPELL_EFFECT_MS`, next)
and by the spell's drawing in `lib/spells/` (see [The UI components](7-renderer-components.md)),
which fades everything out by then. The rest only the drawing reads.

- `FIREWORKS`: as the comment says, `rockets` (20) launched from along the taskbar, one about every
  `gapMs` (0.48 seconds), the last `finale` (7) of them together from `finaleAt` (6.2 seconds),
  each bursting high over the screen; 9 seconds in all.
- `THUNDERSTORM`: as the comment says, clouds roll in over the top of the screen, rain, and
  `strikes` (7) bolts of lightning; 9 seconds.
- `BLIZZARD`: as the comment says, `flakes` (340) snowflakes blowing across the screen, frost
  creeping in and snow piling up; 9 seconds.
- `VORTEX`: as the comment says, a portal opens in the middle of the screen over `openMs` (a
  second), swirls, pulling everything in, collapses from `collapseAt` (6.3 seconds) to `implodeAt`
  (6.9), and goes off in a flash; 8 seconds.
- `BUTTERFLIES`: as the comment says, `count` (36) magic butterflies burst out of her and flutter
  away across the screen; 8 seconds.
- `PHOENIX`: as the comment says, a bird of fire flies out of her, round the screen and away, over
  `flightMs` (6 seconds); 7.5 seconds in all, leaving time for its embers to fade once it's gone.

### `SPELL_EFFECT_MS` and `SpellEffect`

<!-- code: apps/desktop/src/shared/spells.ts#SPELL_EFFECT_MS,SpellEffect -->

[`src/shared/spells.ts`, lines 78–89](../../apps/desktop/src/shared/spells.ts#L78-L89)

```ts
/** The spells drawn in a window of their own over the screen, and how long it stays open (ms). */
export const SPELL_EFFECT_MS = {
  starfall: STARFALL.durationMs,
  explosion: EXPLOSION.chantMs + EXPLOSION.boomMs,
  fireworks: FIREWORKS.durationMs,
  thunderstorm: THUNDERSTORM.durationMs,
  blizzard: BLIZZARD.durationMs,
  vortex: VORTEX.durationMs,
  butterflies: BUTTERFLIES.durationMs,
  phoenix: PHOENIX.durationMs,
} as const

export type SpellEffect = keyof typeof SPELL_EFFECT_MS
```

<!-- /code -->

As the comment says, the spells drawn in a window of their own over the screen, and how long that
window stays open: eight of the ten. Starfall stays 10 seconds, and the explosion for its chant and
its bang together (18.6 seconds), since its pillar of circles rises while she chants; the six newer
spells each for their `durationMs` (7.5 to 9 seconds). The other two need no such window: the
clones have a strip of their own along the taskbar (`Clones`), and teleporting happens in her own
window.

- `as const`: keeps the keys exactly these eight names, and the object read-only.
- `SpellEffect`: `keyof typeof SPELL_EFFECT_MS`, the names of its keys, so
  `'starfall' | 'explosion' | 'fireworks' | ...`. `SpellEffects` in the main process
  (`bubble/spellEffects.ts`), `SpellView` and `SPELL_ART` (which says which spell draws what) only
  take these eight, so asking for the effects of a spell that has none is a compile error.

### `CAST_POSE`

<!-- code: apps/desktop/src/shared/spells.ts#CAST_POSE -->

[`src/shared/spells.ts`, lines 91–104](../../apps/desktop/src/shared/spells.ts#L91-L104)

```ts
/**
 * What she does as she casts each of those: one of her habits (casting a spell, twirling,
 * levitating, a butterfly coming to her finger), or her chant for the explosion.
 */
export const CAST_POSE: Record<SpellEffect, Fidget | SpellPose> = {
  starfall: 'spell',
  explosion: 'chant',
  fireworks: 'spell',
  thunderstorm: 'spell',
  blizzard: 'twirl',
  vortex: 'levitate',
  butterflies: 'butterfly',
  phoenix: 'spell',
}
```

<!-- /code -->

As its comment says, what she does as she casts each of the spells drawn over the screen: one of
her habits, or her chant for the explosion. `castSpell` in `src/main/index.ts` opens the spell's
window and plays this pose (`BubbleController.act()`), so she acts it out while the effects
appear.

- `spell`: her little spell, for starfall, fireworks, the thunderstorm and the phoenix.
- `twirl`: a twirl, for the blizzard.
- `levitate`: rising over a magic circle, for the vortex.
- `butterfly`: a butterfly coming to her finger, for the butterflies.
- `chant`: her chant, for the explosion. It lasts as long as the chant (`SPELL_POSE_MS`), and if
  it's cut short, so is the explosion (`onPoseChange` in `index.ts`).
- `Record<SpellEffect, Fidget | SpellPose>`: TypeScript insists on a pose for each of the eight,
  and each must be one of her fidgets or her spells' poses, the two kinds of pose
  `BubbleController.act()` takes. These are the two types imported from `character.ts`.

## `src/shared/screenSaver.ts`: the screen saver's timings

The screen saver, from its icon in the stack (the `screensaver` action, below): as the comment at
the top of the file says, every screen fades to white, then a scene fades in out of the white, her
sunset on her screen and falling stars on the others, until the mouse moves, a click or a key ends
it. Both sides need its numbers: the main process (`ScreenSaver` in `src/main/screenSaver.ts`, see
[The bubble](4-bubble.md)) for how long to wait before closing its windows, and their page
(`ScreenSaverView.tsx`, see [The pages](6-renderer-pages.md)) for its fades and for what counts as
the user being back.

### `SCREEN_SAVER` and `SaverScene`

<!-- code: apps/desktop/src/shared/screenSaver.ts#SCREEN_SAVER,SaverScene -->

[`src/shared/screenSaver.ts`, lines 1–26](../../apps/desktop/src/shared/screenSaver.ts#L1-L26)

```ts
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
```

<!-- /code -->

- `whiteMs: 1_500`: as its comment says, every screen fades to white over 1.5 seconds. Her own
  `vanish` takes 0.9 (`SPELL_POSE_MS`), so she has gone into the white before it's complete.
- `sceneMs: 3_500`: then the scene fades in out of the white over 3.5 seconds, slowly, like dusk.
- `fadeOutMs: 800`: woken, the scenes fade away over 0.8 seconds, back to the desktop, and then she
  forms again. The main process closes the windows after exactly this long, and the page's CSS
  fade lasts the same.
- `wakeMove: 30`: as its comment says, the mouse moving less than 30 DIPs doesn't wake it: a bump
  of the desk, or a mouse that jitters, would otherwise end it at once. It's measured from where
  the mouse last came to rest, not from where it was when the screen saver started (see
  `pointerWaker()` below).
- `restMs: 500`: the mouse still for half a second has come to rest, and the next move is measured
  from there.
- `blurGraceMs: 1_000`: its window losing the focus wakes it too (another app coming forward, say),
  but not in its first second, while Windows may still be settling which window has the focus.
- `as const`: read-only, each number exactly as written.
- `SaverScene`: as its comment says, which scene a screen shows: `'sunset'` on hers, `'stars'` on
  the others. `ScreenSaver.start()` puts it in each window's query string, and the page reads it
  back.

### `pointerWaker()`

<!-- code: apps/desktop/src/shared/screenSaver.ts#pointerWaker -->

[`src/shared/screenSaver.ts`, lines 28–44](../../apps/desktop/src/shared/screenSaver.ts#L28-L44)

```ts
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
```

<!-- /code -->

Decides, one mouse move at a time, whether the user has moved the mouse on purpose.
`ScreenSaverView.tsx` makes one when its page starts and calls it with each `mousemove`; the first
time it says yes, the screen saver ends.

As its comment says, the point is that bumps never add up. A single distance from where the mouse
started would be crossed sooner or later by a desk that's bumped now and then, each bump moving the
mouse a little further. So each move is measured from where the mouse last _came to rest_: a bump
moves it a few DIPs and it stops, and after half a second that becomes the new resting place.

- `limits: { wakeMove: number; restMs: number } = SCREEN_SAVER`: the two numbers it needs, from
  `SCREEN_SAVER` unless given. The tests pass small ones.
- It returns a function, a _closure_: `rest` and `last` live on between calls, private to this one
  waker.
- `let rest: { x: number; y: number } | null = null`: where the mouse last came to rest; `null`
  until the first move.
- `let last = 0`: when the last move came (ms).
- `if (!rest || now - last > limits.restMs) rest = { x, y }`: the first move, or one after the
  mouse has been still for more than `restMs`, starts from where the mouse is now. Moves that come
  quickly one after another (a real movement) keep the same starting point.
- `return Math.hypot(x - rest.x, y - rest.y) > limits.wakeMove`: whether the mouse is now more than
  `wakeMove` from that point, in a straight line. `Math.hypot` is the length of the line, by
  Pythagoras.

## `src/shared/actions.ts`: the action registry

The icons that can appear in the stack beside the bubble (the _actions_), each with a tooltip
label and a _kind_. A tenant's `tenant.json` has an `actions` list that picks which ones appear
and in what order, nearest the bubble first. There are two kinds:

- `command` actions run in the main process: screenshot, the screen saver and close (handlers in
  `createActionHandlers()`, `src/main/actions.ts`).
- `popover` actions open some UI inside the panel, a page or a menu: Settings (the settings menu,
  which also holds Light mode, her size, her habits, her robe's colour, the Google sign-in and
  more); Spells (the spells menu); Ask Claude and Google apps, which switch the card between the
  text box and the Google apps page; and Mail, which swaps in the Mail page (see
  [Google sign-in and Mail](3-google.md)). `PanelView.runAction()` handles them, and opening one
  never reaches the main process. As the comment at the top of the file says, whatever the menu
  or page does next is up to it: the Light mode switch, the size buttons, the habit switches, a
  Google app and the spells each make a request of their own (`window.assist.settings.setTheme()`,
  `window.assist.character.setSize()`, `window.assist.settings.setHabits()`,
  `window.assist.apps.open()` and `window.assist.character.castSpell()`).

The ids are written once, as a real array, and the types are derived from it. So adding an
action is one edit here, and then the compiler points at the rest: `ICONS` in `ActionStack.tsx`
is a `Record<ActionId, ...>` (it must have an icon for every action), and `ActionHandlers` in
`src/main/actions.ts` is a `Record<CommandActionId, ...>` (every command needs a handler).

### `ACTION_IDS` and `ActionId`

<!-- code: apps/desktop/src/shared/actions.ts#ACTION_IDS,ActionId -->

[`src/shared/actions.ts`, lines 1–19](../../apps/desktop/src/shared/actions.ts#L1-L19)

```ts
// The action registry: every icon that can appear in the stack above the bubble. A tenant's
// `actions` list chooses which of these show and in what order (from the bubble upward).
//
// - `command` actions run in the main process (see src/main/actions.ts).
// - `popover` actions open UI inside the panel (a page or a menu); whatever that does next is up
//   to it.

export const ACTION_IDS = [
  'ask',
  'apps',
  'mail',
  'screenshot',
  'settings',
  'spells',
  'screensaver',
  'close',
] as const

export type ActionId = (typeof ACTION_IDS)[number]
```

<!-- /code -->

The list of every action that exists, and the type of one of its entries.

- `as const`: without it the array's type would be `string[]`. With it, the type is a read-only
  list of these eight exact strings, which is what lets the next line work.
- `(typeof ACTION_IDS)[number]`: "the type of whatever you get by indexing the array with a number",
  which is the union of the eight, `'ask' | 'apps' | 'mail' | ... | 'close'`. The type follows the
  list automatically.
- The array also exists at runtime, which a type doesn't: `TenantSchema` in `src/main/tenant.ts`
  uses `z.enum(ACTION_IDS)` to reject a `tenant.json` that lists an unknown action. **zod** is a
  validation library: you describe a shape (a _schema_) and zod checks, while the app runs, that
  untrusted data really has that shape. TypeScript types are erased when the code is compiled, so
  they can't check anything at runtime.

### `ACTIONS`

<!-- code: apps/desktop/src/shared/actions.ts#ACTIONS -->

[`src/shared/actions.ts`, lines 21–35](../../apps/desktop/src/shared/actions.ts#L21-L35)

```ts
export const ACTIONS = {
  ask: { label: 'Ask Claude', kind: 'popover' },
  // Google's apps, opened in the browser (src/shared/googleApps.ts).
  apps: { label: 'Google apps', kind: 'popover' },
  // The Gmail inbox, read-only (src/main/google/Mail.ts).
  mail: { label: 'Mail', kind: 'popover' },
  screenshot: { label: 'Take screenshot', kind: 'command' },
  // Light or dark mode and her size are in here too.
  settings: { label: 'Settings', kind: 'popover' },
  // A menu of her spells (src/shared/spells.ts); casting one goes to the main process.
  spells: { label: 'Spells', kind: 'popover' },
  // Every screen fades to white, then to a sunset she watches (src/shared/screenSaver.ts).
  screensaver: { label: 'Screen saver', kind: 'command' },
  close: { label: 'Close Desktop Wizard', kind: 'command' },
} as const satisfies Record<ActionId, { label: string; kind: 'command' | 'popover' }>
```

<!-- /code -->

The label and kind of each action. `ActionStack.tsx` uses `label` as each icon's tooltip and
screen-reader name, and gives `popover` actions an `aria-expanded` attribute so screen readers
announce whether the menu or page is open.

- `apps: { label: 'Google apps', kind: 'popover' }`: as its comment says, Google's apps, each
  opened in the browser (the list is in `src/shared/googleApps.ts`, below).
- `mail: { label: 'Mail', kind: 'popover' }`: as its comment says, the Gmail inbox, read-only. The
  tenant can only list it when it has a Google client (`TenantSchema` in `src/main/tenant.ts`).
- `settings: { label: 'Settings', kind: 'popover' }`: the gear, which opens the settings menu. As
  the comment above it says, light or dark mode and her size are in there too (`SettingsMenu.tsx`
  and `SizeControl.tsx`), and so are her habits (Stand still, No idle animations, No hat), her
  robe's colour, Hide in full-screen apps, the Google sign-in and checking for updates, which the
  comment doesn't mention.
- `spells: { label: 'Spells', kind: 'popover' }`: the wand, which opens the spells menu
  (`SpellsMenu.tsx`). As its comment says, it lists her spells (`spells.ts`, above), and casting
  one goes to the main process, which can move her and open windows over the screen. Opening the
  menu doesn't.
- `screensaver: { label: 'Screen saver', kind: 'command' }`: a sunset, which starts the screen
  saver in the main process. As its comment says, every screen fades to white, then to a sunset
  she watches (`screenSaver.ts`, above). It's a `command`, with nothing to open in the panel, which
  closes as it starts.
- `satisfies Record<ActionId, { label: string; kind: 'command' | 'popover' }>`: checks
  that there is exactly one entry per action id, each with a label and a valid kind. A missing,
  extra or misspelt action is a compile error. Unlike a normal type annotation, `satisfies` only
  checks: it doesn't change the object's own type.
- `as const`: keeps each `kind` as its exact string (`'command'`), not just `string`.
  `CommandActionId` below depends on that; a plain `: Record<...>` annotation would have widened
  every `kind` to `'command' | 'popover'` and lost which is which.

### `CommandActionId`

<!-- code: apps/desktop/src/shared/actions.ts#CommandActionId -->

[`src/shared/actions.ts`, lines 37–39](../../apps/desktop/src/shared/actions.ts#L37-L39)

```ts
export type CommandActionId = {
  [K in ActionId]: (typeof ACTIONS)[K]['kind'] extends 'command' ? K : never
}[ActionId]
```

<!-- /code -->

The type of just the command actions: `'screenshot' | 'screensaver' | 'close'`. It's worked out
from `ACTIONS`, so it can't drift out of step with it.

- `[K in ActionId]:`: a _mapped type_. It builds an object type with one property per action id.
  Each property's type is the id itself if that action's kind is `'command'`, or `never` (the
  "impossible" type) if not, giving (in part)
  `{ ask: never; screenshot: 'screenshot'; settings: never; close: 'close' }`.
- `}[ActionId]`: looking up every key at once gives the union of the property types. `never`
  disappears from a union, leaving the three command ids.
- `AssistApi.invokeAction()` in `src/shared/ipc.ts` only accepts these, so a page can't even try to
  send `settings`, `spells`, `ask`, `apps` or `mail` to the main process. In
  `PanelView.runAction()`, the early returns for those narrow the id to exactly this type, which is
  why it can then be passed on.

### `COMMAND_ACTION_IDS`

<!-- code: apps/desktop/src/shared/actions.ts#COMMAND_ACTION_IDS -->

[`src/shared/actions.ts`, lines 41–43](../../apps/desktop/src/shared/actions.ts#L41-L43)

```ts
export const COMMAND_ACTION_IDS = ACTION_IDS.filter(
  (id): id is CommandActionId => ACTIONS[id].kind === 'command',
)
```

<!-- /code -->

The same set as a real array, for checks at runtime. `registerIpc()` in `src/main/ipc.ts` uses
`z.enum(COMMAND_ACTION_IDS)` to check the id that arrives with `assist:invoke-action` before
looking up its handler. The main process treats the pages as untrusted, so a compile-time type
isn't enough.

- `(id): id is CommandActionId =>`: a _type guard_. It tells TypeScript that when this function
  returns true, `id` is a `CommandActionId`, so the filtered array is typed `CommandActionId[]`
  rather than `ActionId[]`.

## `src/shared/types.ts`: data shapes

The shapes of the data that travels between the main process and the pages: the bubble's mode
(the character's pose is in `character.ts`), the draft, settings, branding, the Google sign-in,
the emails, checking for updates, and the answers to requests. The file holds only types, so
nothing in it exists at runtime; every file imports it with `import type`.

Two ideas run through it:

- **Plain data only.** Everything is strings, numbers, booleans, arrays and plain objects.
  Values sent over IPC are copied (Electron serialises them with the browser's _structured clone_
  algorithm, which drops functions and class methods), and some are also saved as JSON files.
  That is why timestamps are ISO strings such as `"2026-10-02T14:03:11.000Z"` rather than `Date`
  objects.
- **Tagged unions.** Several types are "one of these shapes", told apart by a tag field (`status`
  or `ok`). Checking the tag tells TypeScript which other fields exist: after
  `if (result.ok)`, it knows `result.notes` is there; otherwise it knows `result.reason` is.

### `Mode`

<!-- code: apps/desktop/src/shared/types.ts#Mode -->

[`src/shared/types.ts`, lines 6–12](../../apps/desktop/src/shared/types.ts#L6-L12)

```ts
/**
 * What the bubble (the character) is doing. The main process owns this; renderers only display it.
 * - `dragging`: following the mouse while the user drags it.
 * - `returning`: falling onto the taskbar after a drag.
 * - `capturing`: windows are hidden while a screenshot is taken.
 */
export type Mode = 'collapsed' | 'expanded' | 'dragging' | 'returning' | 'capturing'
```

<!-- /code -->

What the bubble (the character) is doing right now. Only `BubbleController`
(`src/main/bubble/BubbleController.ts`) changes it, through its private `setMode()`, and each
change is broadcast to both windows on `assist:mode-changed`. `collapsed` is just the character,
standing on the taskbar (walking and fidgeting on its own don't change the mode); `expanded` means
the panel is open. As the comment says, `returning` is the fall onto the taskbar after a drag. Her
spells (the Spells menu) don't have a mode of their own: casting one closes the panel, so the mode
is `collapsed` while she casts it and while its clones or effects are about. The panel shows its
contents only while the mode is `expanded`, and `BubbleView` turns the character's shadow the
accent colour then.
How the figure moves is the separate `Pose` (`src/shared/character.ts`).

### `Attachment` and `Notes`

<!-- code: apps/desktop/src/shared/types.ts#Attachment,Notes -->

[`src/shared/types.ts`, lines 14–29](../../apps/desktop/src/shared/types.ts#L14-L29)

```ts
export interface Attachment {
  id: string
  /** Absolute path of the screenshot file. */
  path: string
  fileName: string
  /** ISO timestamp. */
  addedAt: string
}

/** The unsent draft in the text box. */
export interface Notes {
  text: string
  attachments: Attachment[]
  /** ISO timestamp of the last change, or null if nothing has been typed yet. */
  updatedAt: string | null
}
```

<!-- /code -->

A screenshot attached to the draft (or to a message already sent), and the draft itself. The
code calls the draft "notes" throughout (`NotesStore`, `window.assist.notes`). `NotesStore`
(`src/main/notes/NotesStore.ts`) owns it and saves it to `notes.json`, so an unsent message
survives a restart.

- `id: string`: a random UUID made by `NotesStore.addAttachment()`. The page uses it to remove
  one attachment (`notes.removeAttachment(id)`).
- `path: string`: where the PNG is on disk. The main process never trusts a path that comes back
  from a page: `ScreenshotService` checks it is inside the screenshots folder before reading it.
- `fileName: string`: just the file's name, which `screenshotLabel()` (below) turns into the
  chip's label.
- `updatedAt: string | null`: set by `NotesStore` on every change; `null` for a draft nobody has
  typed in yet.

### `Settings`, `Habits` and `Theme`

<!-- code: apps/desktop/src/shared/types.ts#Settings,Habits,Theme -->

[`src/shared/types.ts`, lines 31–67](../../apps/desktop/src/shared/types.ts#L31-L67)

```ts
export interface Settings {
  /** The OS it's running on, which says what works and what things are called (shared/platform.ts). */
  os: OsName
  autoStart: boolean
  /** Starting with Windows only works for an installed build, not `npm run dev`. */
  autoStartAvailable: boolean
  screenshotsDir: string
  /** Send the question in Claude Desktop too, not just fill it in. */
  autoSend: boolean
  /** Uninstalling from Settings only works for an installed build, not `npm run dev`. */
  canUninstall: boolean
  /** IDs of the Google apps the user starred in the Apps page (shared/googleApps.ts). */
  favoriteApps: string[]
  /** Light or dark mode for Desktop Wizard (dark until the user switches). */
  theme: Theme
  /** She stays where she stands instead of wandering about (off until the user turns it on). */
  standStill: boolean
  /** She doesn't do her idle animations, her habits, on her own (off until turned on). */
  noIdles: boolean
  /**
   * She steps out of the way while a full-screen app (a presentation, a video, a game) is in front
   * on her screen (on until turned off).
   */
  hideInFullScreen: boolean
  /** Her hat's off, in everything she does (off until turned on: she wears it). */
  noHat: boolean
  /** Her robe's colour (`#rrggbb`; her hat is a darker shade of it), or null for the usual one. */
  robeColor: string | null
}

/**
 * How she is, from Settings: whether she wanders, whether she does her idle animations, and
 * whether she wears her hat.
 */
export type Habits = Pick<Settings, 'standStill' | 'noIdles' | 'noHat'>

export type Theme = 'dark' | 'light'
```

<!-- /code -->

`Settings` is what the settings menu shows; `SettingsService.get()` in `src/main/settings.ts`
builds a fresh one each time.

- `os: OsName`: as its comment says, the OS it's running on (`'windows'` or `'mac'`, from
  `src/shared/platform.ts`), which tells the menu what works there and what things are called.
- `autoStart: boolean`: whether the app starts with Windows. It is read from Windows each time,
  because the user can also change it in Windows Settings.
- `autoStartAvailable: boolean`: `app.isPackaged`, true only in the installed app. Under
  `npm run dev` the switch is greyed out with "Only in the installed app".
- `screenshotsDir: string`: the folder screenshots are saved in, opened by "Open screenshots
  folder".
- `autoSend: boolean`: whether Desktop Wizard also sends the question in Claude Desktop (presses
  Ctrl+V and Enter in Claude), or only fills it in. On unless the user turns "Send in Claude
  automatically" off in the settings menu. Pressing send for the user only works on Windows.
- `canUninstall: boolean`: like `autoStartAvailable`, true only in the installed app, which is the
  only copy with an uninstaller. Under `npm run dev` the menu's Uninstall item is greyed out.
- `favoriteApps: string[]`: the IDs of the Google apps the user starred on the Google apps page,
  which it shows first (`orderApps()` in `src/shared/googleApps.ts`, below). They're kept with the
  other preferences, so they survive a restart.
- `theme: Theme`: light or dark mode for every Desktop Wizard window, whatever Windows itself
  uses. Dark until the user switches, with Light mode in the settings menu.
- `standStill: boolean`: as its comment says, she stays where she stands instead of wandering
  about: Stand still in the settings menu, off until the user turns it on. She still falls where
  she's dropped, and doesn't walk back to her corner afterwards.
- `noIdles: boolean`: as its comment says, she doesn't do her idle animations (her habits: the hop,
  the tea, the vision and the rest) on her own: No idle animations in the settings menu, off until
  turned on. Spells she's asked to cast still play.
- `hideInFullScreen: boolean`: as its comment says, she steps out of the way while a full-screen
  app is in front on her screen: Hide in full-screen apps in the settings menu, on until turned
  off.
- `noHat: boolean`: as its comment says, her hat's off, in everything she does: No hat in the
  settings menu, off until turned on.
- `robeColor: string | null`: as its comment says, her robe's colour, picked in the settings menu
  (`RobeColorControl.tsx`), with her hat a darker shade of it; `null` for the usual one, the
  tenant's accent colour (`Branding.accentColor`, below).
- `Habits`: as its comment says, how she is, from the settings: whether she wanders, whether she
  does her idle animations, and whether she wears her hat.
  `Pick<Settings, 'standStill' | 'noIdles' | 'noHat'>` takes those three fields, with their types,
  from `Settings`, so the two can't disagree. `SettingsService.setHabits()` and
  `window.assist.settings.setHabits()` take a `Partial<Habits>` (any of them), and
  `BubbleController` takes the whole of it.

### `Branding` and `StartPage`

<!-- code: apps/desktop/src/shared/types.ts#Branding,StartPage -->

[`src/shared/types.ts`, lines 69–83](../../apps/desktop/src/shared/types.ts#L69-L83)

```ts
export interface Branding {
  appName: string
  /** The highlight colour, and her robe's colour unless one is picked in Settings. */
  accentColor: string
  actions: ActionId[]
  /** What the card shows when the panel opens: the text box, or the Google apps. */
  startPage: StartPage
  /** Signing in with Google is set up (tenant.json has a Google client ID): Mail can work. */
  google: boolean
  /** Settings offers Check for updates (the tenant names where releases come from). */
  updates: boolean
}

/** The two things the card beside the bubble can show. */
export type StartPage = 'ask' | 'apps'
```

<!-- /code -->

The parts of the tenant's `tenant.json` that the pages need. `brandingOf()` in `src/main/tenant.ts`
copies just these fields, deliberately leaving out the Google client's ID and secret and where
updates come from, which stay in the main process.

- `accentColor`: as its comment says, the highlight colour (`useAccentColor()` sets the CSS
  variable `--color-accent`), and her robe's colour unless the user picks one in Settings.
- `actions`: which icons `ActionStack` shows, in order.
- `startPage`: as its comment says, what the card shows when the panel opens: the text box (`ask`)
  or the Google apps page (`apps`). `StartPage` is the type of those two. The panel's `view` (what's
  showing right now) can also be the Mail page (`View` in `PanelView.tsx`).
- `google`: as its comment says, signing in with Google is set up: `tenant.json` has a Google
  client ID (`hasGoogle()` in `src/main/tenant.ts`). Without it the panel doesn't ask for the
  sign-in or the inbox at all.
- `updates`: as its comment says, whether Settings offers Check for updates; which repository the
  releases come from stays in the main process.

### `AskResult`

<!-- code: apps/desktop/src/shared/types.ts#AskResult -->

[`src/shared/types.ts`, lines 85–91](../../apps/desktop/src/shared/types.ts#L85-L91)

```ts
/**
 * Handing the draft to Claude Desktop. `screenshots` is how many were copied to the clipboard
 * (as one image) for the user to paste.
 */
export type AskResult =
  | { ok: true; notes: Notes; screenshots: number }
  | { ok: false; reason: 'empty' | 'too-long' | 'not-installed' | 'missing-screenshot' | 'failed' }
```

<!-- /code -->

The answer to `window.assist.claudeDesktop.ask()`, which hands the draft to Claude Desktop. On
success, `notes` is the now-empty draft, which the panel shows, and Claude Desktop has opened with
the question filled in. The failures come from `ClaudeDesktop.ask()` in `src/main/claudeDesktop.ts`
(see [Claude Desktop](8-claude-desktop.md)).

- `screenshots: number`: how many attached screenshots were put on the clipboard, combined into
  one image, to be pasted into Claude (by Desktop Wizard with "Send in Claude automatically" on,
  otherwise by the user with Ctrl+V).
- The result doesn't say whether the question was sent in Claude: that happens afterwards, in
  the background, and if it doesn't work a Windows notification tells the user what's left.
- `'empty'`: there was no text and no screenshot.
- `'too-long'`: more text than Claude Desktop accepts in a link (12,000 characters here).
- `'not-installed'`: nothing on the PC opens `claude://` links, so Claude Desktop isn't
  installed. The panel then shows a banner saying so, with a **Download** button that opens
  Claude's download page (`CLAUDE_DOWNLOAD_PAGE`, below).
- `'missing-screenshot'`: an attached screenshot has gone from the folder.
- `'failed'`: copying the screenshots or opening the link went wrong; the details are in the log.

### `AppState`

<!-- code: apps/desktop/src/shared/types.ts#AppState -->

[`src/shared/types.ts`, lines 93–105](../../apps/desktop/src/shared/types.ts#L93-L105)

```ts
export interface AppState {
  mode: Mode
  /** The bottom corner the character lives near; the panel lays itself out to open away from it. */
  corner: Corner
  /** What the character is doing, for the bubble's page to animate. */
  pose: Pose
  /** How big she is, and the biggest she can be on her screen. */
  size: CharacterSize
  notes: Notes
  settings: Settings
  branding: Branding
  version: string
}
```

<!-- /code -->

Everything a page needs when it first loads, returned by `window.assist.getState()`. It is put
together by the `getState` function that `start()` in `src/main/index.ts` passes to
`registerIpc()`. After that first load, `useAssistState()` in the renderer keeps `mode`, `corner`,
`pose` and `size` up to date from the `on...` events, and her robe's colour and hat in `settings`
too (`onRobeColorChanged`, `onHatChanged`), as the bubble's page needs those. The rest of `notes`
and `settings` only change through the page's own requests, so the panel takes their new values
from the replies.

- `corner: Corner`: as the comment says, the bottom corner the character lives near. The panel
  lays itself out from it, and the character faces away from it, toward the middle of the screen.
- `pose: Pose`: as the comment says, what the character is doing, so the bubble's page can animate
  it from the moment it loads.
- `size: CharacterSize`: as the comment says, how big she is and the biggest she can be on her
  screen (see `geometry.ts`). The bubble's page draws her at that size, the panel lays itself out
  for it (`panelLayout()`), and Size in the settings menu shows it. `BubbleController.size`
  supplies it.
- `branding: Branding`: the tenant's name, colour, icons and features (above).
- `version: string`: `app.getVersion()`, shown in the settings menu.

The Google sign-in, the inbox and Check for updates aren't in `AppState`: the panel asks for them
as it loads (`google.get()`, `mail.get()` and `updates.get()`, the first two only when
`branding.google` is true), and then keeps up through `onGoogleState`, `onMailFeed` and
`onUpdateState`.

### `UninstallResult`

<!-- code: apps/desktop/src/shared/types.ts#UninstallResult -->

[`src/shared/types.ts`, lines 107–109](../../apps/desktop/src/shared/types.ts#L107-L109)

```ts
/** Settings → Uninstall. On success the app is already quitting. */
export type UninstallResult =
  { ok: true } | { ok: false; reason: 'not-installed' | 'missing' | 'failed' }
```

<!-- /code -->

The answer to `window.assist.uninstall()` (Settings → Uninstall; see `src/main/uninstall.ts` in
[Main process: startup, IPC and app plumbing](2-main-startup.md)). On success the app is already
quitting, so the page has nothing more to do.

- `'not-installed'`: a dev run (`npm run dev`), which has no uninstaller.
- `'missing'`: the uninstaller isn't next to the app's `.exe`.
- `'failed'`: it couldn't be started; the details are in the log.

### `GoogleUser` and `GoogleState`

<!-- code: apps/desktop/src/shared/types.ts#GoogleUser,GoogleState -->

[`src/shared/types.ts`, lines 111–131](../../apps/desktop/src/shared/types.ts#L111-L131)

```ts
/** The Google account Desktop Wizard is signed in to. */
export interface GoogleUser {
  email: string
  /** Their name on the account, if it has one. */
  name: string | null
}

/**
 * Signing in with Google, for Mail (and so Google apps open in that account).
 * - `not-set-up`: this copy has no Google client ID (tenant.json's `google`), so it can't sign in.
 * - `loading`: reading the saved sign-in as the app starts.
 * - `signed-out`: nobody's signed in; `message` says why, if something went wrong.
 * - `signing-in`: waiting for the user to finish in their browser.
 * - `signed-in`: `canReadMail` is false if the user didn't allow reading their email.
 */
export type GoogleState =
  | { status: 'not-set-up' }
  | { status: 'loading' }
  | { status: 'signed-out'; message?: string }
  | { status: 'signing-in' }
  | { status: 'signed-in'; user: GoogleUser; canReadMail: boolean }
```

<!-- /code -->

The Google account, as the pages see it (see [Google sign-in and Mail](3-google.md)).
`GoogleAccount` in `src/main/google/GoogleAccount.ts` sets the state and broadcasts every change on
`assist:google-state`. The pages only ever learn who is signed in and what they allowed: the
tokens stay in the main process.

- `GoogleUser`: the account's address and, as its comment says, its name if it has one. The
  settings menu and the Mail page show them.
- `GoogleState`: told apart by `status`, each explained in its comment.
- `{ status: 'not-set-up' }`: this copy has no Google client ID, so there's nothing to sign in to.
  The Mail page says so; the Google apps page still opens Google's apps, in whatever account the
  browser is using.
- `{ status: 'signed-out'; message?: string }`: the optional message says why, for example that
  the sign-in ended or the user didn't allow it.
- `{ status: 'signing-in' }`: the sign-in page is open in the browser; the Mail page offers
  **Cancel**.
- `canReadMail: boolean`: the user can untick reading their mail on Google's consent page and
  still be signed in. Then the Mail page asks them to sign in again and allow it.

### `MailSummary` and `MailMessage`

<!-- code: apps/desktop/src/shared/types.ts#MailSummary,MailMessage -->

[`src/shared/types.ts`, lines 133–159](../../apps/desktop/src/shared/types.ts#L133-L159)

```ts
/** One email in a list (the inbox, or search results). */
export interface MailSummary {
  id: string
  /** Its conversation, which Open in Gmail opens. */
  threadId: string
  /** Who sent it: their name, or their address if the email gives no name. */
  from: string
  fromAddress: string
  subject: string
  /** The start of its text, as Gmail gives it. */
  snippet: string
  /** When it arrived (ISO). */
  date: string
  unread: boolean
}

/** An email opened on the Mail page: its text only, never its HTML. */
export interface MailMessage extends MailSummary {
  to: string
  cc: string
  /** The text: its plain-text part, or its HTML part turned into text. */
  body: string
  /** The text was too long, and was cut short (the rest is in Gmail). */
  truncated: boolean
  /** Its attachments' file names (they're opened in Gmail). */
  attachments: string[]
}
```

<!-- /code -->

An email, as the Mail page shows it. `summaryOf()` and `messageOf()` in
`src/main/google/mailText.ts` make them from Gmail's answers.

- `MailSummary`: one line in a list (the inbox, or search results).
- `id`, `threadId`: Gmail's IDs for the email and its conversation. The page sends them back to
  open the email (`mail.open(id)`) or its conversation in Gmail (`mail.openInGmail(threadId)`).
- `from`, `fromAddress`: as the comment says, the sender's name, or their address if the email
  gives no name; and their address on its own.
- `snippet`: the start of its text, which Gmail makes itself.
- `date: string`: when it arrived, as an ISO time; the page shows it as "5 minutes ago" with
  `timeAgo()` (`format.ts`, below).
- `unread`: whether it's unread in Gmail, which the list shows with a dot and in bold.
- `MailMessage extends MailSummary`: an opened email, as its comment says: its text only, never
  its HTML. `extends` means it has everything a summary has, plus who it went to (`to`, `cc`),
  `body` (its plain text, or its HTML turned into text in the main process), whether that was cut
  short (`truncated`), and its attachments' file names, which are opened in Gmail.

### `MailFeed`

<!-- code: apps/desktop/src/shared/types.ts#MailFeed -->

[`src/shared/types.ts`, lines 161–172](../../apps/desktop/src/shared/types.ts#L161-L172)

```ts
/**
 * The inbox, kept up to date in the background while signed in.
 * - `idle`: not signed in (or not allowed to read mail): nothing to show.
 * - `error`: the last check failed; `messages` are from the one before, if any.
 */
export interface MailFeed {
  status: 'idle' | 'loading' | 'ready' | 'error'
  messages: MailSummary[]
  /** How many unread emails came in since the Mail page was last looked at. */
  fresh: number
  error?: string
}
```

<!-- /code -->

The inbox, as its comment says, kept up to date in the background while someone is signed in.
`Mail` in `src/main/google/Mail.ts` sets it and broadcasts every change on `assist:mail-feed`.

- `status`: `idle` when nobody is signed in (or allowed reading mail), `loading` before the first
  check, `ready`, or `error` when the last check failed.
- `messages`: the newest emails in the inbox, newest first. After an error they're the ones from
  the last check that worked, so the list doesn't empty because of one failed check.
- `fresh`: as its comment says, how many unread emails came in since the Mail page was last looked
  at. The Mail icon gets a dot while it's above 0.
- `error?: string`: what went wrong, in plain English, with an `error`.

### `MailSearchResult` and `MailOpenResult`

<!-- code: apps/desktop/src/shared/types.ts#MailSearchResult,MailOpenResult -->

[`src/shared/types.ts`, lines 174–178](../../apps/desktop/src/shared/types.ts#L174-L178)

```ts
/** Searching Gmail from the Mail page. */
export type MailSearchResult = { ok: true; messages: MailSummary[] } | { ok: false; error: string }

/** Opening an email on the Mail page. */
export type MailOpenResult = { ok: true; mail: MailMessage } | { ok: false; error: string }
```

<!-- /code -->

The answers to `window.assist.mail.search()` and `window.assist.mail.open()`: the emails found, or
the opened email, or what went wrong, in words the user can act on (`Mail.problem()`).

### `UpdateState`

<!-- code: apps/desktop/src/shared/types.ts#UpdateState -->

[`src/shared/types.ts`, lines 180–192](../../apps/desktop/src/shared/types.ts#L180-L192)

```ts
/**
 * Settings → Check for updates.
 * - `downloaded`: a development run stops there: it has no installed copy to replace.
 * - `installing`: the installer is running; the app is about to close and start again.
 */
export type UpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'up-to-date'; version: string }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'downloaded'; version: string; path: string }
  | { status: 'installing'; version: string }
  | { status: 'error'; message: string }
```

<!-- /code -->

How Settings → Check for updates is going, which `Updater` in `src/main/updates.ts` sets and
broadcasts on `assist:update-state` (see
[Main process: startup, IPC and app plumbing](2-main-startup.md)). The settings menu's row shows
it.

- `idle`: nothing checked yet.
- `checking`, then `up-to-date` with this copy's version, or `downloading` a newer `version` with
  how far it's got (`percent`, 0 to 99).
- `downloaded`: as the comment says, a development run stops there, with the `path` the installer
  was saved to.
- `installing`: as the comment says, the installer is running and the app is about to close and
  start again.
- `error`: what went wrong, in plain English.

### `ActionResult` and `AttachResult`

<!-- code: apps/desktop/src/shared/types.ts#ActionResult,AttachResult -->

[`src/shared/types.ts`, lines 194–201](../../apps/desktop/src/shared/types.ts#L194-L201)

```ts
export type ActionResult = { ok: true; message?: string } | { ok: false; message: string }

/**
 * Attaching a screenshot: the newest one not attached yet. `no-more` when every screenshot is
 * already attached.
 */
export type AttachResult =
  { ok: true; notes: Notes } | { ok: false; reason: 'no-screenshots' | 'no-more' }
```

<!-- /code -->

The answers to two more requests.

- `{ ok: true; message?: string } | { ok: false; message: string }`: what a command action
  returns (`src/main/actions.ts`). `PanelView.runAction()` shows `message` as a toast, styled as
  an error when `ok` is false. A failure must carry a message; a success may (the screenshot
  action says "Screenshot saved", Close says nothing).
- `reason: 'no-screenshots' | 'no-more'`: why **Attach screenshot** did nothing: the folder has
  no screenshots, or every one of them is already in the draft (each click attaches the newest
  one that isn't, going one further back each time).

## `src/shared/ipc.ts`: the IPC contract

The agreement between the pages and the main process: the name of every IPC channel (`IPC`) and
the exact set of functions a page gets as `window.assist` (`AssistApi`). Three places depend on
it. `src/preload/index.ts` implements `AssistApi` by sending on these channels;
`registerIpc()` in `src/main/ipc.ts` listens on them; and `src/renderer/src/env.d.ts` tells
TypeScript that `window.assist` is an `AssistApi`.

Messages come in three styles:

- **Request and reply**: the page calls `ipcRenderer.invoke()`, the main process answers from an
  `ipcMain.handle()` handler, and the page gets a promise of that answer. If the handler throws
  (for example because the input failed its zod check), the promise rejects.
- **Fire and forget**: `ipcRenderer.send()` to an `ipcMain.on()` listener, with no answer. Used for
  frequent or one-way signals such as each keystroke in the text box. In `AssistApi`, the methods
  that return `void` are these; the ones that return a `Promise` are requests.
- **Pushed by the main process**: `webContents.send()` to a window, which the page receives
  through one of the `on...` listeners. These are the last sixteen channels.

### `IPC`

<!-- code: apps/desktop/src/shared/ipc.ts#IPC -->

[`src/shared/ipc.ts`, lines 24–89](../../apps/desktop/src/shared/ipc.ts#L24-L89)

```ts
/** IPC channel names. The preload maps them onto `window.assist`; src/main/ipc.ts handles them. */
export const IPC = {
  getState: 'assist:get-state',
  bubbleClick: 'assist:bubble-click',
  bubbleDragStart: 'assist:bubble-drag-start',
  bubbleDragEnd: 'assist:bubble-drag-end',
  bubbleDragHold: 'assist:bubble-drag-hold',
  bubblePet: 'assist:bubble-pet',
  bubblePointerInside: 'assist:bubble-pointer-inside',
  trickReady: 'assist:trick-ready',
  collapse: 'assist:collapse',
  setInteractive: 'assist:set-interactive',
  invokeAction: 'assist:invoke-action',
  openExternal: 'assist:open-external',
  copyText: 'assist:copy-text',
  notesSetText: 'assist:notes-set-text',
  notesAttachLatest: 'assist:notes-attach-latest',
  notesRemoveAttachment: 'assist:notes-remove-attachment',
  notesClear: 'assist:notes-clear',
  screenshotThumbnail: 'assist:screenshot-thumbnail',
  screenshotOpen: 'assist:screenshot-open',
  screenshotsOpenFolder: 'assist:screenshots-open-folder',
  settingsGet: 'assist:settings-get',
  settingsSetAutoStart: 'assist:settings-set-auto-start',
  settingsSetAutoSend: 'assist:settings-set-auto-send',
  settingsSetHideInFullScreen: 'assist:settings-set-hide-in-full-screen',
  settingsSetFavoriteApp: 'assist:settings-set-favorite-app',
  settingsSetTheme: 'assist:settings-set-theme',
  settingsSetHabits: 'assist:settings-set-habits',
  settingsSetRobeColor: 'assist:settings-set-robe-color',
  characterSetSize: 'assist:character-set-size',
  characterCastSpell: 'assist:character-cast-spell',
  claudeDesktopAsk: 'assist:claude-desktop-ask',
  claudeDesktopInstalled: 'assist:claude-desktop-installed',
  appUninstall: 'assist:app-uninstall',
  appsOpen: 'assist:apps-open',
  googleGet: 'assist:google-get',
  googleSignIn: 'assist:google-sign-in',
  googleCancelSignIn: 'assist:google-cancel-sign-in',
  googleSignOut: 'assist:google-sign-out',
  mailGet: 'assist:mail-get',
  mailMarkSeen: 'assist:mail-mark-seen',
  mailSearch: 'assist:mail-search',
  mailOpen: 'assist:mail-open',
  mailOpenInGmail: 'assist:mail-open-in-gmail',
  updatesGet: 'assist:updates-get',
  updatesCheck: 'assist:updates-check',
  screensaverWake: 'assist:screensaver-wake',
  // main → renderer
  modeChanged: 'assist:mode-changed',
  poseChanged: 'assist:pose-changed',
  bubbleArrive: 'assist:bubble-arrive',
  screensaverEnd: 'assist:screensaver-end',
  robeColorChanged: 'assist:robe-color-changed',
  hatChanged: 'assist:hat-changed',
  gaze: 'assist:gaze',
  familiarSees: 'assist:familiar-sees',
  occlude: 'assist:occlude',
  trickPlan: 'assist:trick-plan',
  cornerChanged: 'assist:corner-changed',
  sizeChanged: 'assist:size-changed',
  clickThroughReset: 'assist:click-through-reset',
  googleState: 'assist:google-state',
  mailFeed: 'assist:mail-feed',
  updateState: 'assist:update-state',
} as const
```

<!-- /code -->

Every channel name in one object, so the preload and the main process can't disagree about a
name: a typo is a compile error instead of a message nobody hears.

- `'assist:get-state'`: every name starts with `assist:`, so it can't clash with a channel that
  Electron or a library might use.
- `bubbleDragHold` to `trickReady`: more from her own page: the mouse button still being held
  while she's carried, a double-click to pet her, whether the pointer is over her, and a trick's
  page being ready for its plan. They're explained where they're handled (see
  [The bubble](4-bubble.md)).
- `copyText`: puts text on the clipboard.
- `notesClear`: empties the draft, for "Clear text box" in the settings menu.
- `settingsSetAutoSend`: the settings menu's "Send in Claude automatically" switch, and
  `settingsSetHideInFullScreen` its "Hide in full-screen apps" one.
- `settingsSetFavoriteApp`: a star on a tile on the Google apps page.
- `settingsSetTheme`: the settings menu's "Light mode" switch.
- `settingsSetHabits`: the menu's "Stand still", "No idle animations" and "No hat" switches. The
  main process saves the change and she does as it says straight away.
- `settingsSetRobeColor`: a colour picked for her robe in the settings menu.
- `characterSetSize`: the Smaller and Bigger buttons under Size in the settings menu. The main
  process resizes the character and saves the size.
- `characterCastSpell`: a spell picked in the Spells menu. The main process closes the panel and
  she casts it.
- `claudeDesktopAsk`, `claudeDesktopInstalled`: handing the draft to Claude Desktop, and whether
  it's installed.
- `appUninstall`: Settings → Uninstall.
- `appsOpen`: a tile on the Google apps page.
- `googleGet` to `mailOpenInGmail`: the Google sign-in and the Mail page (see
  [Google sign-in and Mail](3-google.md)). They're always answered; without a Google client the
  state is just `not-set-up` and the inbox `idle`.
- `updatesGet`, `updatesCheck`: Check for updates in Settings, answered only when the tenant has
  `updates`.
- `screensaverWake`: from the screen saver's pages, the user's back (the mouse moved, a click or a
  key). The main process only takes it from the screen saver's own windows
  (`ScreenSaver.wakeFrom()`).
- `// main → renderer`: the channels from here on go the other way. `poseChanged` carries the
  character's pose (see `character.ts`) every time it changes, `sizeChanged` her size (a
  `CharacterSize`) when it or the biggest she can be changes, `googleState` and `mailFeed` the
  Google sign-in and the inbox, and `updateState` how Check for updates is going. `broadcast()` in
  `start()` (`src/main/index.ts`) sends most of them to both windows; `hatChanged` and
  `robeColorChanged` go to both too, straight from their handlers in `src/main/ipc.ts`. The rest
  go only where they're needed: `clickThroughReset` to the panel (`resetClickThrough()` in
  `src/main/bubble/windows.ts`); `bubbleArrive`, `gaze` and `occlude` to the bubble;
  `familiarSees` to her cat's window and `trickPlan` to a trick's; and `screensaverEnd` to each of
  the screen saver's windows, to say it's time for its scene to fade away (`end()` in the screen
  saver's `open`, in `start()`).

### `AssistApi`

<!-- code: apps/desktop/src/shared/ipc.ts#AssistApi -->

[`src/shared/ipc.ts`, lines 91–246](../../apps/desktop/src/shared/ipc.ts#L91-L246)

```ts
/** The API the preload exposes to renderers as `window.assist`. */
export interface AssistApi {
  getState(): Promise<AppState>
  /** A click on the bubble; `pressedAt` is when the button went down (Date.now()). */
  bubbleClick(pressedAt?: number): void
  /** The bubble was pressed and moved: the main process makes it follow the mouse. */
  bubbleDragStart(): void
  /** Released: the character falls onto the taskbar of the display it's on. */
  bubbleDragEnd(): void
  /**
   * While she's carried: the mouse button is still down (every DRAG_CHECK.everyMs). Without word
   * for DRAG_CHECK.staleMs, the main process lets her go.
   */
  bubbleDragHold(): void
  /** Double-clicked: petted (the click before it opened or closed the panel as usual). */
  bubblePet(): void
  /** A trick's page is ready for its plan and icons (they come back through onTrickPlan). */
  trickReady(): void
  collapse(): void
  /** Tell the main process whether the pointer is over real UI (true) or a see-through area. */
  setInteractive(interactive: boolean): void
  invokeAction(id: CommandActionId): Promise<ActionResult>
  /** Opens a web (http/https) or email (mailto) link in the default app. */
  openExternal(url: string): Promise<void>
  copyText(text: string): Promise<void>
  notes: {
    setText(text: string): void
    /** Attaches the newest screenshot that isn't attached yet (each click goes one further back). */
    attachLatestScreenshot(): Promise<AttachResult>
    removeAttachment(id: string): Promise<Notes>
    /** Empties the text box and removes the attached screenshots (the files are kept). */
    clear(): Promise<Notes>
  }
  screenshots: {
    /** A small data-URL preview, or null if the file is missing. */
    thumbnail(path: string): Promise<string | null>
    open(path: string): Promise<boolean>
    openFolder(): Promise<void>
  }
  settings: {
    get(): Promise<Settings>
    setAutoStart(enabled: boolean): Promise<Settings>
    setAutoSend(autoSend: boolean): Promise<Settings>
    setHideInFullScreen(hide: boolean): Promise<Settings>
    /** Stars a Google app on the apps page (it moves to the top), or takes its star away. */
    setFavoriteApp(id: string, favorite: boolean): Promise<Settings>
    /** Light or dark mode for all of Desktop Wizard; saved. */
    setTheme(theme: Theme): Promise<Settings>
    /** Whether she stands still, and whether she does her idle animations; saved. */
    setHabits(habits: Partial<Habits>): Promise<Settings>
    /** Her robe's colour (`#rrggbb`), or null for the accent colour; saved, she changes at once. */
    setRobeColor(color: string | null): Promise<Settings>
  }
  character: {
    /** Makes her `scale` times her usual size (one of CHARACTER_SIZES); saved. */
    setSize(scale: number): Promise<CharacterSize>
    /** Casts one of her spells: the panel closes so it can be seen. */
    castSpell(spell: Spell): Promise<void>
  }
  claudeDesktop: {
    /**
     * Opens a new chat in Claude Desktop with the draft text filled in, and copies the attached
     * screenshots for the user to paste. Clears the draft and collapses the panel if it worked.
     */
    ask(text: string): Promise<AskResult>
    /** Whether Claude Desktop is installed on this PC (anything handles claude:// links). */
    isInstalled(): Promise<boolean>
  }
  /** The Google apps page. */
  apps: {
    /**
     * Opens one of Google's apps in the default browser, in the signed-in Google account if there
     * is one, and closes the panel.
     */
    open(id: GoogleAppId): Promise<void>
  }
  /** Signing in with Google (only when the tenant has a Google client ID). */
  google: {
    get(): Promise<GoogleState>
    /** Opens Google's sign-in page in the browser; progress arrives through onGoogleState. */
    signIn(): Promise<void>
    /** Stops waiting for a sign-in started in the browser. */
    cancelSignIn(): Promise<void>
    /** Forgets the sign-in, here and at Google. */
    signOut(): Promise<void>
  }
  /** The Gmail inbox, read-only (while signed in with Google). */
  mail: {
    /** The inbox as it stands; checked again first with `refresh`. */
    get(refresh?: boolean): Promise<MailFeed>
    /** The Mail page has been looked at: nothing in it is new any more. */
    markSeen(): Promise<MailFeed>
    /** Searches all the user's mail, as Gmail's search box does. */
    search(query: string): Promise<MailSearchResult>
    /** An email, as text. */
    open(id: string): Promise<MailOpenResult>
    /** Opens the email's conversation in Gmail, in the browser, and closes the panel. */
    openInGmail(threadId: string): Promise<boolean>
  }
  /** Settings → Check for updates (only when the tenant has `updates`). */
  updates: {
    get(): Promise<UpdateState>
    /**
     * Checks GitHub for a newer release and, if there is one, downloads and installs it (the app
     * then closes and starts again). Returns straight away; progress via onUpdateState.
     */
    check(): Promise<UpdateState>
  }
  /** Starts Desktop Wizard's uninstaller and quits (installed copies only). */
  uninstall(): Promise<UninstallResult>
  /**
   * Whether the mouse pointer is over her window now (it's showing, and the pointer's inside it):
   * her page checks its glow with it, as the page isn't always told when the pointer leaves.
   */
  bubblePointerInside(): Promise<boolean>
  screensaver: {
    /** The user's back (the mouse moved, a click, a key): the screen saver's pages. */
    wake(): void
  }
  /** The screen saver is ending: time for its scene to fade away (its pages). */
  onScreensaverEnd(callback: () => void): () => void
  /** Her robe's colour was changed in Settings (null: the accent colour again). */
  onRobeColorChanged(callback: (color: string | null) => void): () => void
  /** Settings → No hat was flipped (true: her hat's off): her windows. */
  onHatChanged(callback: (noHat: boolean) => void): () => void
  /** Which way she's to look at the pointer while she watches it (null: done watching). */
  onGaze(callback: (gaze: { x: number; y: number } | null) => void): () => void
  /**
   * Where she is (the middle of her, DIPs across the cat's window), what she's doing, and when the
   * cat goes: her familiar's page.
   */
  onFamiliarSees(callback: (seen: { x: number; pose: Pose; ends: number }) => void): () => void
  /** A trick's plan and its icons (JSON): the trick's page. */
  onTrickPlan(callback: (trick: string) => void): () => void
  /**
   * A window in front of her (its rect on the screen, DIPs) while she's behind it, peeking round
   * it: the part of her behind it is hidden. Null: nothing in front of her.
   */
  onOcclude(
    callback: (rect: { x: number; y: number; width: number; height: number } | null) => void,
  ): () => void
  onModeChanged(callback: (mode: Mode) => void): () => void
  /** The character's pose changed (walking, fidgeting, dangling...). */
  onPoseChanged(callback: (pose: Pose) => void): () => void
  /** Her window has just been shown as the app starts: time for her to appear (the bubble's page). */
  onArrive(callback: () => void): () => void
  onCornerChanged(callback: (corner: Corner) => void): () => void
  /** Her size changed, or the biggest she can be on her screen did. */
  onSizeChanged(callback: (size: CharacterSize) => void): () => void
  /** The panel was just shown with click-through reset; `pointer` is where the mouse is now. */
  onClickThroughReset(callback: (pointer: Point) => void): () => void
  onGoogleState(callback: (state: GoogleState) => void): () => void
  /** The inbox changed (checked in the background, or seen). */
  onMailFeed(callback: (feed: MailFeed) => void): () => void
  onUpdateState(callback: (state: UpdateState) => void): () => void
}
```

<!-- /code -->

The API a page sees as `window.assist`. Each method maps onto one channel in `IPC`. Related calls
are grouped into nested objects (`notes`, `screenshots`, `settings`, `character`,
`claudeDesktop`, `apps`, `google`, `mail`, `updates`, `screensaver`), which is only for
readability. Every page gets all of them, but `google` and `mail` only work when the tenant has a
Google client, and `updates` only when it has `updates`; the panel checks `branding` to know which
to call.

- `getState(): Promise<AppState>`: called once when a page loads (`useAssistState()`).
- `bubbleClick(pressedAt?: number): void`: this and the next three are fire-and-forget calls into
  `BubbleController` (`clickBubble()`, `startDrag()`, `endDrag()`, `collapse()`). `pressedAt` is
  when the mouse button went down, which tells the main process whether the press itself closed
  the panel.
- `bubbleDragEnd(): void`: as its comment says, on release the character falls onto the taskbar of
  the display it's on (`BubbleController.endDrag()`).
- `setInteractive(interactive: boolean): void`: the heart of click-through. `useClickThrough()`
  sends `true` when the pointer moves onto an element marked `data-hit` and `false` when it
  leaves; the main process then turns mouse input on or off for that window with
  `setIgnoreMouseEvents()`.
- `invokeAction(id: CommandActionId): Promise<ActionResult>`: runs a command action; only command
  ids are allowed (see `CommandActionId`).
- `openExternal(url: string): Promise<void>`: opens a link, such as Claude's download page or
  **More from Google**. The main process only accepts web (`http:`, `https:`) and email
  (`mailto:`) addresses (`ExternalUrl` in `src/main/ipc.ts`).
- `setText(text: string): void`: sent on every keystroke, so it doesn't wait for an answer.
  `NotesStore` saves the draft to disk about half a second after typing stops.
- `clear(): Promise<Notes>`: empties the text and removes the attachments from the draft, and
  returns the empty draft. The screenshot files themselves stay in the folder.
- `thumbnail(path: string): Promise<string | null>`: returns the preview as a _data URL_, the
  image encoded into a `data:image/...` string. The page can't load files from disk itself; its
  Content-Security-Policy (`index.html`) only allows images from the app or from data URLs.
- `setAutoSend(autoSend: boolean)`: saves "Send in Claude automatically", and returns the settings
  as they now are, like the other `settings` calls. `setHideInFullScreen(hide)` does the same for
  Hide in full-screen apps, `setFavoriteApp(id, favorite)` for a star on the Google apps page, and
  `setTheme(theme)` for light or dark mode.
- `setHabits(habits: Partial<Habits>): Promise<Settings>`: whether she stands still, whether she
  does her idle animations and whether she wears her hat, saved; any of them at once. She does as
  it says at once, not only after a restart. (Its comment mentions only the first two.)
- `setRobeColor(color: string | null): Promise<Settings>`: as its comment says, her robe's colour
  as `#rrggbb`, or `null` for the accent colour again; saved, and she changes at once, through
  `onRobeColorChanged` in both windows.
- `character.setSize(scale: number): Promise<CharacterSize>`: as its comment says, makes the
  character `scale` times her usual size, which must be one of `CHARACTER_SIZES` (the main process
  refuses any other number), and saves it. The answer is her size as it now is, which may be
  smaller than asked for if that's too big for her screen. The same size also arrives through
  `onSizeChanged`, which is what Size in the settings menu actually shows (it ignores the
  answer).
- `character.castSpell(spell: Spell): Promise<void>`: as its comment says, casts one of her spells
  (`Spell` in `spells.ts`, above), and the panel closes so it can be seen. There's no answer: what
  she does next arrives as her pose changes, like anything else she does.
- `ask(text: string): Promise<AskResult>`: only the text is passed; the main process takes the
  screenshots from its own copy of the draft. It resolves once Claude Desktop has been asked to
  open; sending the question there carries on in the main process afterwards, and there's no reply
  to wait for, because the conversation carries on in Claude Desktop.
- `isInstalled(): Promise<boolean>`: whether anything on the PC opens `claude://` links. The
  panel asks each time it opens, to warn before anything is typed.
- `apps.open(id: GoogleAppId): Promise<void>`: as its comment says, opens one of Google's apps in
  the browser, in the signed-in Google account if there is one, and closes the panel. Only an
  app's ID goes over, never an address (see `googleApps.ts`, below).
- `google.get()`: the sign-in's state. `signIn()` resolves straight away, because signing in
  happens in the browser and can take minutes; progress arrives through `onGoogleState`.
  `cancelSignIn()` stops waiting for the browser, and `signOut()` forgets the sign-in here and at
  Google (see [Google sign-in and Mail](3-google.md)).
- `mail.get(refresh?: boolean): Promise<MailFeed>`: the inbox. As its comment says, `refresh`
  checks it again first; without it, it's still checked again if the last check is more than 20
  seconds old. The answer also arrives through `onMailFeed`, like every other change.
- `markSeen()`: as its comment says, the Mail page has been looked at, so nothing in it is new any
  more. The panel calls it as the Mail page opens and again as it closes.
- `search(query)`, `open(id)`: as their comments say, a search of all the user's mail, and one
  email as text. Each answers with the result or a message saying what went wrong.
- `openInGmail(threadId)`: as its comment says, opens the email's conversation in Gmail, in the
  browser, and closes the panel. `false` if nobody's signed in.
- `updates.check(): Promise<UpdateState>`: as the comment says, checks for a newer release and
  installs it, but returns straight away, already `checking`; progress arrives through
  `onUpdateState`. If there's an update, the app closes and starts again as the new version.
- `uninstall(): Promise<UninstallResult>`: starts the uninstaller; the app quits if it worked.
- `screensaver.wake(): void`: as its comment says, the user's back (the mouse moved, a click, a
  key), from the screen saver's pages. Fire and forget: the page needn't wait, as the main process
  answers by telling every page to fade away.
- `onScreensaverEnd(callback: () => void): () => void`: as its comment says, the screen saver is
  ending, so its scene should fade away; only its pages listen.
- `onRobeColorChanged`, `onHatChanged`: as their comments say, her robe's colour or her hat changed
  in Settings, so she's drawn again. `onGaze`, `onFamiliarSees`, `onTrickPlan` and `onOcclude`
  serve her own page, her cat's and her tricks' (see [The bubble](4-bubble.md)).
- `onModeChanged(callback: (mode: Mode) => void): () => void`: each `on...` method starts
  listening and returns a function that stops. That suits React's `useEffect`, whose cleanup
  step can simply call it (see `useAssistState()`).
- `onPoseChanged(callback: (pose: Pose) => void): () => void`: as its comment says, the character's
  pose changed. The bubble's page uses it to animate the character.
- `onArrive(callback: () => void): () => void`: as its comment says, her window has just been shown
  as the app starts, so the bubble's page can start her forming out of white motes then (on the
  `bubbleArrive` channel, sent once).
- `onSizeChanged(callback: (size: CharacterSize) => void): () => void`: as its comment says, her
  size changed, or the biggest she can be on her screen did (after she was dragged to another
  display, say). The bubble's page redraws her at the new size, and the panel lays itself out for
  it.
- `onClickThroughReset(callback: (pointer: Point) => void): () => void`: `pointer` is the mouse
  position relative to the panel window, so the page can decide at once whether the pointer is
  over real UI.
- `onGoogleState`, `onMailFeed`: every change of the Google sign-in, and of the inbox (checked in
  the background, or seen).

## `src/shared/format.ts`: screenshot labels and times

Two small text helpers. `AttachmentChip.tsx` uses `screenshotLabel()` for the label on each
screenshot chip in the text box, and the Mail page uses `timeAgo()` to say when each email
arrived. The file has no Electron or React code in it, and `tests/format.test.ts` tests it
directly. It's short, so here it is whole.

### `screenshotLabel()` and `timeAgo()`

<!-- code: apps/desktop/src/shared/format.ts -->

[`src/shared/format.ts`, lines 1–29](../../apps/desktop/src/shared/format.ts#L1-L29)

```ts
const SCREENSHOT_NAME =
  /^Screenshot (\d{4})-(\d{2})-(\d{2}) (\d{2})(\d{2})(\d{2})(?: \(\d+\))?\.png$/
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/**
 * Short chip label for a screenshot file: "Screenshot 14:03" if it was taken today, otherwise
 * "Screenshot 2 Oct 14:03". Unrecognised names are shown as-is.
 */
export function screenshotLabel(fileName: string, now: Date = new Date()): string {
  const match = SCREENSHOT_NAME.exec(fileName)
  if (!match) return fileName
  const [, year, month, day, hour, minute] = match.map(Number) as number[]
  const time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
  const today = year === now.getFullYear() && month === now.getMonth() + 1 && day === now.getDate()
  return today ? `Screenshot ${time}` : `Screenshot ${day} ${MONTHS[(month ?? 1) - 1]} ${time}`
}

/** How long ago something happened, briefly: "just now", "5m ago", "3h ago", "2d ago", "12 Sep". */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const then = new Date(iso)
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000)
  if (Number.isNaN(minutes)) return ''
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h ago`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))}d ago`
  const date = `${then.getDate()} ${MONTHS[then.getMonth()]}`
  return then.getFullYear() === now.getFullYear() ? date : `${date} ${then.getFullYear()}`
}
```

<!-- /code -->

Turns a screenshot's file name into a short label: just the time for today's screenshots, the
date and time for older ones.

- `SCREENSHOT_NAME =`: matches the names that `screenshotFileName()` in
  `src/main/screenshots/files.ts` creates, such as `Screenshot 2026-10-02 140311.png`. The
  parentheses capture year, month, day, hour, minute and second. `(?: \(\d+\))?` allows an
  optional ` (2)` for a second capture in the same second, without capturing the number.
- `now: Date = new Date()`: a default parameter. The tests pass a fixed date so the result
  doesn't depend on the day they run.
- `if (!match) return fileName`: any other name is shown as it is.
- `const [, year, month, day, hour, minute] = match.map(Number)`: turns the captured text into
  numbers. The leading comma skips `match[0]`, the whole name; the seconds are captured but not
  used.
- `month === now.getMonth() + 1`: JavaScript months count from 0, file names from 1. Both the
  file name and `now` use the local clock, so "today" is the user's today.
- `(month ?? 1) - 1`: the regex guarantees `month` is there, but this project turns on
  TypeScript's `noUncheckedIndexedAccess` setting, which treats every array element as possibly
  missing. The `?? 1` fallback satisfies the compiler.

`timeAgo()`, as its comment says, turns an ISO time into a short "how long ago":

- `Math.floor((now.getTime() - then.getTime()) / 60_000)`: the whole minutes since then.
  `Math.floor` rounds down, so 90 minutes is "1h ago".
- `if (Number.isNaN(minutes)) return ''`: a time that can't be read gives "not a number", and then
  nothing is shown.
- "just now" under a minute, then minutes, hours, and days for up to a week.
- After a week, the date (`12 Sep`), with the year only if it isn't this year (`12 Sep 2025`).

## `src/shared/claudeDesktop.ts`: where to get Claude Desktop, and how long a question can be

The parts of the Claude Desktop hand-over that both sides need. The rest of that feature is in the
main process (`src/main/claudeDesktop.ts`, see [Claude Desktop](8-claude-desktop.md)), but a page
can't import main-process files, so what the panel needs too lives here.

### The whole file

<!-- code: apps/desktop/src/shared/claudeDesktop.ts -->

[`src/shared/claudeDesktop.ts`, lines 1–20](../../apps/desktop/src/shared/claudeDesktop.ts#L1-L20)

```ts
// Claude Desktop, which the Ask page's questions are handed to (main/claudeDesktop.ts opens it).

/** Where people get Claude Desktop when it isn't installed (IT may install it for them instead). */
export const CLAUDE_DOWNLOAD_PAGE = 'https://claude.com/download'

/** Claude Desktop cuts a `q` prompt off at about 14,000 characters, so stay under that. */
export const MAX_PROMPT_LENGTH = 12_000

/**
 * The text box's draft with `question` added after what's already there (an email, say, from
 * Mail's Ask about it), cut short at its end to fit in MAX_PROMPT_LENGTH. What they'd already
 * written is never cut: if there's hardly room left after it, the question goes in whole, and
 * asking says it's too long.
 */
export function addToDraft(draft: string, question: string): string {
  const before = draft.trim() ? `${draft.trimEnd()}\n\n` : ''
  const room = MAX_PROMPT_LENGTH - before.length
  const fits = question.length <= room || room < 500
  return before + (fits ? question : `${question.slice(0, room - 1)}…`)
}
```

<!-- /code -->

Anthropic's download page for Claude Desktop. Questions are always answered in Claude Desktop, so
when the panel finds that it isn't installed (as the panel opens, or when asking fails with
`not-installed`), it shows a banner saying so, with a **Download** button that opens this page in
the browser (`window.assist.openExternal()`, which allows `https:` links). As the comment says,
someone may also have had Claude Desktop installed for them instead, by whoever looks after their
PC.

`MAX_PROMPT_LENGTH = 12_000`: the longest question Claude Desktop is handed. Its link cuts a
prompt off at about 14,000 characters, so a longer one would arrive with its end missing and no
warning; 12,000 leaves a margin. The main process refuses anything longer (`too-long`, see
[`ClaudeDesktop.ask()`](8-claude-desktop.md#claudedesktopask)), and `addToDraft()` uses it too.

`addToDraft()`: what **Ask Claude about it** on an email puts in the text box (`askAbout` in
`PanelView.tsx`).

- `before`: if the box already has something in it, that text with a blank line after it
  (`trimEnd()` drops any spaces or blank lines at its end first); otherwise nothing.
- `room`: how much of `MAX_PROMPT_LENGTH` is left after it.
- `fits`: the question goes in whole if it fits, or if there's hardly any room left (under 500
  characters, too little for a useful question). Then asking says it's too long, and the user can
  shorten their own text.
- Otherwise the question is cut to fill the room exactly, ending in `…` so it's plain that some
  was left out. Only the question is ever cut, never what they'd written themselves: the
  question's end is the email's body, which is still in Gmail.

## `src/shared/googleApps.ts`: Google's apps

The Google apps page: Google's apps, each opened in the browser. As the comment at the top of the
file says, both sides need the list: the page (`GoogleAppsPage.tsx`) to show the tiles, and the
main process to open them. The page only ever sends an app's ID (`window.assist.apps.open(id)`);
the main process looks the address up here, so the page can't use it to open anything else. With
a Google account signed in (for Mail), each app opens in that account, which matters when the
browser is signed in to several. Without one, it opens in whatever account the browser is using.
`tests/googleApps.test.ts` checks the list and both functions.

### `GoogleApp` and `GOOGLE_APPS`

<!-- code: apps/desktop/src/shared/googleApps.ts#GoogleApp,GOOGLE_APPS -->

[`src/shared/googleApps.ts`, lines 1–31](../../apps/desktop/src/shared/googleApps.ts#L1-L31)

```ts
// The Google apps page: Google's apps, each opened in the browser. With a Google account signed in
// (for Mail), each opens in that account (`authuser`), which matters when the browser is signed in
// to several. Shared by the page (which shows them) and the main process (which opens them).

export interface GoogleApp {
  id: string
  name: string
  /** Its address on the web. */
  url: string
}

/** In the order the page shows them, before the starred ones are put first. */
export const GOOGLE_APPS = [
  { id: 'gmail', name: 'Gmail', url: 'https://mail.google.com/mail/' },
  { id: 'calendar', name: 'Calendar', url: 'https://calendar.google.com/calendar/' },
  { id: 'drive', name: 'Drive', url: 'https://drive.google.com/' },
  { id: 'docs', name: 'Docs', url: 'https://docs.google.com/document/' },
  { id: 'sheets', name: 'Sheets', url: 'https://docs.google.com/spreadsheets/' },
  { id: 'slides', name: 'Slides', url: 'https://docs.google.com/presentation/' },
  { id: 'forms', name: 'Forms', url: 'https://docs.google.com/forms/' },
  { id: 'meet', name: 'Meet', url: 'https://meet.google.com/' },
  { id: 'chat', name: 'Chat', url: 'https://chat.google.com/' },
  { id: 'keep', name: 'Keep', url: 'https://keep.google.com/' },
  { id: 'photos', name: 'Photos', url: 'https://photos.google.com/' },
  { id: 'contacts', name: 'Contacts', url: 'https://contacts.google.com/' },
  { id: 'maps', name: 'Maps', url: 'https://www.google.com/maps/' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/' },
  { id: 'news', name: 'News', url: 'https://news.google.com/' },
  { id: 'translate', name: 'Translate', url: 'https://translate.google.com/' },
  { id: 'search', name: 'Search', url: 'https://www.google.com/' },
] as const satisfies readonly GoogleApp[]
```

<!-- /code -->

- `GoogleApp`: one app: its ID, its name on the tile, and its address on the web.
- `GOOGLE_APPS`: the 17 apps, as its comment says in the order the page shows them before the
  starred ones are put first. Every address is on one of Google's own `https` sites, which a test
  checks. The tiles' pictures aren't here: `GoogleAppsPage.tsx` draws each as a plain icon on a
  colour of its own, not Google's logos.
- `as const satisfies readonly GoogleApp[]`: `satisfies` checks every entry is a `GoogleApp`,
  and `as const` keeps each `id` as its exact string, which the next line needs.

### `GoogleAppId` and `GOOGLE_APP_IDS`

<!-- code: apps/desktop/src/shared/googleApps.ts#GoogleAppId,GOOGLE_APP_IDS -->

[`src/shared/googleApps.ts`, lines 33–35](../../apps/desktop/src/shared/googleApps.ts#L33-L35)

```ts
export type GoogleAppId = (typeof GOOGLE_APPS)[number]['id']

export const GOOGLE_APP_IDS = GOOGLE_APPS.map((app) => app.id) as [GoogleAppId, ...GoogleAppId[]]
```

<!-- /code -->

- `GoogleAppId`: the type of an app's ID, `'gmail' | 'calendar' | ... | 'search'`, worked out
  from the list. `AssistApi.apps.open()` takes only these, and the tiles' icons in
  `GoogleAppsPage.tsx` are a `Record<GoogleAppId, ...>`, so adding an app without an icon is a
  compile error.
- `GOOGLE_APP_IDS`: the same IDs as a real array, for the check at runtime: the main process's
  handler for `assist:apps-open` takes `z.enum(GOOGLE_APP_IDS)`. `z.enum()` wants a list with at
  least one entry, which is what `as [GoogleAppId, ...GoogleAppId[]]` tells TypeScript (`map()`
  alone gives a plain array, which could be empty).

### `MORE_GOOGLE_APPS`

<!-- code: apps/desktop/src/shared/googleApps.ts#MORE_GOOGLE_APPS -->

[`src/shared/googleApps.ts`, lines 37–38](../../apps/desktop/src/shared/googleApps.ts#L37-L38)

```ts
/** All of Google's apps and services, for "More from Google". */
export const MORE_GOOGLE_APPS = 'https://about.google/products/'
```

<!-- /code -->

As its comment says, Google's page of all its apps and services, for **More from Google** at the
end of the page. It opens through `window.assist.openExternal()`, like any web link.

### `googleAppUrl()`

<!-- code: apps/desktop/src/shared/googleApps.ts#googleAppUrl -->

[`src/shared/googleApps.ts`, lines 40–46](../../apps/desktop/src/shared/googleApps.ts#L40-L46)

```ts
/** The app's address, in the signed-in account if there is one. */
export function googleAppUrl(app: GoogleApp, email: string | null): string {
  if (!email) return app.url
  const url = new URL(app.url)
  url.searchParams.set('authuser', email)
  return url.href
}
```

<!-- /code -->

An app's address, as its comment says, in the signed-in account if there is one. The main process
calls it with the address of whoever is signed in to Google (`GoogleAccount.user`), or `null`.

- `url.searchParams.set('authuser', email)`: Google's sites take `authuser` to pick which of the
  browser's signed-in accounts to use. An address works as well as an account's number, and
  unlike a number it doesn't depend on the order the browser signed in. `URL` encodes it properly,
  and keeps whatever the address already had.

### `orderApps()`

<!-- code: apps/desktop/src/shared/googleApps.ts#orderApps -->

[`src/shared/googleApps.ts`, lines 48–58](../../apps/desktop/src/shared/googleApps.ts#L48-L58)

```ts
/**
 * The apps in the order the page shows them: the starred ones first, then the rest, each keeping
 * the order they came in.
 */
export function orderApps<T extends { id: string }>(apps: readonly T[], favorites: string[]): T[] {
  const starred = new Set(favorites)
  return [
    ...apps.filter((app) => starred.has(app.id)),
    ...apps.filter((app) => !starred.has(app.id)),
  ]
}
```

<!-- /code -->

The order the page shows the apps in, as its comment says: the starred ones first, then the rest,
both keeping the list's own order.

- `<T extends { id: string }>`: any kind of item with an `id`, which keeps the function easy to
  test with plain objects.
- `new Set(favorites)`: a `Set` answers "is this ID starred?" (`has`) without searching the whole
  list each time.
- `[...apps.filter(...), ...apps.filter(...)]`: the starred apps, then the others, joined into one
  new list. The list it was given isn't changed. A star for an app that's no longer in the list
  (saved by an older version, say) simply matches nothing.

## `src/preload/index.ts`: the bridge to the page

A _preload script_ runs inside each window (the bubble, the panel, and the clones', the vision's,
the spells' and the screen saver's windows) just before the page's own code. This
one builds `window.assist` and is the only route from a page to the main process. To see why it
exists, look at how the windows are created (`webPreferences` in `src/main/bubble/windows.ts`):

- `contextIsolation: true`: the preload runs in its own JavaScript "world", with its own globals,
  separate from the page's. The page can't see or tamper with the preload's variables, including
  its `ipcRenderer`.
- `nodeIntegration: false`: the page has no Node.js at all: no `require`, no file access.
- `sandbox: true`: even the preload gets only a small part of Electron and Node, and can't load
  other files at runtime. So electron-vite bundles `@shared/ipc` into the built
  `out/preload/index.js`, which contains its own copy of `IPC`.

**contextBridge** is Electron's way across the wall between the two worlds: it copies a chosen
object into the page's world. The page therefore gets a fixed list of functions, each sending
one specific channel with only the arguments it names. It never gets `ipcRenderer` itself, which
would let it send anything on any channel.

### `subscribe()`

<!-- code: apps/desktop/src/preload/index.ts#subscribe -->

[`src/preload/index.ts`, lines 4–10](../../apps/desktop/src/preload/index.ts#L4-L10)

```ts
function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}
```

<!-- /code -->

Starts listening on a channel the main process pushes to, and returns a function that stops
listening. Every `on...` method in `api` uses it.

- `const listener = (_event: IpcRendererEvent, payload: T) => callback(payload)`: Electron calls
  a listener with an event object first. That object's `sender` is the `ipcRenderer` itself, so
  passing it on would hand the page the very thing the isolation hides. The wrapper passes only
  the payload.
- `ipcRenderer.removeListener(channel, listener)`: removing a listener needs the exact function
  that was added. The returned closure keeps hold of `listener`, so the page never has to hand
  its callback back to unsubscribe.

### `api`

<!-- code: apps/desktop/src/preload/index.ts#api -->

[`src/preload/index.ts`, lines 12–96](../../apps/desktop/src/preload/index.ts#L12-L96)

```ts
const api: AssistApi = {
  getState: () => ipcRenderer.invoke(IPC.getState),
  bubbleClick: (pressedAt) => ipcRenderer.send(IPC.bubbleClick, pressedAt),
  bubbleDragStart: () => ipcRenderer.send(IPC.bubbleDragStart),
  bubbleDragEnd: () => ipcRenderer.send(IPC.bubbleDragEnd),
  bubbleDragHold: () => ipcRenderer.send(IPC.bubbleDragHold),
  bubblePet: () => ipcRenderer.send(IPC.bubblePet),
  bubblePointerInside: () => ipcRenderer.invoke(IPC.bubblePointerInside),
  trickReady: () => ipcRenderer.send(IPC.trickReady),
  collapse: () => ipcRenderer.send(IPC.collapse),
  setInteractive: (interactive) => ipcRenderer.send(IPC.setInteractive, interactive),
  invokeAction: (id) => ipcRenderer.invoke(IPC.invokeAction, id),
  openExternal: (url) => ipcRenderer.invoke(IPC.openExternal, url),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  notes: {
    setText: (text) => ipcRenderer.send(IPC.notesSetText, text),
    attachLatestScreenshot: () => ipcRenderer.invoke(IPC.notesAttachLatest),
    removeAttachment: (id) => ipcRenderer.invoke(IPC.notesRemoveAttachment, id),
    clear: () => ipcRenderer.invoke(IPC.notesClear),
  },
  screenshots: {
    thumbnail: (path) => ipcRenderer.invoke(IPC.screenshotThumbnail, path),
    open: (path) => ipcRenderer.invoke(IPC.screenshotOpen, path),
    openFolder: () => ipcRenderer.invoke(IPC.screenshotsOpenFolder),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    setAutoStart: (enabled) => ipcRenderer.invoke(IPC.settingsSetAutoStart, enabled),
    setAutoSend: (autoSend) => ipcRenderer.invoke(IPC.settingsSetAutoSend, autoSend),
    setHideInFullScreen: (hide) => ipcRenderer.invoke(IPC.settingsSetHideInFullScreen, hide),
    setTheme: (theme) => ipcRenderer.invoke(IPC.settingsSetTheme, theme),
    setHabits: (habits) => ipcRenderer.invoke(IPC.settingsSetHabits, habits),
    setRobeColor: (color) => ipcRenderer.invoke(IPC.settingsSetRobeColor, color),
    setFavoriteApp: (id, favorite) =>
      ipcRenderer.invoke(IPC.settingsSetFavoriteApp, { id, favorite }),
  },
  character: {
    setSize: (scale) => ipcRenderer.invoke(IPC.characterSetSize, scale),
    castSpell: (spell) => ipcRenderer.invoke(IPC.characterCastSpell, spell),
  },
  claudeDesktop: {
    ask: (text) => ipcRenderer.invoke(IPC.claudeDesktopAsk, text),
    isInstalled: () => ipcRenderer.invoke(IPC.claudeDesktopInstalled),
  },
  apps: {
    open: (id) => ipcRenderer.invoke(IPC.appsOpen, id),
  },
  google: {
    get: () => ipcRenderer.invoke(IPC.googleGet),
    signIn: () => ipcRenderer.invoke(IPC.googleSignIn),
    cancelSignIn: () => ipcRenderer.invoke(IPC.googleCancelSignIn),
    signOut: () => ipcRenderer.invoke(IPC.googleSignOut),
  },
  mail: {
    get: (refresh) => ipcRenderer.invoke(IPC.mailGet, refresh ?? false),
    markSeen: () => ipcRenderer.invoke(IPC.mailMarkSeen),
    search: (query) => ipcRenderer.invoke(IPC.mailSearch, query),
    open: (id) => ipcRenderer.invoke(IPC.mailOpen, id),
    openInGmail: (threadId) => ipcRenderer.invoke(IPC.mailOpenInGmail, threadId),
  },
  updates: {
    get: () => ipcRenderer.invoke(IPC.updatesGet),
    check: () => ipcRenderer.invoke(IPC.updatesCheck),
  },
  uninstall: () => ipcRenderer.invoke(IPC.appUninstall),
  screensaver: {
    wake: () => ipcRenderer.send(IPC.screensaverWake),
  },
  onScreensaverEnd: (callback) => subscribe(IPC.screensaverEnd, () => callback()),
  onRobeColorChanged: (callback) => subscribe(IPC.robeColorChanged, callback),
  onHatChanged: (callback) => subscribe(IPC.hatChanged, callback),
  onGaze: (callback) => subscribe(IPC.gaze, callback),
  onFamiliarSees: (callback) => subscribe(IPC.familiarSees, callback),
  onOcclude: (callback) => subscribe(IPC.occlude, callback),
  onTrickPlan: (callback) => subscribe(IPC.trickPlan, callback),
  onModeChanged: (callback) => subscribe(IPC.modeChanged, callback),
  onPoseChanged: (callback) => subscribe(IPC.poseChanged, callback),
  onArrive: (callback) => subscribe(IPC.bubbleArrive, callback),
  onCornerChanged: (callback) => subscribe(IPC.cornerChanged, callback),
  onSizeChanged: (callback) => subscribe(IPC.sizeChanged, callback),
  onClickThroughReset: (callback) => subscribe(IPC.clickThroughReset, callback),
  onGoogleState: (callback) => subscribe(IPC.googleState, callback),
  onMailFeed: (callback) => subscribe(IPC.mailFeed, callback),
  onUpdateState: (callback) => subscribe(IPC.updateState, callback),
}
```

<!-- /code -->

The implementation of `AssistApi`: one line per method, each sending its channel from `IPC`.

- `const api: AssistApi`: the type annotation makes TypeScript check that every method exists
  with the right parameters, and lets it infer parameter types (for example, `interactive` is a
  `boolean`). It can't check the answers: `ipcRenderer.invoke()` returns `Promise<any>`, so the
  main process's handlers must return what `AssistApi` promises by agreement.
- `ipcRenderer.invoke(IPC.getState)`: request and reply. Nothing extra is passed, which matters
  because the main process checks that no-argument channels really receive no argument
  (`NoArgs` in `src/main/ipc.ts`).
- `ipcRenderer.send(IPC.bubbleClick, pressedAt)`: fire and forget, as for the other `void`
  methods, with the press time.
- `setSize: (scale) => ipcRenderer.invoke(IPC.characterSetSize, scale)`: the request from Size in
  the settings menu, with the size as a plain number. The main process checks it's one of
  `CHARACTER_SIZES`.
- `castSpell: (spell) => ipcRenderer.invoke(IPC.characterCastSpell, spell)`: the Spells menu's
  request, with the spell's name. The main process checks it's one of `SPELLS`.
- `ipcRenderer.invoke(IPC.settingsSetFavoriteApp, { id, favorite })`: a request carries one
  argument, checked by one schema in the main process, so the two values go as one object.
- `open: (id) => ipcRenderer.invoke(IPC.appsOpen, id)`: a Google app by its ID only. The main
  process makes the address from the ID, so a page can't use this to open anything else.
- `google: { ... }`: four requests with nothing to send. As with the rest, no token comes back:
  `get()` answers with the `GoogleState`, and the others with nothing.
- `ipcRenderer.invoke(IPC.mailGet, refresh ?? false)`: `refresh` is optional for the page, but
  the main process's check for this channel wants a real `true` or `false`, so a missing one is
  sent as `false`.
- `open: (id) => ipcRenderer.invoke(IPC.mailOpen, id)`, `openInGmail: (threadId) => ...`: Gmail's
  IDs, as the page got them in a `MailSummary`. The main process checks their characters before
  they go anywhere near an address (`GmailId` in `src/main/ipc.ts`).
- `wake: () => ipcRenderer.send(IPC.screensaverWake)`: fire and forget, with nothing more to say
  than that the user's back.
- `subscribe(IPC.screensaverEnd, () => callback())`: the end carries no data, so the page's
  callback is called with no arguments, matching its `() => void` type.
- `onPoseChanged: (callback) => subscribe(IPC.poseChanged, callback)`: the character's pose, passed
  on as it arrives, like the mode, the corner, her size and every other `on...` method.
- `onArrive: (callback) => subscribe(IPC.bubbleArrive, callback)`: the word that her window is
  showing as the app starts, passed on the same way.

### `contextBridge.exposeInMainWorld()`

The last line of the file, `contextBridge.exposeInMainWorld('assist', api)`, publishes `api` to
the page as `window.assist` ("main world" is Electron's name for the page's own world). From then
on the renderer calls `window.assist.claudeDesktop.ask(...)` and so on, and
`src/renderer/src/env.d.ts` declares `window.assist` as an `AssistApi` so those calls are
type-checked too.
