# The pages: entry points, styles, hooks and views

[← Code Guide](CODE_GUIDE.md)

This part covers the renderer's own files: the HTML page every overlay window loads, the startup
script, the stylesheet, two small helpers, the clones' wandering and the heroes of her vision, the
hooks (most of them connecting React to the main process), and six of the views (the bubble, her
clones, her vision, her spells' effects, the screen saver and the panel). The other three,
`BattleView`, `FamiliarView` and `TrickView`, aren't covered yet. The building blocks the views use
are covered in [the components part](7-renderer-components.md). If React is new to you: a React
_component_ is a function that returns a description of what to show, written in JSX (HTML-like tags
inside TypeScript, in `.tsx` files), and whenever the data it uses changes, React calls it again and
updates only the parts of the page that changed.

## `src/renderer/index.html`: the page every window loads

The bubble window, the panel window, and the clones', the vision's, the spells' and the screen
saver's windows all load this one page. It's almost
empty: a `<div>` for React to fill and a script tag that starts the app. The interesting part is
the security policy.

<!-- code: apps/desktop/src/renderer/index.html -->

[`src/renderer/index.html`, lines 1–15](../../apps/desktop/src/renderer/index.html#L1-L15)

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta
      http-equiv="Content-Security-Policy"
      content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"
    />
    <title>Desktop Wizard</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./src/main.tsx"></script>
  </body>
</html>
```

<!-- /code -->

- `http-equiv="Content-Security-Policy"`: a Content-Security-Policy (CSP) is a set of rules the
  browser enforces about what the page may load and run. Even if something managed to slip markup
  into the page (say, a crafted email on the Mail page), the browser would refuse to run scripts
  from anywhere but the app itself. It's a second lock behind the sandbox and context isolation set
  in `createOverlayWindow` (src/main/bubble/windows.ts).
- `default-src 'self'`: anything without its own rule below may only come from the app's own
  origin: the built files, or the Vite dev server during `npm run dev`.
- `script-src 'self'`: scripts only from the app's own files. Inline `<script>` blocks and `eval`
  are blocked.
- `style-src 'self' 'unsafe-inline'`: the app's stylesheets plus inline styles. During
  `npm run dev`, Vite injects the CSS as `<style>` tags, which needs `'unsafe-inline'`.
- `img-src 'self' data:`: images from the app itself or `data:` URLs, which is how screenshot
  thumbnails arrive (see `useThumbnail` below).
- `connect-src 'self'`: the page can't `fetch` anything from the internet. Only the main process
  talks to Google (see [Google sign-in and Mail](3-google.md)).
- `object-src 'none'; base-uri 'none'; form-action 'none'`: no plugins (`<object>`, `<embed>`), no
  `<base>` tag that could redirect relative links, and no form submissions anywhere.
- `<div id="root"></div>`: the empty element React takes over (see `main.tsx`).
- `<script type="module" src="./src/main.tsx"></script>`: the entry point. Vite compiles
  `main.tsx` and everything it imports into plain JavaScript and, in the build, rewrites this tag to
  point at the bundled file.

## `src/renderer/src/main.tsx`: choosing the page for each window

The first code that runs in each window. It works out which window it's in and renders the
matching view. `BubbleView`, `PanelView`, `ClonesView` and the rest are React components: functions
whose names start with a capital letter and return JSX. In JSX, `<BubbleView />` means "render the
`BubbleView` component here".

<!-- code: apps/desktop/src/renderer/src/main.tsx -->

[`src/renderer/src/main.tsx`, lines 1–36](../../apps/desktop/src/renderer/src/main.tsx#L1-L36)

```tsx
import { StrictMode, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import type { View } from '@shared/views'
import './styles.css'
import { BattleView } from './views/BattleView'
import { BubbleView } from './views/BubbleView'
import { ClonesView } from './views/ClonesView'
import { FamiliarView } from './views/FamiliarView'
import { PanelView } from './views/PanelView'
import { ScreenSaverView } from './views/ScreenSaverView'
import { SpellView } from './views/SpellView'
import { TrickView } from './views/TrickView'
import { VisionView } from './views/VisionView'

/** Each kind of window's page (shared/views.ts): every overlay window loads this page. */
const PAGES: Record<View, ComponentType> = {
  bubble: BubbleView,
  panel: PanelView,
  clones: ClonesView,
  vision: VisionView,
  spell: SpellView,
  screensaver: ScreenSaverView,
  familiar: FamiliarView,
  trick: TrickView,
  battle: BattleView,
}

// The query string says which window this is; the panel if it doesn't say (or says something else).
const view = new URLSearchParams(window.location.search).get('view')
const Page = (view && PAGES[view as View]) || PanelView

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Page />
  </StrictMode>,
)
```

<!-- /code -->

- `import './styles.css'`: importing a CSS file from code is a Vite feature; it adds the stylesheet
  (after Tailwind has processed it) to the page.
- `// Every overlay window loads this page`: as the comment says, the query string says which one
  this is.
- `PAGES`: as its comment says, each kind of window's page. `Record<View, ComponentType>` makes
  TypeScript insist on a page for every kind of window named in `src/shared/views.ts`, so a new kind
  can't be left without one. `ComponentType` is "any React component".
- `new URLSearchParams(window.location.search).get('view')`: reads the `view` that
  `createOverlayWindow` (src/main/bubble/windows.ts) adds to the query string when it loads the
  page. `Page` is that view's page, or the panel's if it says nothing or something unknown.
- `document.getElementById('root')!`: the `!` tells TypeScript "this is not null"; the div is in
  `index.html`.
- `createRoot(`: hands that div to React, which from now on owns everything inside it. `render`
  draws the first screen.
- `<StrictMode>`: a development-only checker. In `npm run dev` it calls each component twice and
  runs each effect, cleans it up, then runs it again, to expose code that doesn't clean up after
  itself. That's why every hook below has a careful cleanup. It does nothing in the installed app.
- `<Page />`: renders the chosen page. A variable holding a component can be used as a JSX tag
  like any component, as long as its name starts with a capital letter.

## `src/renderer/src/env.d.ts`: telling TypeScript about `window.assist`

The preload script puts an `assist` object on `window`, but TypeScript only knows the browser's
own `Window` type. This file adds the field, so `window.assist.getState()` and the rest are
type-checked in every renderer file. It contains types only and produces no JavaScript.

<!-- code: apps/desktop/src/renderer/src/env.d.ts -->

[`src/renderer/src/env.d.ts`, lines 1–10](../../apps/desktop/src/renderer/src/env.d.ts#L1-L10)

```ts
import type { AssistApi } from '@shared/ipc'

declare global {
  interface Window {
    /** Exposed by the preload script (src/preload/index.ts). */
    assist: AssistApi
  }
}

export {}
```

<!-- /code -->

- `declare global`: adds to the global types instead of declaring something new in this file.
  `interface Window` merges with the browser's own `Window` interface.
- `assist: AssistApi`: the type is defined in src/shared/ipc.ts. The object itself is created by
  src/preload/index.ts, which calls `contextBridge.exposeInMainWorld('assist', api)`.
- `export {}`: makes sure the file counts as a module, which `declare global` requires. The
  `import type` line already does that, so this is a safety net.

## `src/renderer/src/styles.css`: Tailwind setup and the few hand-written styles

**Tailwind in brief.** Tailwind CSS provides small, single-purpose class names: `flex`,
`rounded-full`, `px-3` (horizontal padding), `bg-white`, `text-xs`. Components style themselves by
listing these in `className` instead of writing a separate stylesheet. A prefix applies a class only
in some situation: `hover:` while the pointer is over it, `dark:` when the page is in dark mode
(Desktop Wizard's own setting, dark by default), `motion-reduce:` when Windows animations are turned
off, and `group-data-open:` when a parent marked `group` has a `data-open` attribute (used by the
panel). At build time Tailwind scans the source for the class names actually used and generates CSS
for just those. This file sets Tailwind up and holds the styles that classes can't express.

<!-- code: apps/desktop/src/renderer/src/styles.css -->

[`src/renderer/src/styles.css`, lines 1–53](../../apps/desktop/src/renderer/src/styles.css#L1-L53)

```css
@import 'tailwindcss';

@theme {
  /* Overridden at runtime with the tenant's colour (see useAccentColor). Every highlight uses it. */
  --color-accent: #9333ea;
  /* A lighter accent, for accent-coloured text on dark backgrounds. */
  --color-accent-soft: color-mix(in srgb, var(--color-accent) 60%, white);
  --font-sans: 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif;
}

@layer base {
  html,
  body,
  #root {
    width: 100%;
    height: 100%;
    margin: 0;
    overflow: hidden;
    background: transparent;
  }

  body {
    font-family: var(--font-sans);
    user-select: none;
    -webkit-font-smoothing: antialiased;
  }

  textarea {
    user-select: text;
  }

  /* Selected text uses the accent instead of the system blue. */
  ::selection {
    background-color: color-mix(in srgb, var(--color-accent) 25%, transparent);
  }

  /* Keyboard focus too; Chromium's default outline follows the Windows accent colour. */
  :focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: 2px;
  }

  /* Slim scrollbars suit the small panel. */
  * {
    scrollbar-width: thin;
    scrollbar-color: rgb(0 0 0 / 0.2) transparent;
  }
  @media (prefers-color-scheme: dark) {
    * {
      scrollbar-color: rgb(255 255 255 / 0.2) transparent;
    }
  }
}
```

<!-- /code -->

- `@import 'tailwindcss'`: brings in Tailwind: its reset of browser default styles ("Preflight",
  which among other things removes list bullets, margins and heading sizes), its default theme
  (colours such as `zinc`, spacing, fonts) and the generated utility classes.
- `@theme`: adds to Tailwind's theme. Each `--color-*` variable becomes a colour every utility can
  use, so `--color-accent` gives `bg-accent`, `text-accent`, `ring-accent` and so on. Those classes
  read the CSS variable when the page is drawn, not at build time.
- `--color-accent: #9333ea`: the default purple. `useAccentColor` (below) overwrites this variable
  with the tenant's colour once the app state arrives, which recolours every accent use at once.
- `--color-accent-soft: color-mix(in srgb, var(--color-accent) 60%, white)`: 60% accent mixed with
  white, for accent-coloured text on dark backgrounds (`dark:text-accent-soft`). Because it refers
  to `--color-accent`, it follows the tenant's colour too.
- `--font-sans`: the Windows 11 system font, falling back to older Segoe UI and then any system
  font.
- `@layer base`: page-wide defaults. Tailwind orders its CSS in layers (theme, base, components,
  utilities) and a later layer wins, so a utility class on an element always beats these rules.
- `background: transparent`: every overlay window is transparent (`transparent: true` in
  `createOverlayWindow`), so the page must not paint a background, or the see-through areas would
  be white. `overflow: hidden` stops the page itself ever showing scrollbars.
- `user-select: none`: the UI shouldn't highlight like a web page when you click or drag around.
  `textarea` turns selection back on, so the text box can still be selected and copied. The Mail
  page's email reader does the same with Tailwind's `select-text` class.
- `::selection`: selected text gets a 25% tint of the accent instead of the Windows blue.
- `:focus-visible`: the outline drawn around whatever has keyboard focus, in the accent colour.
  `:focus-visible` only matches focus that came from the keyboard, so mouse clicks don't draw it.
- `scrollbar-width: thin`: slim scrollbars (the Mail page's inbox and an open email scroll), with a
  lighter thumb in dark mode.
- `@media (prefers-color-scheme: dark)`: the dark-mode colours. This media query follows Desktop
  Wizard's own light/dark setting: the main process sets Electron's `nativeTheme.themeSource`,
  which decides what the pages see (see `SettingsService.setTheme()` in
  [Main process: startup, IPC and app plumbing](2-main-startup.md)).
- `@layer components`, and everything after it: left over. These styled Claude's replies when
  Desktop Wizard had a chat of its own: a `Markdown` component wrapped each reply in
  `<div className="markdown">`, and `rehype-highlight` wrapped each token of a code block in a
  `<span>` with a highlight.js class such as `hljs-keyword`. That component is gone (the comment
  above `.markdown` still names it), and nothing in the pages uses the `markdown` or `hljs-*`
  classes any more, so these rules match nothing. They could go, along with the `react-markdown`,
  `remark-gfm`, `rehype-highlight` and `highlight.js` packages still listed in `package.json`.

## `src/renderer/src/lib/cn.ts`: joining class names

### `cn`

<!-- code: apps/desktop/src/renderer/src/lib/cn.ts#cn -->

[`src/renderer/src/lib/cn.ts`, lines 1–4](../../apps/desktop/src/renderer/src/lib/cn.ts#L1-L4)

```ts
/** Joins class names, skipping falsy ones. */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ')
}
```

<!-- /code -->

Builds a `className` string from several pieces, some of them conditional:
`cn('rounded-full', open && 'ring-accent')` gives `'rounded-full ring-accent'` when `open` is true
and `'rounded-full'` otherwise. Many React projects use the `clsx` library for this; four lines do
the job here.

- `...classes: Array<string | false | null | undefined>`: a rest parameter collects any number of
  arguments into an array. `false` is allowed so that `condition && 'class'` can be passed
  directly.
- `classes.filter(Boolean)`: keeps only truthy values, dropping `false`, `null`, `undefined` and
  empty strings.

## `src/renderer/src/lib/anchor.ts`: positioning from the bubble's corner

The panel window is placed so that one of its corners sits on the bubble's corner of the screen
(`panelWindowBounds` in src/main/bubble/layout.ts), and everything inside it is positioned from that
corner. These helpers turn "this far from the bubble's corner" into CSS for whichever corner the
bubble is in. That's what makes the whole panel mirror itself when the bubble is dragged to another
corner.

### `anchored`

<!-- code: apps/desktop/src/renderer/src/lib/anchor.ts#anchored -->

[`src/renderer/src/lib/anchor.ts`, lines 4–14](../../apps/desktop/src/renderer/src/lib/anchor.ts#L4-L14)

```ts
/**
 * Positions an element inside the panel window measured from the bubble's corner: `x` across
 * and `y` away from the screen edge. In the bottom-right corner that's `right`/`bottom`; in the
 * top-left it's `left`/`top`, and so on, so the panel mirrors itself to open into the screen.
 */
export function anchored(corner: Corner, x: number, y: number): CSSProperties {
  return {
    [isLeftCorner(corner) ? 'left' : 'right']: x,
    [isTopCorner(corner) ? 'top' : 'bottom']: y,
  }
}
```

<!-- /code -->

Returns a `style` object that places an element `x` pixels across and `y` pixels away from the
screen edge, measured from the bubble's corner. `ChatBox`, `ActionStack`, `SettingsMenu` and
`SpellsMenu` call it with the offsets from `panelLayout()` (src/shared/geometry.ts) for her size,
the same numbers the main process uses to size the window.

- `CSSProperties`: React's type for the `style` prop. Plain numbers in it mean pixels.
- `[isLeftCorner(corner) ? 'left' : 'right']: x`: a computed property name, where the key is
  chosen at runtime. In a left corner the element is placed `x` pixels from the left edge,
  otherwise from the right.
- `[isTopCorner(corner) ? 'top' : 'bottom']: y`: the same, vertically. In a bottom corner, `y` is
  measured up from the bottom.

### `originClass`

<!-- code: apps/desktop/src/renderer/src/lib/anchor.ts#originClass -->

[`src/renderer/src/lib/anchor.ts`, lines 16–24](../../apps/desktop/src/renderer/src/lib/anchor.ts#L16-L24)

```ts
/** Tailwind transform-origin class for animations that should grow out of the bubble's corner. */
export function originClass(corner: Corner): string {
  return {
    'top-left': 'origin-top-left',
    'top-right': 'origin-top-right',
    'bottom-left': 'origin-bottom-left',
    'bottom-right': 'origin-bottom-right',
  }[corner]
}
```

<!-- /code -->

The Tailwind `origin-*` class that sets `transform-origin` to the bubble's corner. `ChatBox` opens
by scaling from 95% to 100% size; with the origin at the bubble's corner, it appears to grow out of
the bubble.

- `'top-left': 'origin-top-left'`: a lookup table instead of building the name as
  `'origin-' + corner`. Tailwind finds classes by scanning the source text, so every class name
  must appear in full somewhere or its CSS is never generated.
- `}[corner]`: picks the entry for this corner. TypeScript checks the table has all four corners.

## `src/renderer/src/lib/clones.ts`: how her clones wander

Her Clones spell fills a window along the taskbar with copies of her (see `ClonesView` below, and
`Clones` in [The bubble](4-bubble.md)). This file decides where each clone goes: plain functions
that take a clone and the time and return the clone a moment later, without touching the page.
Keeping them apart from the page means `tests/clones.test.ts` can walk a clone across the window
with made-up times and random numbers, in milliseconds. It's much like what `wander.ts` does for her
in the main process, but for ten of her at once, each on its own timetable, and without a corner to
stay near.

### `Clone`, `Room` and `CLONE_WALK`

<!-- code: apps/desktop/src/renderer/src/lib/clones.ts#Clone,Room,CLONE_WALK -->

[`src/renderer/src/lib/clones.ts`, lines 4–44](../../apps/desktop/src/renderer/src/lib/clones.ts#L4-L44)

```ts
// How her clones wander (see ClonesView): each stands a moment, walks somewhere else along the
// taskbar, stands again, and so on, every one on its own timetable. Positions are DIPs from the
// left edge of the clones' window to the left edge of a clone's box.

export interface Clone {
  x: number
  /** Where it's walking to (when `walking`). */
  target: number
  /** Its walking speed (DIP per second). */
  speed: number
  facing: Facing
  walking: boolean
  /** Waving (her wave habit) while it stands, for once. */
  waving: boolean
  /** When it sets off again (when standing): ms, on the same clock as `now` below. */
  waitUntil: number
}

/** The room they have: the window's width, a clone's box, and her size. */
export interface Room {
  width: number
  box: number
  scale: number
}

export const CLONE_WALK = {
  /** Walking speed at her usual size (DIP per second), varied a little for each clone... */
  speed: 80,
  /** ...by up to this much either way. */
  speedSpread: 0.25,
  /** A stop lasts this long (ms, from-to). */
  pause: [300, 2000],
  /** Shorter walks aren't worth it (DIP at her usual size). */
  minWalk: 60,
  /** How often a clone waves when it stops (instead of just standing), 0 to 1. */
  waveChance: 0.2,
  /** The first set off one after another, this far apart (ms)... */
  stagger: 120,
  /** ...each up to this much later still (ms), so they don't leave in a line. */
  scatter: 900,
} as const
```

<!-- /code -->

As the comment at the top says, each clone stands a moment, walks somewhere else along the
taskbar, stands again, and so on; now and then, when it stops, it waves, as she does. Positions are
DIPs from the left edge of the clones' window to the left edge of a clone's box.

- `Clone`: one clone. `x` is where it is now and `target` where it's walking to. `speed` is its own
  walking speed, in DIPs a second, so they don't all walk in step. `facing` (`'left'` or
  `'right'`, the `Facing` type from `character/sprite.ts`) is the way it walks, and the way it
  keeps facing when it stops. `walking` says whether it's on the move. `waving`, as its comment
  says, is whether it's waving (her `wave` habit) while it stands, for once. While it isn't walking,
  `waitUntil`
  is when it sets off again, in milliseconds on the same clock as the `now` passed to the functions
  below (`ClonesView` uses the page's `performance.now()`).
- `Room`: as its comment says, the room they have: the window's `width`, a clone's `box` (her
  window's width at her size, from `bubbleMetrics()` in `src/shared/geometry.ts`) and her size
  (`scale`, one of `CHARACTER_SIZES`). A clone's `x` can go from 0 to `width - box`, so it stays
  wholly in the window.
- `CLONE_WALK`: the numbers, as their comments say:
  - `speed: 80`: walking speed at her usual size, the same as her own (`WANDER.walkSpeed`). It's
    multiplied by `scale`, so bigger clones take longer strides, as she does.
  - `speedSpread: 0.25`: each walk's speed is varied by up to 25% either way.
  - `pause: [300, 2000]`: a stop lasts between 0.3 and 2 seconds.
  - `minWalk: 60`: shorter walks aren't worth it (DIPs at her usual size, also multiplied by
    `scale`).
  - `waveChance: 0.2`: as its comment says, how often a clone waves when it stops, instead of just
    standing: one stop in five.
  - `stagger: 120` and `scatter: 900`: the first walks start one after another, 120 ms apart, each
    up to 900 ms later still, so the clones don't all leave in a line.
- `as const`: keeps the numbers exact and read-only, and makes `pause` a pair of two numbers rather
  than any array.

### `spawnClones()`

<!-- code: apps/desktop/src/renderer/src/lib/clones.ts#spawnClones -->

[`src/renderer/src/lib/clones.ts`, lines 46–67](../../apps/desktop/src/renderer/src/lib/clones.ts#L46-L67)

```ts
/**
 * `count` clones, all standing where she stands (`from`), each about to set off a moment after
 * the last, facing either way.
 */
export function spawnClones(
  count: number,
  from: number,
  now: number,
  room: Room,
  random: () => number,
): Clone[] {
  const x = Math.min(Math.max(from, 0), Math.max(0, room.width - room.box))
  return Array.from({ length: count }, (_, i) => ({
    x,
    target: x,
    speed: CLONE_WALK.speed * room.scale,
    facing: random() < 0.5 ? 'left' : 'right',
    walking: false,
    waving: false,
    waitUntil: now + 150 + i * CLONE_WALK.stagger + random() * CLONE_WALK.scatter,
  }))
}
```

<!-- /code -->

As the comment says, `count` clones, all standing where she stands, each about to set off a moment
after the last, facing either way.

- `from`: where she stands, as an `x` in the window (the main process passes it in the page's query
  string). `Math.min(Math.max(from, 0), Math.max(0, room.width - room.box))` keeps it in the window,
  so a clone can't start half off it.
- `random: () => number`: a source of random numbers between 0 and 1. The page passes
  `Math.random`; the tests pass a fixed list, so what happens is the same every run.
- `Array.from({ length: count }, (_, i) => ...)`: makes a list of `count` clones; `i` is each one's
  place in the list, and `_` stands for the empty slot `Array.from` also passes.
- `speed: CLONE_WALK.speed * room.scale`: her own walking speed at her size, until each clone picks
  one of its own for its first walk.
- `facing: random() < 0.5 ? 'left' : 'right'`: half face one way, half the other (by chance).
- `waving: false`: none waves to begin with.
- `waitUntil: now + 150 + i * CLONE_WALK.stagger + random() * CLONE_WALK.scatter`: the first can
  set off 150 ms after they appear, and each one after that 120 ms later, plus a random wait of up
  to 900 ms.

### `stepClone()`

<!-- code: apps/desktop/src/renderer/src/lib/clones.ts#stepClone -->

[`src/renderer/src/lib/clones.ts`, lines 69–114](../../apps/desktop/src/renderer/src/lib/clones.ts#L69-L114)

```ts
/**
 * A clone a frame later (`dtMs` on, at `now`): walking on toward its target and stopping there
 * for a while (now and then waving, as she does), or, its stop over, setting off somewhere else at
 * a speed of its own.
 */
export function stepClone(
  clone: Clone,
  now: number,
  dtMs: number,
  room: Room,
  random: () => number,
): Clone {
  if (clone.walking) {
    const step = (clone.speed * Math.min(Math.max(dtMs, 0), 100)) / 1000
    const x =
      clone.target > clone.x
        ? Math.min(clone.target, clone.x + step)
        : Math.max(clone.target, clone.x - step)
    if (x !== clone.target) return { ...clone, x }
    // Arrived: now and then it waves (for as long as her wave takes), otherwise it just stands.
    const waving = random() < CLONE_WALK.waveChance
    const [shortest, longest] = CLONE_WALK.pause
    return {
      ...clone,
      x,
      walking: false,
      waving,
      waitUntil: now + (waving ? FIDGET_MS.wave : shortest + random() * (longest - shortest)),
    }
  }
  if (now < clone.waitUntil) return clone
  const target = walkTarget(clone.x, room, random())
  // Nowhere far enough to go: it stands a little longer (and stops waving, if it was).
  if (target === clone.x) {
    return { ...clone, waving: false, waitUntil: now + CLONE_WALK.pause[0] }
  }
  const spread = 1 + (random() * 2 - 1) * CLONE_WALK.speedSpread
  return {
    ...clone,
    target,
    walking: true,
    waving: false,
    facing: target > clone.x ? 'right' : 'left',
    speed: CLONE_WALK.speed * room.scale * spread,
  }
}
```

<!-- /code -->

As the comment says, a clone a frame later: `dtMs` milliseconds on, at the time `now`: walking on,
stopping (now and then waving, as she does), or setting off again. It never
changes the clone it's given; it returns a new one (or the same one, when nothing changed).

- `if (clone.walking) {`: a walking clone moves `step` DIPs toward its target. `dtMs` is kept
  between 0 and 100, so a long gap (the PC was asleep, say) moves it only as far as a tenth of a
  second would, rather than in one big jump. `Math.min(clone.target, ...)` and
  `Math.max(clone.target, ...)` stop it exactly at the target instead of walking past it.
- `if (x !== clone.target) return { ...clone, x }`: still on its way, so only `x` changes.
- Once there, it stops (`walking: false`). As the comment says, now and then it waves: a roll below
  `CLONE_WALK.waveChance` (one in five) sets `waving`, and then it stands for exactly as long as
  her wave takes (`FIDGET_MS.wave`, 2 seconds, from `src/shared/character.ts`), so the animation
  plays through once. Otherwise it just stands, for somewhere between 300 and 2000 ms
  (`shortest + random() * (longest - shortest)`; the line before takes `CLONE_WALK.pause` apart
  into `shortest` and `longest`).
- `if (now < clone.waitUntil) return clone`: standing, and its stop isn't over yet. Returning the
  very same object tells the page nothing changed.
- `walkTarget(clone.x, room, random())`: its stop over, it picks somewhere else to go (below). If
  there's nowhere far enough away (a window hardly wider than a clone), as the comment says, it
  stands another 300 ms and tries again, and stops waving if it was, so a clone that waved there
  doesn't stay frozen on the wave's last frame.
- `const spread = 1 + (random() * 2 - 1) * CLONE_WALK.speedSpread`: `random() * 2 - 1` is a number
  from -1 to 1, so `spread` is between 0.75 and 1.25: each walk is a little faster or slower than
  her usual pace.
- `waving: false`: setting off, it stops waving.
- `facing: target > clone.x ? 'right' : 'left'`: it turns to face the way it's going.

### `walkTarget()` and `clonePose()`

<!-- code: apps/desktop/src/renderer/src/lib/clones.ts#walkTarget,clonePose -->

[`src/renderer/src/lib/clones.ts`, lines 116–135](../../apps/desktop/src/renderer/src/lib/clones.ts#L116-L135)

```ts
/**
 * Somewhere else along the window to walk to, at least CLONE_WALK.minWalk away (at her size)
 * when there's room: `roll` (0–1) picks among the places far enough away, either side.
 */
export function walkTarget(x: number, room: Room, roll: number): number {
  const far = Math.max(0, room.width - room.box)
  const minWalk = Math.min(CLONE_WALK.minWalk * room.scale, far / 2)
  const before = Math.max(0, x - minWalk)
  const after = Math.max(0, far - (x + minWalk))
  if (before + after === 0) return x
  const along = roll * (before + after)
  return along < before ? along : x + minWalk + (along - before)
}

/** What a clone looks like doing what it's doing: walking its way, waving, or standing. */
export function clonePose(clone: Clone): Pose {
  if (clone.waving) return 'wave'
  if (!clone.walking) return 'idle'
  return clone.facing === 'right' ? 'walk-right' : 'walk-left'
}
```

<!-- /code -->

- `walkTarget(x, room, roll)`: as the comment says, somewhere else along the window to walk to, at
  least `CLONE_WALK.minWalk` away (at her size) when there's room. It's worked out the same way as
  `walkTarget()` in `wander.ts`:
  - `far`: the furthest `x` a clone can stand at, its right-hand edge on the window's.
  - `minWalk`: 60 DIPs times her size, but never more than half of `far`, so a narrow window still
    leaves somewhere to go.
  - `before` and `after`: the lengths of the two stretches far enough away: from the window's left
    edge up to `minWalk` short of the clone, and from `minWalk` past it to `far`. If both are 0
    there's nowhere to go, and it returns `x`.
  - `roll` (between 0 and 1) picks a point along the two stretches laid end to end: in the first,
    it's that place on the left; past it, the same distance into the second stretch, on the right.
    So every place far enough away, on either side, is as likely as any other.
- `clonePose(clone)`: as the comment says, what a clone looks like doing what it's doing: `wave`
  while it's waving, `idle` when it's otherwise standing, and `walk-right` or `walk-left` by the way
  it faces while it walks. These are the same
  poses the main process gives her (`Pose` in `src/shared/character.ts`), so `Character` draws the
  clones with the same frames.

## `src/renderer/src/hooks/useAssistState.ts`: the app state, kept live

**Hooks in brief.** Functions whose names start with `use` are _hooks_. A component calls them at
the top of its body, in the same order on every render.

- **State:** `useState(initial)` gives a value that survives between renders, and a setter.
  Calling the setter stores a new value and makes React render the component again.
- **Effects:** `useEffect(fn, deps)` runs `fn` after React has updated the page. It's the place for
  work outside React, such as subscribing to IPC events or adding a `window` listener. If `fn`
  returns a function, React calls it to clean up before running the effect again and when the
  component goes away. `deps` lists the values the effect uses: it re-runs when one of them
  changes, and `[]` means "only when the component first appears".
- **Custom hooks:** an ordinary function that calls other hooks, so several components can share
  the same stateful logic. Each component that calls it gets its own separate copy of the state.

This file's hooks are used by the views: `useAssistState` by the bubble and the panel;
`useAccentColor` by those two, the clones and the screen saver; and `useRobeColor` by the pages
that draw her (the bubble, the clones and the screen saver). The vision's and the spells' pages use
none of them. Each window is a separate page, so each keeps its own copy of the state.

### `useAssistState`

<!-- code: apps/desktop/src/renderer/src/hooks/useAssistState.ts#useAssistState -->

[`src/renderer/src/hooks/useAssistState.ts`, lines 4–41](../../apps/desktop/src/renderer/src/hooks/useAssistState.ts#L4-L41)

```ts
/**
 * The app state, kept live for the parts the main process changes on its own: the mode, and the
 * character's corner, pose, size, robe colour and hat. (Notes and the other settings only change
 * through this window's own requests, so the panel tracks their results itself.)
 *
 * Subscriptions start before the state is fetched. Events that arrive before the reply are
 * already reflected in it; events after it are applied on top.
 */
export function useAssistState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null)

  useEffect(() => {
    let alive = true
    const update = (change: (s: AppState) => AppState) =>
      setState((current) => (current ? change(current) : current))
    const unsubscribe = [
      window.assist.onModeChanged((mode) => update((s) => ({ ...s, mode }))),
      window.assist.onPoseChanged((pose) => update((s) => ({ ...s, pose }))),
      window.assist.onCornerChanged((corner) => update((s) => ({ ...s, corner }))),
      window.assist.onSizeChanged((size) => update((s) => ({ ...s, size }))),
      window.assist.onRobeColorChanged((robeColor) =>
        update((s) => ({ ...s, settings: { ...s.settings, robeColor } })),
      ),
      window.assist.onHatChanged((noHat) =>
        update((s) => ({ ...s, settings: { ...s.settings, noHat } })),
      ),
    ]
    void window.assist.getState().then((initial) => {
      if (alive) setState(initial)
    })
    return () => {
      alive = false
      for (const off of unsubscribe) off()
    }
  }, [])

  return state
}
```

<!-- /code -->

Fetches the whole app state (`AppState` in src/shared/types.ts: mode, corner, pose, her size, draft,
settings, branding and version) when the page loads, then applies the changes the main process
makes on its own and broadcasts. It returns `null` until the first reply arrives.

The order matters. The listeners are attached before `getState` is called, and the main process
builds the reply in one go. Messages from the main process reach a window in the order they were
sent, so a change broadcast before the reply was built is already included in the reply, and any
later one arrives after it. Nothing is missed and nothing is applied twice.

- `useState<AppState | null>(null)`: the `<AppState | null>` tells TypeScript what the state can
  hold.
- `let alive = true`: set to `false` by the cleanup, so a reply that arrives after the component
  has gone is ignored. (In development, `StrictMode` unmounts and remounts once, so this really
  happens.)
- `setState((current) => (current ? change(current) : current))`: passing a function to the setter
  means "compute the new state from the latest one". The effect runs only once, so the `state`
  variable it could see would be the `null` from the first render forever. A change that arrives
  before the first state is dropped (`current` is still `null`), which is safe for the reason
  above.
- `({ ...s, mode })`: a copy of the state with one field replaced. React notices a change by
  getting a new object, so state is always replaced, never edited in place.
- `window.assist.onModeChanged(`: each `on...` function listens for one main-process broadcast
  (sent to both windows by `broadcast` in src/main/index.ts) and returns a function that stops
  listening (`subscribe` in src/preload/index.ts).
- `window.assist.onPoseChanged((pose) => update((s) => ({ ...s, pose })))`: the character's pose,
  which changes often (every walk and fidget). Only the bubble's page uses it, to animate the
  character, but both windows get the broadcast and keep it, like everything else here.
- `window.assist.onSizeChanged((size) => update((s) => ({ ...s, size })))`: her size
  (`CharacterSize` in src/shared/geometry.ts: her `scale`, and `max`, the biggest she can be on her
  screen). As the main process's comment puts it, it's sent when her size changes, or the biggest
  she can be on her screen does: from Size in the settings menu, or when she's dropped on another
  display or the screen changes, and she has to be smaller there or has room to be bigger again.
  The bubble's page sizes her by it, and the panel lays itself out round her by it and shows it
  under Size in the settings menu.
- `window.assist.onRobeColorChanged(`: her robe's colour, picked under Robe colour in the settings
  menu (`#rrggbb`, or `null` for her usual colour). It goes into `settings`
  (`{ ...s.settings, robeColor }`), so the bubble's page can recolour her the moment it's picked.
- `window.assist.onHatChanged(`: No hat in the settings menu, kept the same way (`noHat`).
- `void window.assist.getState().then(`: asks for the full state, which `getState` in
  src/main/index.ts assembles. `void` marks a promise the code deliberately doesn't wait for.
- `return () => {`: the cleanup: ignore a late reply and unsubscribe everything.

The draft (`notes`) and the other settings aren't kept live here: only this window's own requests
change them, so `Panel` tracks their results itself. The robe colour and the hat are the
exceptions: they're changed in the panel's settings menu, but it's the bubble's page that draws
her, so the main process sends them to both windows (`ctx.windows` in src/main/ipc.ts).

### `useRobeColor`

<!-- code: apps/desktop/src/renderer/src/hooks/useAssistState.ts#useRobeColor -->

[`src/renderer/src/hooks/useAssistState.ts`, lines 43–53](../../apps/desktop/src/renderer/src/hooks/useAssistState.ts#L43-L53)

```ts
/**
 * Colours her robe and hat (character.css) with `color`, or, without one, the accent colour. Only
 * her: the panel keeps the accent colour.
 */
export function useRobeColor(color: string | null | undefined): void {
  useEffect(() => {
    const root = document.documentElement.style
    if (color && /^#[0-9a-f]{6}$/i.test(color)) root.setProperty('--color-robe', color)
    else root.removeProperty('--color-robe')
  }, [color])
}
```

<!-- /code -->

Colours her robe and hat. `character.css` (see [the components part](7-renderer-components.md))
mixes their shades from `--color-robe`, or from `--color-accent` when that isn't set, so without a
colour of her own she's dressed in the tenant's accent colour.

- `/^#[0-9a-f]{6}$/i.test(color)`: only a `#rrggbb` colour is used. The main process checks the
  same when one is picked, but the clones' and the screen saver's pages read it from their query
  string, so it's checked again before it goes into a CSS variable.
- `root.removeProperty('--color-robe')`: no colour (`null`, her usual one): the variable goes and
  the accent colour takes over again.
- As the comment says, only her: the panel doesn't call this, so its highlights stay in the accent
  colour whatever she's wearing.

### `useAccentColor`

<!-- code: apps/desktop/src/renderer/src/hooks/useAssistState.ts#useAccentColor -->

[`src/renderer/src/hooks/useAssistState.ts`, lines 55–60](../../apps/desktop/src/renderer/src/hooks/useAssistState.ts#L55-L60)

```ts
/** Applies the tenant's accent colour to the `accent` Tailwind colour. */
export function useAccentColor(color: string | undefined): void {
  useEffect(() => {
    if (color) document.documentElement.style.setProperty('--color-accent', color)
  }, [color])
}
```

<!-- /code -->

Applies the tenant's accent colour (`accentColor` in tenant.json) to the page by overwriting the
`--color-accent` variable from `styles.css`.

- `document.documentElement.style.setProperty('--color-accent', color)`: sets the variable as an
  inline style on `<html>`, the element Tailwind declares its theme variables on, and an inline
  style beats the stylesheet. `--color-accent-soft` is declared on the same element and recomputes
  from the new value.
- `if (color)`: while the state is loading, `color` is `undefined` and the default purple stays.
- `[color]`: the effect re-runs only if the colour changes.

## `src/renderer/src/hooks/useClickThrough.ts`: the panel's half of click-through

The panel window is a large rectangle that's mostly transparent. So that clicks on its empty areas
reach whatever is underneath, the main process makes the window ignore the mouse, while still
passing pointer movements to the page. This hook watches those movements and asks the main process
to switch mouse input on only while the pointer is over real UI, which is any element marked
`data-hit` (the card, each action icon, the settings menu and the spells menu). See
[Code Guide section 1](CODE_GUIDE.md#1-background-how-an-electron-app-is-put-together) for the
background. Only `PanelView` uses it; the bubble window and the screen saver's always take the
mouse, and the clones', the vision's and the spells' windows never do.

### `useClickThrough`

<!-- code: apps/desktop/src/renderer/src/hooks/useClickThrough.ts#useClickThrough -->

[`src/renderer/src/hooks/useClickThrough.ts`, lines 3–61](../../apps/desktop/src/renderer/src/hooks/useClickThrough.ts#L3-L61)

```ts
/**
 * Makes the panel window's see-through areas pass clicks to whatever is underneath. The main
 * process keeps the window ignoring the mouse (while still forwarding pointer moves to it), and
 * this hook switches mouse input on only while the pointer is over an element marked `data-hit`.
 *
 * There's deliberately no "pointer left the window" handling: switching mouse input on makes
 * Windows send a stale leave message, and reacting to it left the window click-through while the
 * pointer sat on real UI. A window with input on gets a real move as soon as the pointer is over
 * an empty area again, which switches it back off.
 */
export function useClickThrough(): void {
  useEffect(() => {
    // null = unknown (after a reset): the next decision is always sent.
    let interactive: boolean | null = false
    let pointer: { x: number; y: number } | null = null

    const set = (next: boolean) => {
      if (next === interactive) return
      interactive = next
      window.assist.setInteractive(next)
    }
    const hitAt = (x: number, y: number) =>
      document.elementFromPoint(x, y)?.closest('[data-hit]') != null

    const onMove = (event: MouseEvent) => {
      pointer = { x: event.clientX, y: event.clientY }
      // While a button is held (selecting text, say) keep mouse input on, so the window doesn't
      // lose the release when the pointer briefly runs outside it.
      if (event.buttons !== 0) return
      set(hitAt(pointer.x, pointer.y))
    }
    // Content can change under a still pointer (a menu closes, a page grows).
    const recheck = () =>
      requestAnimationFrame(() => {
        if (pointer) set(hitAt(pointer.x, pointer.y))
      })

    // The panel was just shown: the main process has made it click-through and says where the
    // pointer is. Decide once the page has rendered its open state.
    const offReset = window.assist.onClickThroughReset((point) => {
      interactive = null
      pointer = point
      requestAnimationFrame(() => {
        if (pointer) set(hitAt(pointer.x, pointer.y))
      })
    })

    // After a reload the main process may still have input switched on; resync.
    window.assist.setInteractive(false)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', recheck)
    return () => {
      offReset()
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', recheck)
      set(false)
    }
  }, [])
}
```

<!-- /code -->

- `let interactive: boolean | null = false`: what the page last told the main process. This and
  `pointer` are plain variables inside the effect, not React state: they change on every mouse
  move and must not cause re-renders. They live as long as the effect does.
- `if (next === interactive) return`: sends a message only when the answer changes, not on every
  mouse move.
- `window.assist.setInteractive(next)`: the main process's handler (src/main/ipc.ts) calls
  `setIgnoreMouseEvents(!interactive, { forward: true })` on this window. `forward: true` keeps
  mouse moves coming to the page even while clicks pass through, which is what lets this hook keep
  watching.
- `document.elementFromPoint(x, y)?.closest('[data-hit]') != null`: finds the topmost element
  under the pointer, then checks it and its ancestors for `data-hit`. `elementFromPoint` skips
  elements with `pointer-events: none`, so while the panel is closed (`Panel` adds
  `pointer-events-none`) nothing counts as a hit.
- `if (event.buttons !== 0) return`: while a mouse button is held (selecting text, say), input
  stays on, so the release isn't lost if the pointer briefly runs outside the UI.
- `const recheck = () =>`: runs after each mouse button release. The click may have changed what's
  under a pointer that hasn't moved (a menu closed, the card swapped to another page), so the
  answer is worked out again.
- `requestAnimationFrame(`: runs the callback just before the browser draws the next frame, by
  which time React has applied the change the click caused.
- `window.assist.onClickThroughReset((point) => {`: each time the panel is shown,
  `resetClickThrough` (src/main/bubble/windows.ts) makes the window ignore the mouse again and
  sends where the pointer is inside the window. The new mode is broadcast just before the window is
  shown (`BubbleController.expand`), so waiting a frame lets the page draw its open state first.
- `interactive = null`: the main process has just switched input off, so what the page last sent
  may no longer be true. `null` equals neither `true` nor `false`, so the next `set` always sends.
- `window.assist.setInteractive(false)`: after a reload (the page crashed and `lockDown` in
  src/main/bubble/windows.ts reloaded it, or a development reload) the main process may still have
  input switched on for the old page.
- `set(false)`: in the cleanup, leaves the window click-through when the hook goes away.

The doc comment explains the one thing deliberately missing: a "pointer left the window" handler.

## `src/renderer/src/hooks/useToast.ts`: short messages

A toast is a small message that appears briefly and goes away by itself, such as "Screenshot
saved" or "Signed out of Google". `Panel` owns the toast; `ChatBox` draws it just outside the card.

### `ToastMessage`, `TOAST_MS`

<!-- code: apps/desktop/src/renderer/src/hooks/useToast.ts#ToastMessage,TOAST_MS -->

[`src/renderer/src/hooks/useToast.ts`, lines 3–9](../../apps/desktop/src/renderer/src/hooks/useToast.ts#L3-L9)

```ts
export interface ToastMessage {
  id: number
  text: string
  tone: 'info' | 'error'
}

const TOAST_MS = 2600
```

<!-- /code -->

One toast, and how long it stays (2.6 seconds). `tone` picks its colours in `ChatBox`: a dark pill
for `info`, red for `error`.

### `useToast`

<!-- code: apps/desktop/src/renderer/src/hooks/useToast.ts#useToast -->

[`src/renderer/src/hooks/useToast.ts`, lines 11–29](../../apps/desktop/src/renderer/src/hooks/useToast.ts#L11-L29)

```ts
/** One short-lived message at a time; a new one replaces the old. */
export function useToast(): [
  ToastMessage | null,
  (text: string, tone?: ToastMessage['tone']) => void,
] {
  const [toast, setToast] = useState<ToastMessage | null>(null)

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(timer)
  }, [toast])

  const show = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    setToast({ id: Date.now(), text, tone })
  }, [])

  return [toast, show]
}
```

<!-- /code -->

Returns the current toast (or `null`) and a function to show a new one, as a pair, the same shape
`useState` returns. A new toast replaces the old one.

- `ToastMessage['tone']`: "the type of `ToastMessage`'s `tone` field", so `'info' | 'error'`.
- `if (!toast) return`: nothing to time when no toast is showing.
- `return () => clearTimeout(timer)`: when a new toast replaces the old one, React runs this
  cleanup before starting the new timer. The old timer can't clear the new toast early, and the new
  one gets its full 2.6 seconds.
- `useCallback(`: returns the same function on every render, since its dependency list `[]` never
  changes. Without it, `show` would be a new function each time, which matters when it's passed to
  other components or listed in an effect's dependencies.
- `id: Date.now()`: every call creates a new object, even for the same text, so the effect restarts
  the timer. `ChatBox` uses the `id` as the toast's React `key`, so a repeated message is drawn as a
  fresh element.

## `src/renderer/src/hooks/useThumbnail.ts`: loading a screenshot preview

### `useThumbnail`

<!-- code: apps/desktop/src/renderer/src/hooks/useThumbnail.ts#useThumbnail -->

[`src/renderer/src/hooks/useThumbnail.ts`, lines 3–18](../../apps/desktop/src/renderer/src/hooks/useThumbnail.ts#L3-L18)

```ts
/** A screenshot preview: undefined while loading, null if the file is missing. */
export function useThumbnail(path: string): string | null | undefined {
  const [result, setResult] = useState<{ path: string; url: string | null } | null>(null)

  useEffect(() => {
    let alive = true
    void window.assist.screenshots.thumbnail(path).then((url) => {
      if (alive) setResult({ path, url })
    })
    return () => {
      alive = false
    }
  }, [path])

  return result?.path === path ? result.url : undefined
}
```

<!-- /code -->

Asks the main process for a small preview of a screenshot. It returns three kinds of value:
`undefined` while loading, `null` if the file is missing, or the image as a `data:` URL.
`AttachmentChip` uses the difference to show "File missing" only when the file really is gone (see
[the components part](7-renderer-components.md)).

- `window.assist.screenshots.thumbnail(path)`: `ScreenshotService.thumbnail` in the main process
  returns a cached, shrunken copy of the image, or `null` if the file is gone or isn't inside the
  screenshots folder. `data:` images are allowed by the `img-src` rule in `index.html`.
- `useState<{ path: string; url: string | null } | null>(null)`: the result remembers which path it
  belongs to.
- `[path]`: fetch again whenever the path changes.
- `if (alive) setResult({ path, url })`: ignore a reply for a path that's no longer wanted (the
  component moved on to another screenshot, or went away).
- `return result?.path === path ? result.url : undefined`: while a new path loads, the previous
  picture isn't shown for it. Comparing paths here means the effect doesn't have to clear the old
  result itself.

## `src/renderer/src/hooks/useFitInWindow.ts`: keeping a side menu in the window

### `useFitInWindow`

<!-- code: apps/desktop/src/renderer/src/hooks/useFitInWindow.ts#useFitInWindow -->

[`src/renderer/src/hooks/useFitInWindow.ts`, lines 4–26](../../apps/desktop/src/renderer/src/hooks/useFitInWindow.ts#L4-L26)

```ts
/**
 * Keeps a menu that opens beside the action stack (Settings, Size) inside the panel window. It
 * lines up with its icon, `offset` from the bubble's edge of the window, unless that would push its
 * far edge out of the window (a long menu by an icon high up the stack), when it moves back toward
 * the bubble just enough to fit. One taller than the whole window scrolls (`maxHeight`). `menu` is
 * the menu's element, whose height is measured as it renders and changes (an item appearing, say).
 */
export function useFitInWindow(
  menu: RefObject<HTMLElement | null>,
  offset: number,
): { offset: number; maxHeight: number } {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    const element = menu.current
    if (!element) return
    const observer = new ResizeObserver(() => setHeight(element.offsetHeight))
    observer.observe(element)
    return () => observer.disconnect()
  }, [menu])
  // The window's height, less the room kept along its far edge for drop shadows.
  const room = window.innerHeight - UI.shadowPad
  return { offset: Math.max(0, Math.min(offset, room - height)), maxHeight: room }
}
```

<!-- /code -->

As the comment says, keeps a menu that opens beside the action stack (the settings menu and the
spells menu) inside the panel window. Each menu lines up with its icon: its near edge is `offset`
from the bubble's edge of the window (the window's bottom, in a bottom corner), where the icon is.
But the icons stack away from the bubble, and a long menu beside an icon high up the stack (the
settings menu, beside the gear) could run past the top of the window and be cut off. This hook
moves a menu back toward the bubble just far enough to fit, and lets one taller than the whole
window scroll. `SettingsMenu` and `SpellsMenu` use it (see
[the components part](7-renderer-components.md)).

- `menu: RefObject<HTMLElement | null>`: as the comment says, the menu's element, from a `useRef`
  in the menu, whose height is measured as it renders and whenever it changes (an item appearing,
  say).
- `offset: number`: where the menu would like to be: level with its icon (`actionOffset()` in
  `src/shared/geometry.ts`).
- `new ResizeObserver(() => setHeight(element.offsetHeight))`: the browser calls this when the
  menu's size changes (and once when it starts watching), and keeping its height in state draws
  the menu again in its new place. The cleanup stops watching. `[menu]`: the ref object never
  changes, so this runs once.
- `const room = window.innerHeight - UI.shadowPad`: as the comment says, the window's height, less
  the room kept along its far edge for drop shadows (`UI.shadowPad`, the same margin the panel
  window is sized with).
- `Math.max(0, Math.min(offset, room - height))`: the offset the menu gets: where it would like to
  be, unless its far edge (`offset + height`) would pass `room`, in which case just low enough to
  fit, but never past the bubble's edge of the window (0).
- `maxHeight: room`: a menu taller than the whole window is held to that height, and scrolls (the
  menus also set `overflowY: 'auto'`).

## `src/renderer/src/views/BubbleView.tsx`: the character's page

The page shown in the small bubble window: one button filling the window, with the character
drawn inside it (`Character`, see [The UI components](7-renderer-components.md)). A click asks the
main process what to do; pressing and moving drags the character. What the character is doing
(its pose) comes from the main process too, but for her first moment: as the app starts, the page
shows her forming out of white motes.

### `ACTION_LABEL`, `DRAG_THRESHOLD`

<!-- code: apps/desktop/src/renderer/src/views/BubbleView.tsx#ACTION_LABEL,DRAG_THRESHOLD -->

[`src/renderer/src/views/BubbleView.tsx`, lines 8–17](../../apps/desktop/src/renderer/src/views/BubbleView.tsx#L8-L17)

```tsx
const ACTION_LABEL: Record<Mode, string> = {
  collapsed: 'Open',
  expanded: 'Close',
  dragging: 'Moving',
  returning: 'Returning',
  capturing: 'Taking screenshot',
}

/** Moving the pointer further than this while pressed turns a click into a drag. */
const DRAG_THRESHOLD = 5
```

<!-- /code -->

- `Record<Mode, string>`: a label for every `Mode` (src/shared/types.ts). TypeScript reports an
  error if a mode is ever added without one. The label becomes the button's accessible name for
  screen readers, such as "Open Desktop Wizard".
- `DRAG_THRESHOLD = 5`: a press that moves no more than 5 pixels is still a click, so a slightly
  shaky click doesn't start a drag.
- `ARRIVAL_WAIT_MS = 4000`: as its comment says, how long she waits for word that her window is
  showing before she's just there (see `arrival`, below).

### `<BubbleView>`

<!-- code: apps/desktop/src/renderer/src/views/BubbleView.tsx#BubbleView -->

[`src/renderer/src/views/BubbleView.tsx`, lines 24–216](../../apps/desktop/src/renderer/src/views/BubbleView.tsx#L24-L216)

```tsx
/**
 * The always-on-top character (the "bubble"), filling its small window. A click goes to the main
 * process, which decides what it means. Press and move to drag it: the main process makes it
 * follow the mouse, and on release it falls onto the taskbar. What it's doing (its pose) comes
 * from the main process too; Character animates it.
 */
export function BubbleView() {
  // No useClickThrough here: the bubble window always takes the mouse (see bubble/windows.ts).
  const state = useAssistState()
  useAccentColor(state?.branding.accentColor)
  useRobeColor(state?.settings.robeColor)
  const mode = state?.mode ?? 'collapsed'
  const appName = state?.branding.appName ?? 'Desktop Wizard'
  // Her window, as big as she is (with room above her hat); she faces the middle of the screen,
  // away from her corner.
  const { box, headroom } = bubbleMetrics(state?.size.scale ?? DEFAULT_SIZE)
  const corner = state?.corner ?? 'bottom-right'

  // As the app starts, she forms out of white motes (her `appear` pose) before doing as she's told.
  // Her window is shown a little after this page is ready (once the panel's is too), so she waits
  // for word that it's showing, and until then isn't drawn at all, so she never flashes up whole
  // first. Without the word (the page reloaded, say), she's just there after a few seconds.
  const [arrival, setArrival] = useState<'waiting' | 'arriving' | 'here'>('waiting')
  useEffect(() => {
    let timer = setTimeout(() => setArrival('here'), ARRIVAL_WAIT_MS)
    const stop = window.assist.onArrive(() => {
      clearTimeout(timer)
      setArrival('arriving')
      timer = setTimeout(() => setArrival('here'), SPELL_POSE_MS.appear)
    })
    return () => {
      stop()
      clearTimeout(timer)
    }
  }, [])

  // Whether the main mouse button is down, as the latest pointer event anywhere in the window
  // says. While she's carried, a button found up means the release went missing (a busy PC can
  // lose it): she's let go at once. And every so often the main process is told it's still down;
  // without that word it lets her go itself (DRAG_CHECK), so she never stays stuck to the pointer.
  const held = useRef(false)
  const carried = useRef(false)
  useEffect(() => {
    carried.current = mode === 'dragging'
    if (!carried.current) return
    const timer = setInterval(() => {
      if (held.current) window.assist.bubbleDragHold()
      else window.assist.bubbleDragEnd()
    }, DRAG_CHECK.everyMs)
    return () => clearInterval(timer)
  }, [mode])
  useEffect(() => {
    const track = (event: globalThis.PointerEvent) => {
      held.current = event.type !== 'pointercancel' && (event.buttons & 1) === 1
      if (!held.current && carried.current) window.assist.bubbleDragEnd()
    }
    const kinds = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const
    for (const kind of kinds) window.addEventListener(kind, track, true)
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, track, true)
    }
  }, [])

  // Behind a window (peeking round it): the part of her it covers is hidden, kept up to date
  // every frame as her window moves.
  const button = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let frame = 0
    let occluder: { x: number; y: number; width: number; height: number } | null = null
    const clip = () => {
      const element = button.current
      if (!element) return
      if (!occluder) {
        element.style.clipPath = ''
        return
      }
      const { width, height } = element.getBoundingClientRect()
      const x = occluder.x - window.screenX
      const y = occluder.y - window.screenY
      const hole = `M${x} ${y} H${x + occluder.width} V${y + occluder.height} H${x} Z`
      element.style.clipPath = `path(evenodd, "M0 0 H${width} V${height} H0 Z ${hole}")`
      frame = requestAnimationFrame(clip)
    }
    const stop = window.assist.onOcclude((rect) => {
      occluder = rect
      cancelAnimationFrame(frame)
      clip()
    })
    return () => {
      stop()
      cancelAnimationFrame(frame)
    }
  }, [])

  // The glow round her while the pointer's over her. Not CSS's :hover: the page is only told about
  // the pointer when it moves over her window, so when her window moves out from under a still
  // pointer (she walks off, falls after a drag, hides for the screen saver), :hover stayed on. So
  // the page keeps it itself, and while it's on, checks with the main process, which knows where
  // the pointer really is, every HOVER_CHECK_MS.
  const [hovered, setHovered] = useState(false)
  useEffect(() => {
    if (!hovered) return
    let alive = true
    const timer = setInterval(() => {
      void window.assist.bubblePointerInside().then((inside) => {
        if (alive && !inside) setHovered(false)
      })
    }, HOVER_CHECK_MS)
    return () => {
      alive = false
      clearInterval(timer)
    }
  }, [hovered])

  // Which way she looks while she watches the pointer (the main process says, as it moves).
  const [gaze, setGaze] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => window.assist.onGaze(setGaze), [])

  const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null)
  // When the button last went down: the main process uses it to tell whether this press is what
  // closed the panel (see BubbleController.clickBubble).
  const pressedAt = useRef<number | undefined>(undefined)
  // A drag ends with a click event on the bubble; this stops it counting as a click.
  const swallowClick = useRef(false)

  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return
    swallowClick.current = false
    pressedAt.current = Date.now()
    event.currentTarget.setPointerCapture(event.pointerId)
    press.current = { x: event.screenX, y: event.screenY, dragging: false }
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    setHovered(true)
    const current = press.current
    if (!current || current.dragging) return
    // Screen coordinates, because the window itself moves once the drag starts.
    if (Math.hypot(event.screenX - current.x, event.screenY - current.y) > DRAG_THRESHOLD) {
      current.dragging = true
      window.assist.bubbleDragStart()
    }
  }

  function endPress() {
    const current = press.current
    press.current = null
    if (current?.dragging) {
      swallowClick.current = true
      window.assist.bubbleDragEnd()
    }
  }

  return (
    <button
      ref={button}
      data-hit
      type="button"
      aria-label={`${ACTION_LABEL[mode]} ${appName}`}
      onPointerDown={onPointerDown}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onPointerMove={onPointerMove}
      onPointerUp={endPress}
      onLostPointerCapture={endPress}
      onClick={(event) => {
        if (swallowClick.current) swallowClick.current = false
        // The second click of a double-click pets her, and only that: the first one opened or
        // closed the panel.
        else if (event.detail >= 2) window.assist.bubblePet()
        // A click from the keyboard has no press: it's "now".
        else window.assist.bubbleClick(pressedAt.current ?? Date.now())
        pressedAt.current = undefined
      }}
      data-hovered={hovered || undefined}
      style={{ width: box, height: box + headroom }}
      // No focus outline: clicking her focuses the button, and Chromium can count that as
      // keyboard focus and draw the accent-coloured ring round her window.
      className="block cursor-grab outline-none focus-visible:outline-none active:cursor-grabbing"
    >
      {arrival !== 'waiting' && (
        <Character
          pose={arrival === 'arriving' ? 'appear' : (state?.pose ?? 'idle')}
          facing={isLeftCorner(corner) ? 'right' : 'left'}
          box={box}
          expanded={mode === 'expanded'}
          gaze={gaze}
          hat={!state?.settings.noHat}
        />
      )}
    </button>
  )
}
```

<!-- /code -->

The bubble itself. It decides nothing on its own: clicks and drags are sent to `BubbleController`
in the main process, which owns the character's mode, pose and position. In JSX, attributes are
_props_, the inputs a component receives. On built-in elements like `<button>` they become HTML
attributes and event handlers (`onClick`, `onPointerDown`); on our own components they arrive as
the function's argument (see `Panel` below).

- `const state = useAssistState()`: the bubble needs only the mode (for its label and the
  character's shadow), the pose, the corner (which way the character faces), her size, her robe
  colour and hat from the settings, and the branding. Until the state arrives, it falls back to
  `'collapsed'`, `'idle'`, `'bottom-right'`, her usual size and `'Desktop Wizard'`.
- `useAccentColor(state?.branding.accentColor)`: `?.` because `state` is `null` at first.
- `useRobeColor(state?.settings.robeColor)`: her robe's colour, if one's picked in the settings
  menu (see `useRobeColor`, above). `useAssistState` keeps it live, so she changes as it's picked.
- `const { box, headroom } = bubbleMetrics(state?.size.scale ?? DEFAULT_SIZE)`: as the comment
  says, her window, as big as she is, with room above her hat. `bubbleMetrics()`
  (src/shared/geometry.ts) gives the bubble's measurements at a size; `box` is its window's width,
  96 DIPs at her usual size (`DEFAULT_SIZE`, 1), twice that at size 2, and so on, and `headroom`
  the room above for her hat when she rises off the taskbar (8 DIPs at her usual size), so the
  window is `box + headroom` tall. The main process sizes the window with the same function, so
  the page and the window agree.
- `const corner = state?.corner ?? 'bottom-right'`: the bottom corner she lives near, used below to
  face her away from it.
- `const [arrival, setArrival] = useState<'waiting' | 'arriving' | 'here'>('waiting')`: as the
  comment says, as the app starts she forms out of white motes (her `appear` pose) before doing as
  she's told. Her window is only shown once both pages are ready (`await windowsReady` in
  `src/main/index.ts`), a little after this one is, so timing her arrival from when this page
  loads would lose some of it. So she's `waiting` (not drawn at all, so she never flashes up whole
  first), then `arriving` for `SPELL_POSE_MS.appear` (0.9 seconds) once the main process says her
  window is showing, then `here`.
- `useEffect(() => { ... }, [])`: an effect with an empty list of dependencies runs once, after
  the first render.
  - `let timer = setTimeout(() => setArrival('here'), ARRIVAL_WAIT_MS)`: in case the word never
    comes (the page reloaded after a crash, with her window already showing), she's simply there
    after four seconds.
  - `window.assist.onArrive(...)`: the word, sent once, just after the main process shows her
    window (`IPC.bubbleArrive`). It cancels that timer, starts her arrival, and sets a timer to
    end it when her `appear` pose is done.
  - The cleanup stops listening and clears whichever timer is set, if the page goes first (and in
    `npm run dev`, where `StrictMode` runs the effect twice).
- `const press = useRef<{ x: number; y: number; dragging: boolean } | null>(null)`: `useRef` gives
  a box (`.current`) that keeps its contents between renders, but unlike state, changing it doesn't
  re-render. It suits values that only event handlers need: here, where the press started and
  whether it has become a drag.
- `const pressedAt = useRef<number | undefined>(undefined)`: when the mouse button last went down
  on the bubble. As the comment says, the main process uses it to tell whether this press is what
  closed the panel (see `BubbleController.clickBubble` in [The bubble](4-bubble.md)).
- `const swallowClick = useRef(false)`: releasing after a drag still fires a `click` on the
  button. This flag makes that one click be ignored.
- `if (event.button !== 0) return`: only the main (left) mouse button.
- `pressedAt.current = Date.now()`: the press time, on the wall clock the main process uses too.
- `event.currentTarget.setPointerCapture(event.pointerId)`: sends all further events from this
  pointer to the button, even when the pointer is outside it, until it's released. The window is
  small (96 by 104 DIPs at her usual size) and gets moved during a drag, so without this the
  release could be lost.
- `if (!current || current.dragging) return`: only needed until the drag starts. From then on the
  main process moves the window with the mouse itself (`BubbleController.startDrag`), so the page
  just waits for the release.
- `Math.hypot(event.screenX - current.x, event.screenY - current.y) > DRAG_THRESHOLD`: the distance
  moved since the press, in screen coordinates, because the window itself moves once the drag
  starts.
- `window.assist.bubbleDragStart()`: tells the main process to start following the mouse.
- `function endPress() {`: runs on release. If the press had become a drag, it arms
  `swallowClick` and calls `bubbleDragEnd()`, and `BubbleController.endDrag` drops the character
  onto the taskbar. If it was a plain click, it does nothing and the `click` event that follows
  handles it.
- `onLostPointerCapture={endPress}`: capture can also end without a release (the system can take
  it away), so this ends the press too. After a normal release both events fire; the second call
  finds `press.current` already `null` and does nothing.
- `onClick={() => {`: a real click calls `bubbleClick()`, and `BubbleController.clickBubble`
  decides what it means: open or close the panel, or nothing while she's falling or a screenshot
  is being taken.
- `window.assist.bubbleClick(pressedAt.current ?? Date.now())`: the click goes with its press
  time. As the comment says, a click from the keyboard (Enter or Space on the focused button) has
  no press, so it's "now". `pressedAt.current = undefined` then forgets it, so it can't be
  reused by a later keyboard click.
- There's no `title`, so nothing pops up when the pointer rests on the bubble. The `aria-label`
  still names it for screen readers.
- `data-hit`: the marker `useClickThrough` looks for. The bubble window doesn't use click-through,
  so here it has no effect.
- `ACTION_LABEL[mode]`: the `aria-label` reads, for example, "Close Desktop Wizard" while the panel
  is open.
- `style={{ width: box, height: box + headroom }}`: the whole window, `box` wide and
  `box + headroom` tall (see above). The character is drawn across the whole window, headroom and
  all, so the button covers all of it and a press anywhere on the window reaches it.
- `block`: lays the button out as a box of its own rather than inline like a word of text, so
  nothing adds space around it in the small window.
- `cursor-grab`, `active:cursor-grabbing`: an open hand over the character, and a closed one while
  the button is held, a hint that it can be picked up.
- `outline-none focus-visible:outline-none`: no focus outline round her. As the comment above
  the class says, clicking her focuses the button, and Chromium can count that as keyboard focus
  (`:focus-visible`), so the accent-coloured outline `styles.css` gives keyboard focus appeared
  round her window every time she was clicked. `focus-visible:outline-none` is a utility, in
  Tailwind's `utilities` layer, so it wins over that rule, which is in the `base` layer. The
  bubble is a single control in a window of its own, so it needs no ring to show where focus is.
- `arrival !== 'waiting' && (<Character ... />)`: no figure at all while she's waiting for her
  window to show.
- `<Character`: the figure, in the `pose` the main process chose (standing until the state
  arrives). `arrival === 'arriving' ? 'appear' : ...` puts that off for her first 0.9 seconds,
  while she appears.
  - `facing={isLeftCorner(corner) ? 'right' : 'left'}`: as the comment above says, she faces the
    middle of the screen, away from her corner: right from the bottom-left corner, left from the
    bottom-right one (until the state arrives, left, from the default corner). Walking, she faces
    the way she walks instead (`framesOf()` in `character/sprite.ts` sees to that).
  - `box={box}`: how big to draw her: the window's width. `Character` works out her height from
    it, headroom and all, so she fills the window.
  - `expanded` turns her shadow the accent colour while the panel is open.
  - `hat={!state?.settings.noHat}`: her hat, unless No hat is on in the settings menu.
  - All the drawing and animation is in `Character` and the code it draws her with
    (`src/renderer/src/character/`); this page only passes the pose, the way she faces and her size
    on.

## `src/renderer/src/views/ClonesView.tsx`: her clones

The page shown in the clones' window, which the main process opens for her Clones spell (see
`Clones` in [The bubble](4-bubble.md)). The window is a strip as wide as her screen and as tall as
her window, its bottom edge on the taskbar, and it never takes the mouse or the focus: clicks go
straight through it, and the clones have no panel. Like the vision's page, and unlike the bubble's
and the panel's, it never asks the main process for the app state: everything it needs comes in its
query string, and once the window closes it's gone.

### `<ClonesView>`

<!-- code: apps/desktop/src/renderer/src/views/ClonesView.tsx#ClonesView -->

[`src/renderer/src/views/ClonesView.tsx`, lines 8–103](../../apps/desktop/src/renderer/src/views/ClonesView.tsx#L8-L103)

```tsx
/**
 * Her clones (the Clones spell), in a see-through window along the taskbar that never takes the
 * mouse: CLONES.count of her, at her size, setting off from where she stands and wandering up and
 * down (see lib/clones.ts), each stopping now and then. They fade in, and fade out just before
 * the main process closes the window. Everything they need comes in the query string: where she
 * stands (`from`), her size (`scale`), the accent colour, and when they end (`ends`, Date.now()).
 */
export function ClonesView() {
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const scale = snapSize(Number(params.get('scale')) || DEFAULT_SIZE)
  const { box } = bubbleMetrics(scale)
  useAccentColor(params.get('accent') ?? undefined)
  useRobeColor(params.get('robe'))
  // Her hat off (Settings → No hat), theirs too.
  const hat = params.get('hat') !== 'off'

  // With Windows' reduced-motion setting they stand still, spread along the taskbar.
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [clones, setClones] = useState<Clone[]>(() => {
    const room = { width: window.innerWidth, box, scale }
    const spawned = spawnClones(
      CLONES.count,
      Number(params.get('from')) || 0,
      performance.now(),
      room,
      Math.random,
    )
    if (!still) return spawned
    const far = Math.max(0, room.width - box)
    return spawned.map((clone, i) => ({ ...clone, x: (far * (i + 0.5)) / spawned.length }))
  })
  const [visible, setVisible] = useState(false)
  const boxes = useRef<(HTMLDivElement | null)[]>([])

  // Each frame, move them (straight in the page, not through React) and redraw only when one of
  // them starts or stops walking.
  useEffect(() => {
    if (still) return
    let current = clones
    let last = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const room: Room = { width: window.innerWidth, box, scale }
      const next = current.map((clone) => stepClone(clone, now, now - last, room, Math.random))
      last = now
      next.forEach((clone, i) => {
        const element = boxes.current[i]
        if (element) element.style.transform = `translateX(${Math.round(clone.x)}px)`
      })
      if (
        next.some(
          (clone, i) =>
            clonePose(clone) !== clonePose(current[i]!) || clone.facing !== current[i]!.facing,
        )
      ) {
        setClones(next)
      }
      current = next
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
    // Started once: the loop keeps its own copy of where they are.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // In, and out again just before their time is up.
  useEffect(() => {
    const show = requestAnimationFrame(() => setVisible(true))
    const ends = Number(params.get('ends')) || Date.now() + CLONES.durationMs
    const hide = setTimeout(() => setVisible(false), ends - CLONES.fadeMs - Date.now())
    return () => {
      cancelAnimationFrame(show)
      clearTimeout(hide)
    }
  }, [params])

  return (
    <div
      aria-hidden
      className="relative h-full w-full overflow-hidden"
      style={{ opacity: visible ? 1 : 0, transition: `opacity ${CLONES.fadeMs}ms ease-out` }}
    >
      {clones.map((clone, i) => (
        <div
          key={i}
          ref={(element) => {
            boxes.current[i] = element
          }}
          className="absolute bottom-0 left-0"
          style={{ transform: `translateX(${Math.round(clone.x)}px)` }}
        >
          <Character pose={clonePose(clone)} facing={clone.facing} box={box} hat={hat} />
        </div>
      ))}
    </div>
  )
}
```

<!-- /code -->

As the comment says, `CLONES.count` (10) of her, at her size, set off from where she stands and
wander up and down (with `lib/clones.ts`), each stopping now and then. They fade in, and fade out
just before the main process closes the window, `CLONES.durationMs` (30 seconds) after it opened
it. `CLONES` is in `src/shared/character.ts`, so the main process and the page use the same
numbers. With Windows' reduced-motion setting (`still`, asked once with `matchMedia`, as
`Character` does), they don't walk: they stand evenly spread along the taskbar (`far` is as far
right as a clone can stand, and clone `i` stands `(i + 0.5) / 10` of the way along), and the
loop that moves them never starts.

Reading the query string:

- `const [params] = useState(() => new URLSearchParams(window.location.search))`: reads the query
  string once, when the page starts. The function form of `useState` runs only the first time, and
  only the value is kept (there's no setter, since it never changes).
- `const scale = snapSize(Number(params.get('scale')) || DEFAULT_SIZE)`: her size, as the main
  process sent it (her usual size if it's missing), snapped to one of `CHARACTER_SIZES`
  (src/shared/geometry.ts), so the page draws only sizes she really comes in.
- `const { box } = bubbleMetrics(scale)`: a clone's box: the width of her window at that size (96
  DIPs at her usual size), the same as `BubbleView` uses. `Character` adds the headroom above it,
  and the strip is as tall as her window, so a clone's hat has the same room as hers.
- `useAccentColor(params.get('accent') ?? undefined)`: the tenant's accent colour, for the clones'
  robes and hats, from the query string rather than the app state. `params.get()` gives `null`
  when there's none, and `?? undefined` turns that into what `useAccentColor` expects.
- `useRobeColor(params.get('robe'))`: her robe's colour, if one's picked in the settings menu, so
  the clones dress as she does. With none, `null`, and they wear the accent colour.
- `const hat = params.get('hat') !== 'off'`: as the comment says, her hat off (No hat in the
  settings menu), theirs too. The main process puts both in the query string as it opens the
  window (`Clones` in [The bubble](4-bubble.md)); a change while they're out isn't sent on.

State:

- `useState<Clone[]>(() => spawnClones(...))`: the clones, made once: `CLONES.count` of them,
  standing at `from` (where she stands, in DIPs from the window's left edge; `|| 0` uses 0 if it's
  missing or not a number), at the page's clock (`performance.now()`), in a room as wide as the
  window (`window.innerWidth`), with `Math.random` for the random numbers.
- `const [visible, setVisible] = useState(false)`: whether they're showing, for the fades.
- `const boxes = useRef<(HTMLDivElement | null)[]>([])`: each clone's element, so the frame loop
  can move it directly.

Effects:

- The first effect is the frame loop. As its comment says, each frame it moves the clones straight
  in the page, not through React, and only asks React to draw again when one of them starts or
  stops walking (or waving, or turns round).
  - `let current = clones`: the loop keeps its own copy of where they are, so it doesn't depend on
    React's state, which only catches up at those moments.
  - `requestAnimationFrame(function tick(now) {`: the browser calls `tick` just before it next
    paints, about 60 times a second, passing the time on the same clock as `performance.now()`.
    `tick` asks for the next frame at its end, so it keeps going until the cleanup cancels it.
  - `const room: Room = { width: window.innerWidth, box, scale }`: read every frame, in case the
    window's width changed.
  - `current.map((clone) => stepClone(clone, now, now - last, room, Math.random))`: every clone a
    frame later (`now - last` is how long the frame took).
  - ``element.style.transform = `translateX(${Math.round(clone.x)}px)` ``: moves each clone's box
    to its new place across the window, in whole pixels so the pixel art stays sharp. Changing the
    element's style directly skips React, which would otherwise draw all ten `Character`s again
    sixty times a second.
  - `if (next.some(...)) { setClones(next) }`: when any clone's pose (`clonePose()`: standing,
    waving or walking) or way of facing changed, the new list goes into React's state, and React
    draws those clones with their new pose. `current[i]!` tells TypeScript the clone at the same
    place in the old list is there.
  - `return () => cancelAnimationFrame(frame)`: the cleanup stops the loop.
  - `// eslint-disable-next-line react-hooks/exhaustive-deps`: the lint rule would want `clones`,
    `box` and `scale` in the list. As the comment says, the loop is started once on purpose and
    keeps its own copy of where they are; `box` and `scale` never change.
- The second effect fades them, as its comment says: in, and out again just before their time is
  up.
  - `requestAnimationFrame(() => setVisible(true))`: on the next frame, after the page has been
    drawn once with them see-through, so the change of opacity is animated (the fade in).
  - `const ends = Number(params.get('ends')) || Date.now() + CLONES.durationMs`: when their time is
    up, on the wall clock (`Date.now()`), which the main process and the page share. If it's
    missing, thirty seconds from now.
  - `setTimeout(() => setVisible(false), ends - CLONES.fadeMs - Date.now())`: starts the fade out
    `CLONES.fadeMs` (400 ms) before the end, so it has finished as the main process closes the
    window.
  - The cleanup cancels both, if the page goes first.

The JSX it returns:

- `aria-hidden`: the clones are only for show, so screen readers skip them.
- `className="relative h-full w-full overflow-hidden"`: fills the window, as the box the clones are
  placed in, cutting off anything that would stick out.
- `style={{ opacity: visible ? 1 : 0, transition: ... }}`: the fades: a CSS transition of the
  opacity over `CLONES.fadeMs`, easing out.
- `{clones.map((clone, i) => (`: one box per clone. `key={i}` keeps each clone's element the same
  from one render to the next (the list never changes length or order).
- `ref={(element) => { boxes.current[i] = element }}`: React calls this with the element once it's
  on the page (and with `null` when it goes), which is how the frame loop finds it. The braces make
  the function return nothing; React would take a returned function as a cleanup.
- `className="absolute bottom-0 left-0"`: each clone's box stands on the window's bottom edge, on
  the taskbar, like her. `style={{ transform: ... }}` places it across the window, where it was at
  the last render; the frame loop moves it on from there.
- `<Character pose={clonePose(clone)} facing={clone.facing} box={box} hat={hat} />`: each clone is
  drawn with the same component as her, in its own pose, the way it faces, at her size and with or
  without her hat. There's no `expanded`, so its shadow is never tinted.

## `src/renderer/src/views/VisionView.tsx`: her vision

The page shown in the vision's window, which the main process opens while she has her `vision`
habit (see `Vision` in [The bubble](4-bubble.md)). The window is a column over her, from the top of
the screen down to her feet, behind her own window, and it never takes the mouse or the focus. In
it a soft light falls from the top of the screen onto her, and a gacha-style hero, drawn full
length, comes down the light, waves, hovers over her head, and rises away again; meanwhile her own
window plays her looking up at it (`vision()` in `character/sprite.ts`). There are six heroes
(`lib/heroes.ts`, next), the app's own designs, and the page picks one at random as it loads; the
light is in that hero's colour. Both windows follow the same timetable, `VISION` in
`src/shared/character.ts`. Like the clones' page, it never asks the main process for anything: what
it needs comes in its query string, and the main process never knows which hero came.

### `smooth`, `through` and `rgb`

<!-- code: apps/desktop/src/renderer/src/views/VisionView.tsx#smooth,through,rgb -->

[`src/renderer/src/views/VisionView.tsx`, lines 18–24](../../apps/desktop/src/renderer/src/views/VisionView.tsx#L18-L24)

```tsx
/** Slow in, slow out (0 to 1). */
const smooth = (t: number) => t * t * (3 - 2 * t)

/** How far through `[from, to]` (ms) `now` is, 0 to 1. */
const through = (now: number, [from, to]: readonly [number, number]) =>
  Math.min(Math.max((now - from) / (to - from), 0), 1)

/** A colour (#rrggbb) as CSS's `r g b`, to give an alpha. */
const rgb = (colour: string) => [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16)).join(' ')
```

<!-- /code -->

Three small helpers for the animation. The first two work in fractions from 0 to 1.

- `smooth`: as its comment says, slow in, slow out: `t * t * (3 - 2 * t)` goes from 0 to 1 like
  `t`, but starts and finishes gently (it's often called _smoothstep_).
- `through`: as its comment says, how far through one of `VISION`'s `[from, to]` stretches `now`
  is: 0 before it, 1 after it, and in between in proportion.
- `rgb`: as its comment says, turns a colour such as `#ffc4a0` into CSS's `255 196 160`, so the
  page can write `rgb(255 196 160 / 0.5)` with whatever transparency it needs. `[1, 3, 5]` are
  where the red, green and blue pairs of hex digits start, and `parseInt(…, 16)` reads each pair as
  a hexadecimal number.

### `LAST_KEY` and `summon()`

<!-- code: apps/desktop/src/renderer/src/views/VisionView.tsx#LAST_KEY,summon -->

[`src/renderer/src/views/VisionView.tsx`, lines 26–44](../../apps/desktop/src/renderer/src/views/VisionView.tsx#L26-L44)

```tsx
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
```

<!-- /code -->

Chooses this vision's hero, and remembers who, so the next vision brings someone else.

- `localStorage`: the browser's small store of strings for a page. Electron keeps it on disk with
  the app's other data, so it's still there for the next vision (in a new window) and after a
  restart. `LAST_KEY` (`'vision.lastHero'`) is the name the last hero's `id` is kept under.
- `try { … } catch {`: reading or writing `localStorage` can throw (if storage is turned off or
  full, say). As the comments say, that only means anyone will do, so the error is ignored.
- `pickHero(Math.random(), last)`: one of the six at random, but not `last` (see `pickHero()`
  below).
- `localStorage.setItem(LAST_KEY, hero.id)`: remembered for next time.

### `<VisionView>`

<!-- code: apps/desktop/src/renderer/src/views/VisionView.tsx#VisionView -->

[`src/renderer/src/views/VisionView.tsx`, lines 46–168](../../apps/desktop/src/renderer/src/views/VisionView.tsx#L46-L168)

```tsx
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
```

<!-- /code -->

As the comment says: the light falls from the top of the screen to her, and the hero comes down it
to hover over her head, glowing, with a burst of sparkles and five stars as they land; they wave,
hover a while and rise away, and the light fades, in `VISION`'s time. Her size, where her middle is
across the window and when the vision started all come in the query string, so the page keeps in
time with her even if it took a moment to load. The hero is pixel art like her and drawn at her
scale: each of their pixels is the size of one of hers, `scale` DIPs across. With Windows'
reduced-motion setting (`still`), nothing moves: the light is on and the hero hovers over her head
at rest, under their five stars, for as long as the window is open (`light` 1, `down` 1, `up` 0,
and no frames are asked for), as she holds still herself.

Reading the query string (once, kept in state as in `ClonesView`):

- `scale`: her size, snapped to one of `CHARACTER_SIZES` (her usual size if it's missing).
- `centre`: where her middle is, in DIPs from the window's left edge (`Vision.start()` works it
  out). It's usually the middle of the window, but not when she stands near a corner and the window
  was kept on the screen. Missing, the middle.
- `starts`: when the vision started, on the wall clock (`Date.now()`) the main process and the page
  share. Missing, now.
- `const [now, setNow] = useState(() => Date.now() - starts)`: how far into the vision it is, in
  ms. That's the `now` the timetable is read with.

Choosing the hero and getting them ready:

- `const [hero] = useState(summon)`: passing the function itself (not calling it) makes React call
  it only for the first render, so the hero is chosen once and stays for the life of the window.
- `const [frames] = useState(() => {`: the hero's five frames (`HERO_POSES`: at rest, blinking, two
  of a wave and a happy one), sculpted once by `heroFrames()` and each turned into a small
  canvas of its own by `spriteImage()` (in `lib/battle/effects.ts`), ready to be copied onto the
  page's canvas. Sculpting takes a moment, so it's done once rather than every frame.
  `Object.fromEntries` builds an object from `[pose, canvas]` pairs, and the `as` tells TypeScript
  it has every pose.
- `const canvas = useRef<HTMLCanvasElement>(null)`: the `<canvas>` below, once it's on the page.

The first effect is the frame loop:

- `if (still) return`: no loop with reduced motion.
- `requestAnimationFrame(function tick() {`: each frame, `now` is updated, so the page redraws with
  the light and the hero where they should be at that moment.
- `if (Date.now() - starts < FIDGET_MS.vision) frame = requestAnimationFrame(tick)`: it keeps going
  until the habit's 8.6 seconds are up, when the main process closes the window anyway.
- The cleanup cancels the next frame.

The light:

- `light`: how bright the light is: fading in over `VISION.lightIn` and out over
  `VISION.lightOut`, eased both ways.
- `const box = BUBBLE_BOX * scale`: her window's width (96 DIPs at her usual size), which the light
  and the glow under her are sized by.
- `const glow = rgb(hero.light)`: the hero's own light, for the column, the glow on the ground and
  the glow round the hero: peach for Rinka, icy blue for Yukine, and so on.

The second effect draws the hero and the summoning on the canvas, each time `now` changes:

- `const columns = Math.ceil(window.innerWidth / scale)`: as the comment says, the canvas is in her
  pixels: one canvas pixel for every `scale` DIPs of the window, rounded up. Setting a canvas's
  `width` or `height` clears it and resets its settings, so they're only set when they change.
- `g.clearRect(0, 0, columns, rows)`: wipes the last frame.
- `g.imageSmoothingEnabled = false`: copies the hero's pixels as they are, without blurring them.
- `hover`: where the hero's top is while they hover, in her pixels. As the comment says,
  `rows - BUBBLE_BOX` is the top of her box (`BUBBLE_BOX` of her pixels up from her feet; her
  window's headroom is above that), and the hero's feet hover 6 pixels above it, just over her hat,
  so their top is their height (`tall`, 96 pixels) higher still. A full-length hero is as tall as
  her box, so when she's big, or high on the screen, there may not be room for all of them above
  her: `Math.max(8, …)` keeps their top at least 8 pixels below the top of the window, so they
  stay on the screen, as near over her as there's room for (her own window, in front, covers
  whatever of them comes down past her hat).
- `travel = hover + tall + 20`: the whole way they come down, from 20 pixels above the top of the
  window, out of sight, to `hover`.
- `down`, `up`: how far they have come down (over `VISION.descend`) and gone back up (over
  `VISION.ascend`), eased.
- `bob`: a gentle bob, up and down by 3 pixels, once every 0.9 seconds.
- `top`: the hero's top. It starts out of sight above the window, comes down the whole way as
  `down` goes from 0 to 1, and goes back up by the same as `up` does. They bob only while they're
  there (`down * (1 - up)` is 0 before they arrive and after they've gone).
- `middle = Math.round(centre / scale)`: her middle, in her pixels.
- `g.drawImage(frames[still ? 'rest' : heroPose(now)], middle - Math.floor(width / 2), top)`: the
  frame for this moment (`heroPose()`, below), centred over her. The frame is 49 pixels wide, so
  `Math.floor(width / 2)` is 24, and the hero's middle column (column 24) lands exactly on hers.
- `const painter = canvasPainter(g)`: a `Painter` that draws on this canvas (`canvasPainter()` in
  `lib/spellArt.ts`; see [the components part](7-renderer-components.md)), the same kind of painter
  her spells' effects draw on.
- `const faded: Painter = {`: as the comment says, the summoning fades as the hero leaves: a
  `Painter` that passes everything on to `painter` with its transparency multiplied by `fade`,
  which goes from 1 to 0 as `up` goes from 0 to 1.
- `drawSummon(faded, { x: middle, y: top }, now, hero.light, still)`: the burst of sparkles and
  the stars over their head (`drawSummon()`, below).
- `g.globalAlpha = 1`: `canvasPainter` leaves the canvas at whatever transparency it last drew
  with, so it's put back.

The JSX:

- `aria-hidden`: only for show, so screen readers skip it. The outer box fills the window and cuts
  off anything that would stick out.
- The light: as the comment says, narrow at the top of the screen, widening as it falls on her. A
  box down the middle of the window at her `centre` (`translateX(-50%)` centres it there), 1.8
  times as wide as her window and as tall as the window less 2 of her pixels, with `light` as its
  opacity. `clipPath: 'polygon(38% 0, 62% 0, 100% 100%, 0 100%)'` cuts it to a narrow beam at the
  top widening to its full width at the bottom, where it falls on her. The background is the
  hero's light, clear at the very top, brightest about a third of the way down and fainter near
  her, and the blur softens its edges.
- Where the light lands: a soft oval glow on the ground in the same colour, centred under her, 1.4
  times as wide as her window, pushed partly below the window's bottom edge
  (`translate(-50%, 40%)`), and a little fainter than the light.
- `<canvas`: the hero and the summoning. Its size on the page is its size in pixels times `scale`,
  so each of its pixels is `scale` DIPs across (a little more than the window when the window's
  size doesn't divide evenly; the outer box cuts that off). `imageRendering: 'pixelated'` keeps
  those pixels square and sharp as the browser scales it up. Two `drop-shadow` filters in the
  hero's light, sized with her, give everything on it a glow.

## `src/renderer/src/lib/heroes.ts`: the heroes of her vision

The six heroes who take turns coming down the light in her vision (see `VisionView`, above), and
the little summoning as they land. They're this app's own designs, not any game's characters:
Rinka, Yukine, Momo, Kaito, Ciel and Lumi, each with an element, a colour of light, an outfit of
their own and something in their hand. Each is drawn as a gacha-style hero, full length: about five
and a half heads tall and long in the leg, in a frame 49 pixels across and 96 down. None of them is
a picture. Each is built from rounded 3D parts and a few pixels placed by hand, and `sculpt()` (in
`lib/battle/sculpt.ts`, the renderer her battle's monsters are drawn with) lights them from the
upper left and turns them into pixel art, one frame for each pose. Everything is in the frame's
pixels: `x` from the left, `y` down from the top and `z` toward us.

**Sculpting in brief.** `sculpt(width, height, parts, materials)` returns a `Sprite`: the frame's
pixels, each a colour or nothing (see-through). The kinds of part the heroes use are:

- `ball`: a ball at `at`, stretched or squashed to the three radii in `r` and turned `turn` radians
  in the picture; with `cut`, only the part above that row (a dome, such as the hair on top of a
  head, or long hair cut straight across).
- `tube`: a rounded tube from `a` to `b`, `ra` thick at one end and `rb` at the other (a neck, a
  lock of hair, a sword's blade). Arms and legs are chains of them (`limb()`, below).
- `plate`: a flat shape through `points` at depth `z`, facing `normal` and bowed by `bend` (a skirt,
  a lock of the fringe, a cat's ear). The bend only changes how it takes the light; it stays flat.
- `spot`: a patch painted on the surface of the parts made of the material `on` (the inside of an
  ear), keeping their light.
- `tint`: a patch on the parts made of the material `on`, `shift` steps darker (negative) or
  lighter along their ramp (a skirt's pleats, a band of sheen on the hair).
- `pixels`: pixels laid on top as they are, at `x`, `y`: one string per row, each letter a colour
  from `colours`, `.` left alone. With `on`, only where the parts in that group are the nearest
  thing, so the eyes are painted onto the face and not over a hand in front of it.

Each part names a material (`mat`). A `Material` is a `ramp` of colours from the deepest shadow to
the brightest light, an outline colour (`line`), and some extras: a `rim` of light on the edge away
from the light, a glossy highlight (`shine`, with `gloss` saying how tight it is), `dither` to
smooth the steps of the ramp with a fine checker, and `glow` for things lit from within. Each pixel
takes its colour from its part's ramp by how much that bit of surface faces the light, with nearer
parts covering further ones, a line where one part overlaps another, and a little shadow where one
stands well in front of another. Parts in the same `group` meet with no line or shadow between
them, as one soft shape (the two balls of the face; all of a hero's hair). Since the nearest part
wins each pixel, the solid parts can mostly be listed in any order; the `pixels` are laid on last,
in the order they're listed. The one place order matters among the solid parts is a tie: the depths
are kept in a `Float32Array`, which holds the fringe's depth, 9.4, as a hair less, so a later lock
of the fringe exactly as near as an earlier one counts as nearer and covers it (see `kaito`).

`tests/heroes.test.ts` checks that the heroes are all different, each with a light of their own;
that each is drawn in every pose, standing on the bottom of the frame with nothing cut off at the
sides; that each is in proportion, from head to foot more than five times their head's height; that
both eyes are open at rest, their lashes not hidden by the fringe, and shut when blinking; that a
hand comes up by their head to wave, and waves, while the other arm stays still; that the pick at
random never gives the same hero twice running; and the timing of `heroPose()` and `drawSummon()`.

### `HERO_SIZE`, `HERO_POSES` and `Hero`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#HERO_SIZE,HERO_POSES,HeroPose,Hero -->

[`src/renderer/src/lib/heroes.ts`, lines 5–25](../../apps/desktop/src/renderer/src/lib/heroes.ts#L5-L25)

```ts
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
```

<!-- /code -->

The file's opening comment comes first, as it's above `HERO_SIZE`. It describes the six as the
author's own designs, drawn full length and in proportion.

- `HERO_SIZE`: each frame, 49 by 96 pixels, with the hero's feet on the bottom rows, in the
  middle. `as const` makes the numbers fixed, so TypeScript knows them exactly.
- `HERO_POSES`: the five poses each hero is drawn in. `HeroPose` is the type of any one of them
  (`(typeof HERO_POSES)[number]` reads "the type of an item of the list"), so a misspelt pose is an
  error.
- `Hero`: what the rest of the app sees of one: an `id` (kept in `localStorage` by `summon()`), a
  `name`, and their element's `light`, which `VisionView` colours the column, the glow and the
  sparkles with.

### `Pose`, `POSES`, `v`, `W`, `MID`, `flip` and `down`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#Pose,POSES,v,W,MID,flip,down -->

[`src/renderer/src/lib/heroes.ts`, lines 27–43](../../apps/desktop/src/renderer/src/lib/heroes.ts#L27-L43)

```ts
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
```

<!-- /code -->

- `Pose`: what a pose means for the drawing: eyes shut (`blink`), the right arm down (`wave: 0`) or
  up in one of two places (`1` and `2`), and a smile with the eyes shut (`happy`).
- `POSES`: each of the five poses as a `Pose`. `happy` is a blink, a wave and a smile at once.
- `v`: a short way to write a 3D point, `v(24.5, 14.2, 0)` rather than `{ x: 24.5, y: 14.2, z: 0 }`;
  the parts below have over a hundred.
- `W` and `MID`: the frame's width, and its middle. As the comment says, the width is odd so the
  middle is a column of pixels of its own: 24 columns either side of column 24, whose centre is
  24.5. Whatever is in the middle (a mouth, a zip, a row of buttons) is one pixel wide and sits
  exactly between the two halves.
- `flip`: as its comment says, mirrors an `x` across the middle, so a part on the left can be
  copied to the right (twin tails, a pair of buns, cat ears, the other leg).
- `down(y)`: as its comment says, how far down a leg row `y` is, 0 at the hip (row 46.6) to 1 at
  the ankle (row 88.4). An outfit gives where its leg bands end as rows, `down(57)` say, and this
  turns them into the fractions `limb()` wants.

### `COMMON`, the face's colours and `Look`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#COMMON,LASH,MOUTH,TONGUE,BLUSH,NOSE,Look -->

[`src/renderer/src/lib/heroes.ts`, lines 45–69](../../apps/desktop/src/renderer/src/lib/heroes.ts#L45-L69)

```ts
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
```

<!-- /code -->

- `COMMON`: as its comment says, the materials every hero shares: `skin`, a ramp of six warm tones
  with a rosy brown outline, and `spark`, for whatever glows white-hot.
- `LASH`, `MOUTH`, `TONGUE`, `BLUSH`, `NOSE`: the colours of the face's hand-placed pixels: lashes
  and lids, the mouth, the tongue when it's open, the blush on the cheeks, and the nose.
- `Look`: everything about a hero, including how they're drawn. It `extends Hero`, so it has an
  `id`, a `name` and a `light` too. `eyes` are the colours of their eyes (`dark`, `iris`, `bright`
  and the `pupil`), `materials` their own materials, and `parts(pose)` their hair, their clothes
  and whatever they hold, in a pose.

### `Joint`, `Band` and `limb()`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#Joint,Band,limb -->

[`src/renderer/src/lib/heroes.ts`, lines 71–112](../../apps/desktop/src/renderer/src/lib/heroes.ts#L71-L112)

```ts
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
```

<!-- /code -->

A limb, as its comment says: a chain of tubes through its joints, in bands of material. Arms and
legs are built with it, and so are Rinka's twin tails and Kaito's scarf.

- `Joint`: a point and how thick the limb is there, such as a shoulder, an elbow and a wrist.
  `readonly [at: Vec3, r: number]` is a pair with names for its two places, which only make it
  easier to read.
- `Band`: where a band of material ends, as a fraction of the way along the whole limb (0 to 1),
  and its material. `[[0.82, 'top'], [1, 'trim']]` is a sleeve most of the way down an arm and a
  cuff on the rest.
- `lengths`, `total` and `marks`: each stretch between two joints, how long the whole limb is, and
  how far along it each joint is, as a fraction. A band's end can fall anywhere, not only at a
  joint, so these let the bands be measured along the whole limb.
- `at(f)`: the point and thickness `f` of the way along: it finds the stretch that `f` falls in and
  goes the right way between its two joints. `|| 1` saves a division by nothing if two joints are
  in the same place.
- The loop: for each band, a tube from where the last band ended to where this one ends, cut again
  at every joint in between, so the limb still bends at its elbow or knee. All the tubes are in
  `group`, so the bands and joints meet as one smooth limb, with no line where a sleeve meets its
  cuff.

### `Outfit` and `arm()`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#Outfit,arm -->

[`src/renderer/src/lib/heroes.ts`, lines 114–173](../../apps/desktop/src/renderer/src/lib/heroes.ts#L114-L173)

```ts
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
```

<!-- /code -->

- `Outfit`: what a hero wears on their arms, legs and hips, as its comment says; everything else
  they wear is their own parts.
  - `boy`: broader in the shoulder and narrower in the hip (Kaito).
  - `arms`: the arms' bands from shoulder to wrist; `hands`, the hands' material, `skin` unless
    they're gloved.
  - `bell`: sleeves that widen toward the wrist, as a robe's do (Lumi); `rolled`, sleeves rolled up
    to the elbow (Ciel).
  - `legs`: the legs' bands from hip to ankle (with `down()`), and `feet`, the shoes' or boots'
    material.
  - `skirt`: a skirt from the waist down to row `hem`, flaring out by `flare` (1 is usual), with
    pleats or without. With none, the hips are in the legs' first material: shorts or trousers.
- `arm(boy, wave, right)`: as its comment says, the joints of one arm: shoulder, elbow and wrist,
  each with its thickness, a little thicker for a boy.
  - The left arm (ours, as we look at them) always holds whatever they hold: it comes down from
    the shoulder with the elbow and wrist a little out from their side and forward (`z` up to 3.4),
    where their own parts put a sword, a wand or a staff.
  - The right arm, when `wave` is 1 or 2: the elbow out to the side and the wrist up by their head.
    `wave` 2 has the wrist 1.8 pixels further out and a little lower, so flicking between the two
    frames makes a wave.
  - Otherwise the right arm hangs at their side.

### `figure()`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#figure -->

[`src/renderer/src/lib/heroes.ts`, lines 175–329](../../apps/desktop/src/renderer/src/lib/heroes.ts#L175-L329)

```ts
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
```

<!-- /code -->

As its comment says, the figure every hero shares, dressed by their `Outfit`. Their own materials
fill in the names it uses: `top` for the torso, `hips` for the hips under a skirt, `skirt`, and
whatever the outfit's bands name.

- The neck: a short tube of skin, set back a little (`z` -2.4) so the chin is in front of it.
- The torso: a tube from the shoulders (row 29.8) to the waist (row 40), narrowing to the waist,
  and a ball over the top of it for the chest and shoulders, both in `top` and in one group
  (`torso`). A boy's is broader.
- The hips: a ball at row 44.6, in `hips` under a skirt, otherwise in the first of the legs'
  materials, so shorts or trousers carry on over the hips. A boy's are narrower.
- `for (const right of [false, true])`: the two arms. Each has a ball at the shoulder, in the
  sleeve's material but in the `torso` group, so the shoulder rounds into the torso with no line,
  then the arm itself (`limb()`, in `armL` or `armR`).
  - `o.rolled`: a short, thicker tube from the elbow a sixth of the way to the wrist, in the
    sleeve's first material: the rolled-up cuff.
  - `o.bell`: a tube from the elbow nearly to the wrist, widening to almost 2 pixels more than the
    wrist, in the sleeve's last material: a wide sleeve, as a robe's.
  - The hand: as the comment says, a small ball just past the wrist, below it at their side, or
    above it when waving (`dir`), in `o.hands` or skin.
- The legs: each through four joints, the hip, the knee (row 67.4), just below the knee, where the
  calf is a little fuller, and the ankle (row 88.4), in the outfit's bands (`legL` or `legR`), with
  a foot, a ball pushed forward (`z` 1.8) on the bottom rows, in `o.feet`.
- `if (o.skirt) {`: the skirt, a flat `plate` from the waist (row 41.2) to `hem`, spreading out
  toward the hem by `spread` on each side, more the longer the skirt and the bigger its `flare`.
  Its `normal` faces it a little downward, and its `bend` rounds it.
- `if (pleats)`: as the comment says, its pleats: four folds, two either side of the middle, each
  three thin `tint`s a step darker down the skirt, further out the lower they are, so the folds
  fan out to the hem.

### `face()`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#face -->

[`src/renderer/src/lib/heroes.ts`, lines 331–356](../../apps/desktop/src/renderer/src/lib/heroes.ts#L331-L356)

```ts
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
```

<!-- /code -->

As its comment says, the head and the face's shape, then the eyes, the blush, the nose and the
mouth, the same for every hero but for the eyes' colours.

- The head: two balls of skin in one group, `face`: the skull, and a smaller one in front and below
  it for the cheeks, narrowing to a small chin. Being one group, they read as one soft face with no
  line between them. The head is about 16 rows tall, which is what makes a 96-row hero over five
  heads tall.
- `colours`: what the letters in the eyes stand for: `L` the lashes, `d` the dark top of the eye
  and `l` its lower edge (both the eyes' `dark`), `i` the iris, `b` its bright lower part, `p` the
  pupil and `w` the white highlights.
- `const eyes = pose.happy ? HAPPY_EYES : pose.blink ? SHUT_EYES : OPEN_EYES`: smiling, blinking or
  open.
- The two eyes are laid on at `x` 18 and 25, row 12, with the middle column between them, and
  `on: 'face'`, so they only show where the face is the nearest thing.
- The blush: two pixels under each eye, on row 18.
- The nose: a single pixel, a shade darker than the skin, just right of the middle.
- The mouth, three pixels wide and centred on the middle, at row 20: open, with a tongue, when
  they smile (`happy`); a little open smile while they wave; otherwise one pixel, small and
  closed.

### `OPEN_EYES`, `SHUT_EYES` and `HAPPY_EYES`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#OPEN_EYES,SHUT_EYES,HAPPY_EYES -->

[`src/renderer/src/lib/heroes.ts`, lines 358–376](../../apps/desktop/src/renderer/src/lib/heroes.ts#L358-L376)

```ts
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
```

<!-- /code -->

The eyes, 6 by 6 pixels each, as the comments say: open, with a heavy upper lash winging out at
the outer corner, the highlights up and to the left on both (toward the light) and the iris
brightening toward the bottom; shut, the lids curving down; and shut with a smile, curving up. The
left and right eyes aren't mirror images, because the light comes from the same side for both.

### `CAP`, `capTop`, `fringe()`, `hairCap()` and `sideLocks()`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#CAP,capTop,fringe,hairCap,sideLocks -->

[`src/renderer/src/lib/heroes.ts`, lines 378–458](../../apps/desktop/src/renderer/src/lib/heroes.ts#L378-L458)

```ts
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
```

<!-- /code -->

The hair every hero shares, shaped by what's passed in. All of it is in one group, `hair`, so the
cap, the fringe, the locks and any long hair read as one head of hair, shaded as one.

- `CAP`: as its comment says, the ball of hair over the skull, kept here because the fringe needs
  it too. `capTop(x)` is the row its top edge is on at `x`: the top of an ellipse, worked out from
  how far `x` is from its middle. `Math.max(0, …)` keeps the square root from going negative
  outside the ellipse.
- `fringe(locks, mat)`: as its comment says, locks of hair over the forehead. Each is
  `[x, tipX, tipY, tip]`: a flat `plate` whose top follows the cap's curve, 2.4 rows inside it, from
  2.6 pixels either side of `x` (kept inside the cap's sides), down to a tip `tip` either side of
  `tipX`, at row `tipY`. The plates are flat and a little in front of the face (`z` 9.4), facing a
  little up toward the light, so the locks run together into one fringe that shades as one, and,
  standing well in front of the forehead, they cast a line of shadow on it. `mat` lets a lock be
  another colour (Kaito's streak).
- `hairCap(options)`: as its comment says, a dome of hair on top of the head down to the brow (the
  cap, `cut` at row 10.6), a flatter ball behind the head framing the face (`back` makes it longer
  or shorter), and a `tint` one step lighter across the top, a little left of the middle: a band of
  sheen where the light catches it. With `long`, one more ball, further back, hangs behind them and
  is `cut` at row `long`, so the hair ends straight across; `wide` is how wide it is.
- `sideLocks(tipY, width, out, tip)`: as its comment says, a lock down each side of the face, from
  the temple to row `tipY`, `width` thick at the top and `tip` at the end, its inner edge just clear
  of the eyes, and its end `out` pixels further out than its top (or in, when `out` is negative).

### `mat()` and `GOLD`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#mat,GOLD -->

[`src/renderer/src/lib/heroes.ts`, lines 460–470](../../apps/desktop/src/renderer/src/lib/heroes.ts#L460-L470)

```ts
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
```

<!-- /code -->

- `mat(ramp, line, more)`: as its comment says, a material from its ramp and outline, and anything
  else in `more` (a rim, a shine, dither or glow). `...more` copies those in. It only saves writing
  `ramp:` and `line:` some fifty times.
- `GOLD`: polished gold, five tones with a white highlight, shared by Rinka (her sword's pommel and
  guard) and Lumi (her trim, her staff and her shoes).

### `rinka`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#rinka -->

[`src/renderer/src/lib/heroes.ts`, lines 472–590](../../apps/desktop/src/renderer/src/lib/heroes.ts#L472-L590)

```ts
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
```

<!-- /code -->

Rinka, the fire duelist, in a warm peach light. Every hero is a `Look` in the same shape, so this
one is explained in full and the others only where they differ.

- `eyes`: amber, with a dark brown pupil.
- `materials`: her own, which add to `COMMON`. `hair` is seven reds from near-black to coral, with
  a pale rim of light. Her tailcoat (`top`) is white, its `trim` crimson, and her `skirt` and `hips`
  crimson too. Her stockings (`legs`) are near-black and her `boot`s a glossy red. `gold` (the
  sword's pommel and guard) and `blade` are polished (`shine`); the `grip` is dark leather.
- `parts: (pose) => [`: her parts in a pose, starting with `hairCap()`.
- Her twin tails, as the comment says, tied high with crimson ribbons, falling past her hips: for
  each side (`s` 0 and 1, with `x()` mirroring the second with `flip`), a `limb()` through four
  points from high on her head out and down to a point at row 54, in their own group (`tails`), and
  a ribbon tying it, a small ball in `trim`, turned.
- `fringe([...])` and `sideLocks(25)`: five locks over her forehead, and a lock down each side of
  her face to row 25.
- A flame-shaped pin in her hair: pixels in three shades of fire.
- Her tailcoat's tails, as the comment says, behind her legs (`z` -4.4): a white plate from her
  waist down to row 62, with a notch in the middle.
- `...figure(pose, {`: her figure, with white sleeves (`top`) most of the way down and crimson
  cuffs; legs bare at the top (skin to row 57, just below her skirt), then stockings to row 76,
  then boots; and a short, pleated crimson skirt (`hem` 53).
- As the comment says, a crimson bow at her collar (two small balls turned opposite ways and a knot
  between them), a sash at her waist, and four gold buttons down her coat, as pixels.
- Her sword in her left hand, held low and out: a gold pommel, a grip, a gold guard across it, and
  the blade, a tube narrowing to its point, down and away from her side.

### `yukine`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#yukine -->

[`src/renderer/src/lib/heroes.ts`, lines 592–696](../../apps/desktop/src/renderer/src/lib/heroes.ts#L592-L696)

```ts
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
```

<!-- /code -->

Yukine, the frost mage, in a pale blue light, with blue eyes.

- As the comment says, very long, straight, silvery-blue hair: `hairCap({ back: 9.8, long: 76 })`
  hangs it behind her to row 76, cut level. Her fringe is swept to one side (most of the locks'
  tips a little left of their tops), with long locks either side of her face (`sideLocks(36, …)`).
- A snowflake clip of pixels in her hair.
- A long, deep blue coat: dark blue sleeves with white `fur` cuffs, and a `skirt` to row 73,
  dithered, without pleats. White stockings, and dark blue boots from row 80.
- As the comment says, a dithered white fur collar and a fur trim along the coat's hem, a little
  blue clasp at her throat, and three silver buttons, as pixels.
- An ice crystal hovering over her left hand: a diamond-shaped `plate`, standing out in front
  (`z` 7), in an `ice` material that glows, with white and pale blue specks of frost round it.

### `momo`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#momo -->

[`src/renderer/src/lib/heroes.ts`, lines 698–846](../../apps/desktop/src/renderer/src/lib/heroes.ts#L698-L846)

```ts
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
```

<!-- /code -->

Momo, the bubble idol, in a mint light, with teal eyes.

- Pink hair: shoulder-length behind (a ball cut straight at row 33), and two buns on top, a ball
  each in one group (`buns`), each with a ribbon: two small balls turned opposite ways, like a bow.
- A fringe of five locks, and short locks by her face (`sideLocks(27, …)`).
- As the comment says, a frilled white petticoat under a short, full skirt: a plate a little behind
  the skirt (`z` 3.2), reaching two rows below its hem, so the frill shows.
- Her figure: short white sleeves, bare arms, and white gloves from below the elbow (the arm's
  bands `frill`, `skin`, `frill`, and `hands: 'frill'`); bare legs to row 60, then white stockings;
  blue shoes; and a teal skirt, pleated and flaring wide (`flare` 1.4).
- Puffed sleeves (a white ball over each shoulder), a white sailor collar coming to a point at the
  front, and a blue bow on it.
- A bubble wand in her left hand, a thin tube held up and out, with a big bubble on its end (a ring
  of pixels) and smaller ones drifting up from it, one with a white glint.

### `kaito`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#kaito -->

[`src/renderer/src/lib/heroes.ts`, lines 848–971](../../apps/desktop/src/renderer/src/lib/heroes.ts#L848-L971)

```ts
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
```

<!-- /code -->

Kaito, the storm runner, in a pale yellow light, with golden eyes. He's the one hero with
`boy: true`.

- Dark navy hair with a yellow rim of light, in spikes swept up and back: seven tubes, each
  `[x, y, tx, ty]` from a point on his head out to its tip, behind the cap (`z` -2 to -3) and in
  the `hair` group, so they join it as one.
- A fringe, and a lightning-yellow streak in it: one more lock, in the `streak` material. As the
  comment says, it comes after the fringe because, of locks as near as each other, the last is on
  top (see the note on depths under "Sculpting in brief"). Its locks are all at `z` 9.4, so drawn
  first, the streak would be hidden under the lock it lies across.
- Short locks by his face (`sideLocks(21, …)`).
- As the comment says, his jacket's skirts, open over his legs: a purple plate either side, from
  the waist to row 54, each turned a little outward (its `normal`), with a gap down the middle.
- His figure: broader (`boy`), long purple sleeves, dark trousers (the hips in the same, as there's
  no skirt), and boots from row 78.
- As the comment says, a black shirt under the open jacket (a plate down his front), and a belt with
  a gold buckle.
- A long gold scarf, dithered, all one group: a ball round his neck, one end hanging down his front
  (a `limb()`), and the other streaming out behind him (set back, `z` -4 to -6), tapering to a
  point.
- A lightning bolt crackling in his left hand, as pixels.

### `ciel`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#ciel -->

[`src/renderer/src/lib/heroes.ts`, lines 973–1084](../../apps/desktop/src/renderer/src/lib/heroes.ts#L973-L1084)

```ts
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
```

<!-- /code -->

Ciel, the cat-eared tinkerer, in a pale green light, with green eyes.

- Copper hair, and cat ears on top, as the comment says: for each side, a triangular `plate` just
  behind the cap (`z` -1), facing a little outward and up (its `normal`), with a pink `spot` for
  the inside of the ear. The ears have a material of their own, `ear`, in the same colours as
  `hair` but without its rim of light, and the `spot` is painted on that.
- As the comment says, a bob, curling in at her chin: a fringe, and thick side locks whose ends turn
  in (`sideLocks(23.6, 2.4, -0.6)`, a negative `out`).
- Goggles pushed up on her head: a leather strap across it, two brass rims and two dark lenses in
  front of them.
- Her figure: a teal jacket with its sleeves rolled up to the elbow (`rolled`), bare forearms,
  leather gloves (`hands: 'belt'`), brown shorts to row 53, dark tights, and boots from row 77.
- The jacket's collar, and its zip, a line of dark pixels down the middle.
- As the comment says, a tool belt with a pouch at one side, and a brass buckle.
- A big spanner in her left hand: a steel handle held up and out, a ball for its head, and two dark
  pixels for the gap in its jaw.

### `lumi`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#lumi -->

[`src/renderer/src/lib/heroes.ts`, lines 1086–1165](../../apps/desktop/src/renderer/src/lib/heroes.ts#L1086-L1165)

```ts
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
```

<!-- /code -->

Lumi, the star priestess, in a warm cream light, with violet eyes.

- A halo over her head: a flat oval ring of gold pixels, with a brighter glint near each end.
- Long pale gold hair (`hairCap({ back: 9.8, long: 60, … })`, cut straight at row 60), parted in
  the middle, as the comment says: the fringe's locks, three either side, lean away from the
  middle (the right three are the left three mirrored). Long locks by her face (`sideLocks(40, …)`).
- A star in her hair, as pixels.
- Her figure: white robes, with bell sleeves (`bell`), white stockings and gold shoes, and a
  `skirt` nearly to her feet (`hem` 89.6), flaring only a little (`flare` 0.62).
- As the comment says, gold trim: a collar, a sash at her waist with one end hanging down, and a
  band along the robe's hem.
- A tall gold staff in her left hand, as the comment says, from the ground to beside her head,
  topped with a star of pixels.

### `LOOKS`, `HEROES`, `heroParts()`, `heroMaterials()` and `heroFrames()`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#LOOKS,HEROES,heroParts,heroMaterials,heroFrames -->

[`src/renderer/src/lib/heroes.ts`, lines 1167–1195](../../apps/desktop/src/renderer/src/lib/heroes.ts#L1167-L1195)

```ts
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
```

<!-- /code -->

- `LOOKS`: the six, in order.
- `HEROES`: as its comment says, who they are without how they're drawn: just each one's `id`,
  `name` and `light`. This is what `pickHero()` chooses from and what `VisionView` keeps.
- `heroParts(id, pose)`: a hero's parts in a pose. An unknown `id` gets the first hero
  (`?? LOOKS[0]!`), rather than nothing. As the comment says, their own parts go first and the face
  last, so the face's pixels (the eyes, the blush, the nose, the mouth) are laid on after any of
  their own.
- `heroMaterials(id)`: `COMMON` with the hero's own materials added, theirs winning if a name is in
  both.
- `heroFrames(id)`: as its comment says, every pose sculpted once, as the vision starts: `sculpt()`
  with the frame's size, the parts in that pose and the materials, one `Sprite` per pose.
  `VisionView` turns each into a canvas to draw from.

### `pickHero()`

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#pickHero -->

[`src/renderer/src/lib/heroes.ts`, lines 1197–1202](../../apps/desktop/src/renderer/src/lib/heroes.ts#L1197-L1202)

```ts
/** A hero at random (`random` from 0 to 1), never the one last time if there's a choice. */
export function pickHero(random: number, last?: string | null): Hero {
  const pool = HEROES.filter((h) => h.id !== last)
  const from = pool.length ? pool : HEROES
  return from[Math.min(from.length - 1, Math.floor(random * from.length))]!
}
```

<!-- /code -->

As its comment says, a hero at random, never the one from last time if there's a choice. `random`
is a number from 0 to 1 (`Math.random()` in the app; the tests pass their own, to know what they'll
get).

- `pool`: everyone but `last`. If that left nobody (it can't with six, but the function doesn't
  assume), everyone.
- `Math.floor(random * from.length)`: the position in the list, from 0 up.
  `Math.min(from.length - 1, …)` keeps a `random` of exactly 1 from running off the end.

### `heroPose()` and its timings

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#LAND,LEAVE,WAVE_MS,FLAP_MS,BLINK,heroPose -->

[`src/renderer/src/lib/heroes.ts`, lines 1204–1227](../../apps/desktop/src/renderer/src/lib/heroes.ts#L1204-L1227)

```ts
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
```

<!-- /code -->

As its comment says, the hero's pose `ms` into the vision, in `VISION`'s time (from
`src/shared/character.ts`, so it keeps in step with the light and with her):

- `LAND` is when they finish coming down (`VISION.descend` ends 1.8 seconds in), and `LEAVE` when
  they start to rise away (`VISION.ascend` starts 6.8 seconds in).
- Before `LAND`: at rest, still as they come down.
- For `WAVE_MS` (1.4 seconds) after landing: a wave, flicking between `wave` and `wave2` every
  `FLAP_MS` (220 ms). `flap(from)` counts whole `FLAP_MS` steps since `from`, and odd steps are
  `wave2`.
- From `LEAVE` on: a wave goodbye as they rise.
- In the 600 ms before `LEAVE`: `happy`, a smile with the eyes shut.
- In between, hovering: at rest, blinking for the last `BLINK.forMs` (150 ms) of every
  `BLINK.everyMs` (1.8 seconds), counted from the end of the wave.

### `drawSummon()` and its stars

<!-- code: apps/desktop/src/renderer/src/lib/heroes.ts#STAR,STAR_COLOURS,STARS,BURST,drawSummon -->

[`src/renderer/src/lib/heroes.ts`, lines 1229–1278](../../apps/desktop/src/renderer/src/lib/heroes.ts#L1229-L1278)

```ts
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
```

<!-- /code -->

As its comment says, the summoning: a ring of sparkles in the hero's light bursting out as they
land, and five stars popping in, one at a time, in an arc over their head, each a white twinkle for
a moment first. It draws on any `Painter` (`lib/pixels.ts`; see
[the components part](7-renderer-components.md)), with `plot()` (one pixel) and `twinkle()` (a
small plus-shaped sparkle), in the hero's frame's pixels; `head` is where the top middle of the
frame is.

- `STAR`: a star of 5 by 5 pixels, gold with a pale heart. `STAR_COLOURS` are its three shades.
- `STARS`: how many stars, how far apart (7 pixels) and the time between each one appearing
  (110 ms). It's exported for the tests.
- `BURST`: the ring of sparkles: 12 of them, over 0.7 seconds, reaching 30 pixels further out.
- `since`: how long ago they landed (negative while they're still coming down).
- The burst, only for its 0.7 seconds after landing and not with reduced motion. `out` eases from 0
  to 1, quickly at first. Round a point 0.4 of the way down the hero (`cy`, about level with
  their waist), each sparkle is a `twinkle` on a ring that grows from 8 pixels to 38,
  narrower across than it is tall (`* 0.8`), the way the hero is, with a fainter dot inside it, all
  fading as `t` goes to 1. The `+ 0.3` turns the ring a little, so no sparkle sits straight above
  their head.
- The stars: star `i` appears `120 + i * 110` ms after landing (or straight away, with `still`),
  `STARS.gap` apart across their head, centred on it, and lower toward the ends
  (`Math.abs(i - middle) * 1.5`), so they make an arc. For its first 80 ms each is a white twinkle;
  then the star itself, a pixel at a time from `STAR`.

## `src/renderer/src/views/SpellView.tsx`: her spells' effects

The page shown in the spells' window, which the main process opens for every spell drawn over the
screen: starfall, fireworks, the thunderstorm, the blizzard, the vortex, the butterflies, the
phoenix and the explosion (see `SpellEffects` in [The bubble](4-bubble.md)). The window covers her
display's work area, behind her own window, and never takes the mouse or the focus. Like the
clones' and the vision's pages, it never asks the main process for anything: what it needs comes
in its query string. Unlike them, it draws on a `<canvas>` rather than with elements: the effects
are pixel art like her, drawn a pixel at a time (`lib/pixels.ts`) by the spell's drawing function,
which `SPELL_ART` in `lib/spellArt.ts` picks (starfall's and the explosion's are in that file, the
rest in `lib/spells/`), from where things are at each moment (all in
[The UI components](7-renderer-components.md)).

### `PIXEL`

<!-- code: apps/desktop/src/renderer/src/views/SpellView.tsx#PIXEL -->

[`src/renderer/src/views/SpellView.tsx`, lines 6–11](../../apps/desktop/src/renderer/src/views/SpellView.tsx#L6-L11)

```tsx
/**
 * How many DIPs one pixel of the effects is, per her size: twice one of her sprite's pixels. Never
 * less than 2 DIPs, though, so at her smallest the explosion isn't drawn a DIP at a time over a
 * whole screen (four times the pixels, every frame).
 */
const PIXEL = 2
```

<!-- /code -->

As the comment says, how many DIPs one pixel of the effects is, per her size: 2, twice one of her
sprite's pixels (which are one DIP each at her usual size: her 96-pixel grid fills her 96-DIP
window). It's multiplied by her size below, so the effects' pixels grow with her, as hers do.

### `<SpellView>`

<!-- code: apps/desktop/src/renderer/src/views/SpellView.tsx#SpellView -->

[`src/renderer/src/views/SpellView.tsx`, lines 13–65](../../apps/desktop/src/renderer/src/views/SpellView.tsx#L13-L65)

```tsx
/**
 * A spell's effects (see SpellEffects in the main process): its window covers her display's work
 * area, never takes the mouse, and closes itself when the spell is over. The query string says
 * which spell, her size, where she stands and how far down her feet are (DIPs), when it was cast
 * (wall-clock ms, so it keeps in time with her) and her accent colour. It draws on a small canvas,
 * a pixel at a time (lib/spellArt.ts), stretched over the window without smoothing, so the effects
 * are pixel art like her, their pixels twice the size of hers.
 */
export function SpellView() {
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const asked = params.get('spell') ?? ''
  const spell: SpellEffect = Object.hasOwn(SPELL_EFFECT_MS, asked)
    ? (asked as SpellEffect)
    : 'starfall'
  const scale = snapSize(Number(params.get('scale')) || DEFAULT_SIZE)
  const accent = /^#[0-9a-f]{6}$/i.test(params.get('accent') ?? '')
    ? params.get('accent')!
    : '#9333ea'
  const canvas = useRef<HTMLCanvasElement>(null)
  // With Windows' reduced-motion setting, nothing moves: the effects just show, still.
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    const pixel = Math.max(2, PIXEL * scale)
    const w = Math.ceil(window.innerWidth / pixel)
    const h = Math.ceil(window.innerHeight / pixel)
    element.width = w
    element.height = h
    const g = element.getContext('2d')!
    const x = (Number(params.get('x')) || window.innerWidth / 2) / pixel
    const feet = (Number(params.get('feet')) || window.innerHeight) / pixel
    const starts = Number(params.get('starts')) || Date.now()
    const draw = SPELL_ART[spell]
    let frame = requestAnimationFrame(function tick() {
      const t = Date.now() - starts
      g.clearRect(0, 0, w, h)
      draw(g, { t, w, h, x, feet, height: (92 * scale) / pixel, accent, still })
      if (t < SPELL_EFFECT_MS[spell]) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [params, spell, scale, accent, still])

  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="block h-full w-full"
      style={{ imageRendering: 'pixelated' }}
    />
  )
}
```

<!-- /code -->

As the comment says: a spell's effects, in a window over her display's work area that never takes
the mouse and closes itself when the spell is over. Everything comes in the query string. It draws
on a small canvas, a pixel at a time, which the page stretches over the whole window without
smoothing, so the effects are crisp pixel art, their pixels twice the size of hers.

Reading the query string (once, kept in state as in `ClonesView`):

- `asked`, `spell`: the spell asked for (`''` if there's none), if it's one of the spells drawn
  over the screen, and `starfall` for anything else. `Object.hasOwn(SPELL_EFFECT_MS, asked)` checks
  that `SPELL_EFFECT_MS` (`src/shared/spells.ts`) has a property of that name of its own, one for
  each of the eight (unlike `in`, it doesn't count the names every object inherits, such as
  `toString`); after that check, `as SpellEffect` tells TypeScript it's one of them, which it can't
  work out from the check alone.
- `scale`: her size, snapped to one of `CHARACTER_SIZES` (her usual size if it's missing).
- `accent`: the tenant's accent colour, for the magic circles and the vortex, if it's a `#` and
  six hex digits; otherwise a purple (`#9333ea`), so nothing odd in the address reaches the
  drawing.
- `const canvas = useRef<HTMLCanvasElement>(null)`: the `<canvas>` element, once React has made it.
- `still`: as the comment says, with Windows' reduced-motion setting nothing moves: the effects just
  show, still. It's read once, as the page loads.

The effect, which sets up the canvas and draws every frame:

- `const pixel = Math.max(2, PIXEL * scale)`: one of the effects' pixels, in DIPs: 2 at her
  usual size, 4 at twice it. As `PIXEL`'s comment says, never less than 2: at half her size it
  would be 1, and the explosion would be drawn over four times as many pixels every frame.
- `const w = Math.ceil(window.innerWidth / pixel)`, `h`: how many of those pixels fit across and
  down the window (rounded up, so the edges are covered). `element.width` and `element.height` make
  the canvas exactly that many pixels; the CSS classes (`h-full w-full`) stretch it over the whole
  window.
- `const g = element.getContext('2d')!`: the canvas's 2D drawing context, the object everything is
  drawn with. The `!` is because a canvas always has one.
- `x`, `feet`: where she stands across the window and how far down her feet are, from the query
  string, turned from DIPs into the canvas's pixels. Missing, the middle and the bottom.
- `starts`: when the spell was cast, on the wall clock the main process and the page share.
  Missing, now.
- `const draw = SPELL_ART[spell]`: this spell's drawing function, looked up by its name in
  `SPELL_ART` (`lib/spellArt.ts`). Each takes the drawing context and a `Scene`
  (`lib/spellMotion.ts`).
- `requestAnimationFrame(function tick() {`: every frame, `t` is how long it is since the spell was
  cast, the canvas is cleared, and the frame for that moment is drawn from scratch. Nothing is kept
  from one frame to the next, so a slow frame never puts the effects out of step with her chant.
- `draw(g, { t, w, h, x, feet, height: (92 * scale) / pixel, accent, still })`: the `Scene`.
  `height` is how tall she is in the canvas's pixels: her 92 sprite pixels from hat to boots, a DIP
  each at her usual size, times her size, divided by the size of one of the effects' pixels. The
  pillar uses it to start its circles above her hat, and the butterflies and the phoenix to come
  out of her middle.
- `if (t < SPELL_EFFECT_MS[spell]) frame = requestAnimationFrame(tick)`: it keeps going until the
  spell is over, when the main process closes the window anyway.
- `return () => cancelAnimationFrame(frame)`: the cleanup cancels the next frame. With reduced
  motion the frames still come; it's what they draw that holds still (the drawing functions check
  `still`).

The JSX:

- `<canvas ref={canvas} aria-hidden ... />`: only for show, so screen readers skip it. `block`
  stops it sitting on a line of text, which would leave a gap under it.
- `style={{ imageRendering: 'pixelated' }}`: stretched without smoothing, so each of the canvas's
  pixels becomes a crisp square, `pixel` DIPs across, rather than a blur.

## `src/renderer/src/views/ScreenSaverView.tsx`: the screen saver

The page in each of the screen saver's windows, which the main process opens over the whole of
every display, the taskbar too, when the screen saver icon is clicked (see `ScreenSaver` in
[The bubble](4-bubble.md)). The screen fades to white, then a scene fades in out of the white: on
her display, a pixel sunset over rolling hills, with her standing on the nearest, her back to us,
watching it; on the others, shooting stars falling without end. Moving the mouse (more than a bump
of the desk), a click, a scroll or a key tells the main process the user's back, and then every
screen fades back to the desktop together and she forms again on the taskbar.

Like `SpellView`, it asks the main process for nothing (what it needs comes in its query string)
and draws pixel art on a `<canvas>`, a pixel at a time through a `Painter`. Unlike it, it isn't
click-through: it listens to the mouse and the keyboard, because they're what end it. The scenes
themselves are drawn by `lib/screensaver/` (`scene.ts`, `sunset.ts`, `stars.ts` and `her.ts`; see
[The UI components](7-renderer-components.md)), and her figure is her own sprite seen from behind
(`gazeFrames()` in `character/sprite.ts`).

### `SCENE_HEIGHT` and `DRAW_EVERY_MS`

<!-- code: apps/desktop/src/renderer/src/views/ScreenSaverView.tsx#SCENE_HEIGHT,DRAW_EVERY_MS -->

[`src/renderer/src/views/ScreenSaverView.tsx`, lines 23–26](../../apps/desktop/src/renderer/src/views/ScreenSaverView.tsx#L23-L26)

```tsx
/** About how many pixels high the scenes are, whatever the screen: chunky pixel art. */
const SCENE_HEIGHT = 360

/** The scenes move slowly: they're drawn this often (ms), not every frame. */
const DRAW_EVERY_MS = 50
```

<!-- /code -->

- `SCENE_HEIGHT = 360`: as its comment says, about how many pixels high the scenes are, whatever
  the screen, so they're chunky pixel art: each of their pixels is 3 DIPs on a 1080-DIP-high screen,
  2 on a smaller one. Her sprite is drawn one of its pixels to one of the scene's, so she's about a
  quarter of the screen's height, small on the hill under a big sky.
- `DRAW_EVERY_MS = 50`: as its comment says, the scenes move slowly, so they're drawn 20 times a
  second rather than every frame (60 or more), which keeps a big screen's worth of pixels from
  keeping the PC busy for nothing.

### `<ScreenSaverView>`

<!-- code: apps/desktop/src/renderer/src/views/ScreenSaverView.tsx#ScreenSaverView -->

[`src/renderer/src/views/ScreenSaverView.tsx`, lines 28–146](../../apps/desktop/src/renderer/src/views/ScreenSaverView.tsx#L28-L146)

```tsx
/**
 * One of the screen saver's windows (see ScreenSaver in the main process), over the whole of a
 * display, the taskbar too. The query string says which scene (her sunset, or the starfall), when
 * it started (wall-clock ms, so every screen keeps in time) and her accent colour. The screen fades
 * to white, then the scene fades in out of the white: drawn on a small canvas, a pixel at a time,
 * stretched over the window without smoothing. Moving the mouse, clicking, scrolling or pressing a
 * key tells the main process the user's back; then the whole thing fades away (onScreensaverEnd),
 * back to the desktop, and the window closes. The fades are drawn frame by frame with the scene. The pointer's hidden over it.
 */
export function ScreenSaverView() {
  const [params] = useState(() => new URLSearchParams(window.location.search))
  const scene: SaverScene = params.get('scene') === 'sunset' ? 'sunset' : 'stars'
  const [starts] = useState(() => Number(params.get('starts')) || Date.now())
  const accent = /^#[0-9a-f]{6}$/i.test(params.get('accent') ?? '')
    ? params.get('accent')!
    : '#9333ea'
  useAccentColor(accent)
  // Her robe's colour, if one's chosen in Settings (before her colours are read, below).
  useRobeColor(params.get('robe'))
  // Her hat off (Settings → No hat), before her frames are drawn.
  setHat(params.get('hat') !== 'off')
  // With Windows' reduced-motion setting, the scene stays still (the fades still happen).
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  /** When the main process said it's ending (wall-clock ms), or null: it fades away from then. */
  const endedAt = useRef<number | null>(null)
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const veil = useRef<HTMLDivElement>(null)

  // The user's back: the mouse moving (more than a bump), a click, a scroll, a key, or another
  // window taking the focus. Said once.
  useEffect(() => {
    let woken = false
    const movedEnough = pointerWaker()
    const opened = Date.now()
    const wake = () => {
      if (woken) return
      woken = true
      window.assist.screensaver.wake()
    }
    // Where the pointer is in the window (which never moves): how far it's gone since it came to
    // rest.
    const onMove = (event: MouseEvent) => {
      if (movedEnough(event.clientX, event.clientY, event.timeStamp)) wake()
    }
    const onBlur = () => {
      if (Date.now() - opened > SCREEN_SAVER.blurGraceMs) wake()
    }
    const wakers = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const
    window.addEventListener('mousemove', onMove)
    window.addEventListener('blur', onBlur)
    for (const name of wakers) window.addEventListener(name, wake)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('blur', onBlur)
      for (const name of wakers) window.removeEventListener(name, wake)
    }
  }, [])

  useEffect(
    () =>
      window.assist.onScreensaverEnd(() => {
        endedAt.current ??= Date.now()
      }),
    [],
  )

  useEffect(() => {
    const whole = root.current
    const element = canvas.current
    const cover = veil.current
    if (!whole || !element || !cover) return
    const pixel = Math.max(2, Math.round(window.innerHeight / SCENE_HEIGHT))
    const w = Math.ceil(window.innerWidth / pixel)
    const h = Math.ceil(window.innerHeight / pixel)
    element.width = w
    element.height = h
    element.style.width = `${w * pixel}px`
    element.style.height = `${h * pixel}px`
    const g = element.getContext('2d')!
    const draw = scene === 'sunset' ? sunsetPainter(g, w, h) : starfallPainter(g, w, h)
    let drawnAt = Number.NEGATIVE_INFINITY
    let frame = requestAnimationFrame(function tick() {
      const now = Date.now()
      const t = now - starts
      // White over the desktop, then the scene out of the white.
      const { whiteMs, sceneMs } = SCREEN_SAVER
      const clearing = Math.min(1, Math.max(0, (t - whiteMs) / sceneMs))
      cover.style.opacity = String(
        t < whiteMs ? t / whiteMs : 1 - clearing * clearing * (3 - 2 * clearing),
      )
      element.style.visibility = t < whiteMs ? 'hidden' : 'visible'
      // Ending: all of it fades away, back to the desktop.
      if (endedAt.current !== null) {
        const gone = Math.min(1, (now - endedAt.current) / SCREEN_SAVER.fadeOutMs)
        whole.style.opacity = String(1 - gone * gone)
      }
      const due = still ? drawnAt < 0 : now - drawnAt >= DRAW_EVERY_MS
      if (t >= whiteMs && due) {
        drawnAt = now
        draw(still ? 0 : t - whiteMs)
      }
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [scene, starts, still])

  return (
    <div ref={root} className="fixed inset-0 overflow-hidden" style={{ cursor: 'none' }}>
      <canvas
        ref={canvas}
        aria-hidden
        className="absolute top-0 left-0"
        style={{ imageRendering: 'pixelated', visibility: 'hidden' }}
      />
      <div ref={veil} className="absolute inset-0 bg-white" style={{ opacity: 0 }} />
    </div>
  )
}
```

<!-- /code -->

As the comment says: the screen fades to white, then the scene fades in out of the white, drawn on
a small canvas and stretched over the window without smoothing. Input tells the main process the
user's back; then it all fades away (`onScreensaverEnd`), and the window closes. The fades are
drawn frame by frame, in the same loop as the scene. The pointer is hidden over it.

Reading the query string (once, kept in state as in `SpellView`):

- `scene`: `'sunset'` only if the query says exactly that; anything else gets the stars.
- `starts`: when the screen saver started, on the wall clock the main process and every window
  share, so every screen whitens and clears together even if one page loaded a moment later.
  Missing, now.
- `accent`, `useAccentColor(accent)`: the tenant's accent colour, if it's a `#` and six hex digits
  (otherwise a purple), set on the page as the other pages do.
- `useRobeColor(params.get('robe'))`: her robe's colour, if one's picked in the settings menu. Her
  robe and hat are mixed from it (or, without one, from the accent colour) in `character.css`,
  which `herColours()` (below) reads her colours from; that's why the file imports
  `character.css`. As the comment says, it's set before her colours are read: effects run in the
  order they're declared, so this hook's runs before the drawing effect below.
- `setHat(params.get('hat') !== 'off')`: as the comment says, her hat off if No hat is on in the
  settings menu, before her frames are drawn. `setHat()` (`character/sprite.ts`) decides whether
  the frames drawn from then on have her hat, and forgets any drawn already.
- `still`: as the comment says, with Windows' reduced-motion setting the scene stays still; the
  fades still happen, as they're what show it starting and ending.
- `endedAt`: as its comment says, when the main process said it's ending, on the wall clock, or
  `null` until then. It's a ref rather than state: only the frame loop reads it, so changing it
  needn't draw the page again.
- `root`, `canvas`, `veil`: the outer `<div>`, the `<canvas>` and the white `<div>` over it, once
  React has made them.

The first effect, as its comment says, listens for the user being back, and says so once:

- `woken`: so `window.assist.screensaver.wake()` is sent only once, however busy the mouse.
- `const movedEnough = pointerWaker()`: the mouse moving wakes it only once it has gone more than
  `SCREEN_SAVER.wakeMove` (30 DIPs) from where it last came to rest. `pointerWaker()`
  (`src/shared/screenSaver.ts`, see [Shared code and the preload bridge](1-shared-and-preload.md))
  returns a function to call with each move. The first move it sees, and any move after the mouse
  has been still for `SCREEN_SAVER.restMs` (half a second), becomes the new resting place, and
  each move is measured from there with `Math.hypot()`, the distance between two points. So the
  move Windows reports as the window appears under a still pointer doesn't end it at once. Nor does
  a bump of the desk, which moves the mouse a little and stops, nor several bumps, since each is
  measured from where the last one left it. Moving the mouse on purpose soon goes further than 30
  DIPs. `tests/screenSaver.test.ts` checks all three.
- `onMove`: as its comment says, passes on where the pointer is in the window (`clientX`,
  `clientY`; the window never moves, so that does as well as a place on the screen), and when it
  moved (`event.timeStamp`, in ms).
- `onBlur`: the window losing the focus (another window coming forward over it) wakes it too, but
  not in its first `blurGraceMs` (a second), while Windows settles which window has the focus.
- `wakers`: a click (`pointerdown`), a key, the mouse wheel or a touch wake it straight away.
  `as const` keeps the names exact, so `addEventListener` knows each one's event type.
- The cleanup removes every listener.

The second effect: `window.assist.onScreensaverEnd(...)`, the main process saying it's ending (it
says so to every window at once, whichever page woke it). `endedAt.current ??= Date.now()` notes
when, the first time it's said (`??=` assigns only when it's still `null`). It returns the stop
function, which React uses as the cleanup.

The third effect sets up the canvas and draws:

- `const pixel = Math.max(2, Math.round(window.innerHeight / SCENE_HEIGHT))`: how many DIPs one of
  the scene's pixels is, a whole number, and at least 2.
- `w`, `h`: how many of those pixels it takes to cover the window, rounded up. The canvas is made
  exactly that many pixels, and its CSS size is `w * pixel` by `h * pixel` DIPs, a whole number of
  DIPs per pixel, so every pixel is the same size; the last row and column may run a little past
  the window, which `overflow-hidden` crops.
- `const draw = scene === 'sunset' ? sunsetPainter(g, w, h) : starfallPainter(g, w, h)`: the
  scene's drawing function (below), made once, which paints what never changes up front.
- `requestAnimationFrame(function tick() {`: every frame, `t` is how long it is since the screen
  saver started.
  - `clearing`: how far the scene has come out of the white, from 0 at `whiteMs` to 1 at
    `whiteMs + sceneMs`, kept between 0 and 1.
  - The veil's opacity: for the first `whiteMs` it rises from 0 to 1 over the desktop (the window is
    see-through, so the desktop shows until then), whitening the screen; after that it falls from 1
    to 0, uncovering the scene. `clearing * clearing * (3 - 2 * clearing)` is a _smoothstep_, which
    starts and ends gently, so the scene seems to come out of the white rather than cut in.
  - `element.style.visibility`: the canvas is hidden until the screen is white, so the white fades
    in over the desktop, not over the scene.
  - `if (endedAt.current !== null)`: as the comment says, ending: all of it fades away, back to the
    desktop. `gone` goes from 0 to 1 over `fadeOutMs` (0.8 seconds) from when the main process
    said so, and the whole page's opacity is `1 - gone * gone`, scene and veil together, down to
    the see-through window and the desktop behind it, in the time before the main process closes
    the window. Squaring `gone` makes the fade start slowly and finish quickly.
  - `due`: whether to draw this frame: every `DRAW_EVERY_MS`, or, with reduced motion, only the
    first time.
  - `draw(still ? 0 : t - whiteMs)`: the scene at its own time, from when it begins to show (or its
    first moment, held still).
- The cleanup cancels the next frame.

The JSX:

- The outer `<div ref={root}>` covers the window (`fixed inset-0`), with no pointer
  (`cursor: 'none'`). The frame loop fades it out at the end.
- `<canvas ... style={{ imageRendering: 'pixelated', visibility: 'hidden' }} />`: stretched
  without smoothing, so each pixel is a crisp square; hidden until the effect shows it.
  `aria-hidden` because it's only for show.
- `<div ref={veil} className="absolute inset-0 bg-white" style={{ opacity: 0 }} />`: the white
  that the screen fades to and the scene comes out of, over the canvas.

### `layer()`, `herColours()` and `frameAt()`

<!-- code: apps/desktop/src/renderer/src/views/ScreenSaverView.tsx#layer,herColours,frameAt -->

[`src/renderer/src/views/ScreenSaverView.tsx`, lines 148–191](../../apps/desktop/src/renderer/src/views/ScreenSaverView.tsx#L148-L191)

```tsx
/** A canvas the size of the scene's, painted once by `paint` (for what never changes). */
function layer(w: number, h: number, paint: (p: Painter) => void): HTMLCanvasElement {
  const element = document.createElement('canvas')
  element.width = w
  element.height = h
  paint(canvasPainter(element.getContext('2d')!))
  return element
}

/**
 * Her colours in the sunset, by palette letter: as the page's styles colour her (her robe and hat
 * from the accent colour), dimmed toward the dusk with the sun behind her.
 */
function herColours(g: CanvasRenderingContext2D): Record<string, string> {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('class', 'character')
  svg.style.position = 'absolute'
  svg.style.visibility = 'hidden'
  document.body.append(svg)
  const colours: Record<string, string> = {}
  for (const [letter, className] of Object.entries(PALETTE)) {
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('class', className)
    svg.append(path)
    // The canvas says any CSS colour back as #rrggbb (or rgba() when see-through).
    g.fillStyle = '#000000'
    g.fillStyle = getComputedStyle(path).fill
    colours[letter] = backlit(String(g.fillStyle))
  }
  svg.remove()
  return colours
}

/** Her frame at `t`, round and round. */
function frameAt(frames: readonly Frame[], t: number): Frame {
  const total = frames.reduce((sum, f) => sum + f.ms, 0)
  let left = t % total
  for (const frame of frames) {
    if (left < frame.ms) return frame
    left -= frame.ms
  }
  return frames[0]!
}
```

<!-- /code -->

- `layer(w, h, paint)`: as its comment says, a canvas the size of the scene's, painted once by
  `paint`, for what never changes (the sky, the hills). It's never put on the page: each frame
  copies it onto the scene's canvas in one step (`drawImage`), far quicker than painting the sky
  again pixel by pixel. `canvasPainter()` (from `lib/spellArt.ts`) makes a `Painter` of it.
- `herColours(g)`: as its comment says, her colours in the sunset, by palette letter, as the
  page's styles colour her (her robe and hat from the accent colour), dimmed toward the dusk with
  the sun behind her. Her colours live in `character.css` as one class per letter, not in code, so
  this asks the browser:
  - It makes a hidden `<svg>` with the `character` class, and in it a `<path>` for each class in
    `PALETTE` (`character/sprite.ts`), then reads each path's computed `fill`.
  - `g.fillStyle = '#000000'`, then `g.fillStyle = getComputedStyle(path).fill`: as the comment
    says, the canvas reads any CSS colour and says it back as `#rrggbb` (or `rgba()` when it's
    see-through, as her shadow is), which `backlit()` can read. Setting black first means a colour
    the canvas can't read comes out black rather than as the previous one.
  - `backlit()` (`lib/screensaver/her.ts`) dims it toward the dusk. Then the `<svg>` is removed.
- `frameAt(frames, t)`: as its comment says, her frame at `t`, round and round: `t % total` is how
  far into the current round, and the loop finds the frame showing then.

### `sunsetPainter()` and `starfallPainter()`

<!-- code: apps/desktop/src/renderer/src/views/ScreenSaverView.tsx#sunsetPainter,starfallPainter -->

[`src/renderer/src/views/ScreenSaverView.tsx`, lines 193–228](../../apps/desktop/src/renderer/src/views/ScreenSaverView.tsx#L193-L228)

```tsx
/** Draws the sunset at `t`: the sky and hills painted once, the rest each time. */
function sunsetPainter(g: CanvasRenderingContext2D, w: number, h: number): (t: number) => void {
  const p = canvasPainter(g)
  const sky = layer(w, h, (q) => paintSunsetSky(q, w, h))
  const hills = layer(w, h, (q) => paintSunsetHills(q, w, h))
  const colours = herColours(g)
  const frames = gazeFrames()
  const spot = herSpot(w, h)
  return (t) => {
    const frame: SaverFrame = { t, w, h }
    g.globalAlpha = 1
    g.drawImage(sky, 0, 0)
    paintEveningStars(p, frame)
    paintSun(p, frame)
    paintClouds(p, frame)
    // Now and then a dragon flying by, far off: behind the hills and her.
    paintDragon(p, frame)
    g.globalAlpha = 1
    g.drawImage(hills, 0, 0)
    paintLife(p, frame)
    // Her feet on the crest: her frame's bottom row (her shadow's) on the row under her soles.
    const rows = frameAt(frames, t).rows
    paintHer(p, rows, spot.x - GRID / 2, spot.feet - (GRID + HEADROOM) + 2, colours, 1)
  }
}

/** Draws the starfall at `t`: the sky and hills painted once, the stars each time. */
function starfallPainter(g: CanvasRenderingContext2D, w: number, h: number): (t: number) => void {
  const p = canvasPainter(g)
  const night = layer(w, h, (q) => paintNight(q, w, h))
  return (t) => {
    g.globalAlpha = 1
    g.drawImage(night, 0, 0)
    paintStarfall(p, { t, w, h })
  }
}
```

<!-- /code -->

Each makes, once, the function that draws its scene at `t`, painting what never changes first.

- `sunsetPainter(g, w, h)`: as its comment says, the sky and hills painted once, the rest each time.
  Her colours, her frames (`gazeFrames()`) and where she stands (`herSpot()`) are worked out once
  too. Each frame it draws, back to front:
  - the sky (`drawImage(sky, 0, 0)`), then the evening stars twinkling in it, the sun and the
    clouds;
  - as the comment says, now and then a dragon flying by, far off (`paintDragon()`, from
    `lib/screensaver/dragon.ts`: one every couple of minutes, a silhouette against the sky), behind
    the hills and her;
  - the hills (`drawImage(hills, 0, 0)`), which cover the bottom of the sun, setting behind the
    farthest of them;
  - the birds and fireflies (`paintLife()`);
  - and her: `paintHer()` with her frame at `t`, centred on her spot (`spot.x - GRID / 2`), and,
    as the comment says, placed so that her frame's bottom row, her shadow's, is on the row under
    her soles (`spot.feet - (GRID + HEADROOM) + 2`: a frame is `GRID + HEADROOM` rows tall). `1`
    says the sun is to her right.
  - `g.globalAlpha = 1` before each `drawImage()`: `canvasPainter()` leaves the opacity of the last
    rectangle it painted, and `drawImage()` would use it.
- `starfallPainter(g, w, h)`: as its comment says, the night sky and the hills painted once, and
  the stars (twinkling and falling, `paintStarfall()`) over them each time.

## `src/renderer/src/views/PanelView.tsx`: everything around the bubble

The page shown in the panel window: the card beside her, the action icons, the settings menu and
the spells menu. All the panel's shared state and handlers live in `Panel`; the components it
renders (`ChatBox`, `Banner`, `ActionStack`, `SettingsMenu`, `SpellsMenu`, `GoogleAppsPage` and
`MailPage`) get their data and callbacks from it as props. They're covered in
[the components part](7-renderer-components.md).

The card shows one of three things:

- The text box (`ask`), where a question is written, with any screenshots attached. Asking opens it
  in the Claude Desktop app (and, with "Send in Claude automatically" on, sends it there), so the
  panel never shows Claude's answer itself (see [Claude Desktop](8-claude-desktop.md)).
- The Google apps page (`apps`): a grid of Google's apps, each opening in the browser.
- The Mail page (`mail`): the user's Gmail inbox, read-only, with **Ask Claude about it** on each
  email. The main process's side of Google sign-in and Mail is in
  [Google sign-in and Mail](3-google.md).

Which of the first two the panel opens on is the tenant's `startPage` (`branding.startPage`, the
text box unless tenant.json says otherwise); the other is behind its icon in the stack: **Ask
Claude** for the text box, **Google apps** for the apps. The Mail icon swaps in the Mail page, and
clicking it again goes back to the start page.

### `ASK_ERRORS`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#ASK_ERRORS -->

[`src/renderer/src/views/PanelView.tsx`, lines 27–33](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L27-L33)

```tsx
/** What to say when a question couldn't be handed to Claude Desktop. */
const ASK_ERRORS: Record<Exclude<Extract<AskResult, { ok: false }>['reason'], 'empty'>, string> = {
  'too-long': "That's too long to open in Claude. Shorten it, or paste it into Claude yourself.",
  'not-installed': "Claude Desktop isn't installed on this PC. Download it from claude.com.",
  'missing-screenshot': 'An attached screenshot is missing. Remove it and try again.',
  failed: "Couldn't open Claude Desktop. Try again.",
}
```

<!-- /code -->

The toast for each way handing a question to Claude Desktop can fail (`AskResult` in
`src/shared/types.ts`).

- `Extract<AskResult, { ok: false }>['reason']`: `Extract` picks the failure shape out of
  `AskResult`, and `['reason']` takes the type of its `reason` field: the five reasons.
- `Exclude<..., 'empty'>`: leaves out `empty`, which needs no message (Ask is disabled while the
  box is empty anyway).
- `Record<..., string>`: an object with a message for every remaining reason. If a reason is ever
  added to `AskResult`, this won't compile until it has a message.
- `'not-installed'`: the panel already shows a banner when it opens on a PC without Claude
  Desktop; this toast is for asking anyway. It says where to get it, claude.com, whose download
  page is where the banner's Download button goes (`CLAUDE_DOWNLOAD_PAGE`).

### `UNINSTALL_ERRORS`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#UNINSTALL_ERRORS -->

[`src/renderer/src/views/PanelView.tsx`, lines 35–40](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L35-L40)

```tsx
/** What to say when Settings → Uninstall couldn't start the uninstaller. */
const UNINSTALL_ERRORS: Record<Extract<UninstallResult, { ok: false }>['reason'], string> = {
  'not-installed': 'Only the installed app can be uninstalled from here.',
  missing: 'The uninstaller is missing. Uninstall from Windows Settings → Apps.',
  failed: "Couldn't start the uninstaller. Uninstall from Windows Settings → Apps.",
}
```

<!-- /code -->

The toast for each way Settings → Uninstall can fail (`UninstallResult`), built the same way as
`ASK_ERRORS`. The two that can happen in an installed copy point to Windows Settings, where the
app can always be uninstalled.

### `View` and `NO_MAIL`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#View,NO_MAIL -->

[`src/renderer/src/views/PanelView.tsx`, lines 42–45](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L42-L45)

```tsx
/** What the card shows: the text box (`ask`), or a page in its place while that page's icon is on. */
type View = StartPage | 'mail'

const NO_MAIL: MailFeed = { status: 'idle', messages: [], fresh: 0 }
```

<!-- /code -->

- `View`: as the comment says, what the card shows: one of the two start pages (`StartPage`: the
  text box or the Google apps), or the Mail page while its icon is on.
- `NO_MAIL`: the inbox before the main process has said anything (or with no Google sign-in set
  up): nothing checked yet (`idle`), no emails and nothing new.

### `<PanelView>`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#PanelView -->

[`src/renderer/src/views/PanelView.tsx`, lines 47–53](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L47-L53)

```tsx
/** Everything that appears around the bubble when it's clicked. */
export function PanelView() {
  useClickThrough()
  const state = useAssistState()
  useAccentColor(state?.branding.accentColor)
  return state ? <Panel state={state} /> : null
}
```

<!-- /code -->

Sets up click-through and the live state, then renders `Panel` once the state has arrived.

- `useClickThrough()`: the panel window is the click-through one (see above).
- `return state ? <Panel state={state} /> : null`: returning `null` renders nothing. `Panel` is
  only created once the state exists because its `useState` calls take their starting values from
  it, and hooks can't be called conditionally. Splitting into two components is the usual way to
  wait for data before those hooks run.
- `state={state}`: passes the state to `Panel` as a prop. Each time `useAssistState` produces a new
  state, `PanelView` re-renders and `Panel` gets the new one.

### `<Panel>`

`Panel` is long, so it's shown whole first, with notes on its state, effects and the JSX it
returns. The sections after it take its values and functions one at a time.

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel -->

[`src/renderer/src/views/PanelView.tsx`, lines 55–398](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L55-L398)

```tsx
function Panel({ state }: { state: AppState }) {
  const open = state.mode === 'expanded'
  const { branding } = state

  // The draft is edited here and mirrored to the main process, which saves it.
  const [draft, setDraft] = useState(state.notes.text)
  const [attachments, setAttachments] = useState(state.notes.attachments)
  const [settings, setSettings] = useState(state.settings)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [spellsOpen, setSpellsOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  // The card shows the tenant's start page (the text box or the Google apps) when the panel opens,
  // and another page while its icon is on.
  const { startPage } = branding
  const [view, setView] = useState<View>(startPage)
  const [google, setGoogle] = useState<GoogleState>({
    status: branding.google ? 'loading' : 'not-set-up',
  })
  const [mail, setMail] = useState<MailFeed>(NO_MAIL)
  const [update, setUpdate] = useState<UpdateState>({ status: 'idle' })
  /** Claude Desktop isn't installed, so questions can't be opened in it (checked on opening). */
  const [claudeMissing, setClaudeMissing] = useState(false)
  const [toast, showToast] = useToast()
  // Signing in to Google takes them to their browser, which closes the panel. Kept here, not in an
  // effect, so it's known before that closing reaches the page (main sends them in that order).
  const signingIn = useRef(false)

  useEffect(
    () =>
      window.assist.onModeChanged((mode) => {
        if (mode !== 'expanded') {
          setSettingsOpen(false)
          setSpellsOpen(false)
        }
        // The panel always reopens on the start page (but taking a screenshot isn't closing it),
        // except while signing in: main opens it again once that's done (index.ts), on the page
        // they signed in from, to show how it went.
        if (mode === 'collapsed' && !signingIn.current) setView(startPage)
      }),
    [startPage],
  )
  useEffect(() => {
    if (!branding.google) return
    const takeGoogle = (next: GoogleState) => {
      signingIn.current = next.status === 'signing-in'
      setGoogle(next)
    }
    const unsubscribe = [window.assist.onGoogleState(takeGoogle), window.assist.onMailFeed(setMail)]
    void window.assist.google.get().then(takeGoogle)
    void window.assist.mail.get().then(setMail)
    return () => unsubscribe.forEach((stop) => stop())
  }, [branding.google])
  // What's new in Mail has been seen once its page opens, and again as it closes (anything that
  // came in while it was open was seen too).
  const shown = state.mode === 'collapsed' ? null : view
  const lastShown = useRef(shown)
  useEffect(() => {
    const before = lastShown.current
    lastShown.current = shown
    if (before !== shown && (before === 'mail' || shown === 'mail')) {
      void window.assist.mail.markSeen()
    }
  }, [shown])
  useEffect(() => {
    if (!branding.updates) return
    const unsubscribe = window.assist.onUpdateState(setUpdate)
    void window.assist.updates.get().then(setUpdate)
    return unsubscribe
  }, [branding.updates])
  useEffect(() => {
    if (!open) return
    let alive = true
    void window.assist.claudeDesktop.isInstalled().then((installed) => {
      if (alive) setClaudeMissing(!installed)
    })
    return () => {
      alive = false
    }
  }, [open])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (settingsOpen) setSettingsOpen(false)
      else if (spellsOpen) setSpellsOpen(false)
      else if (view !== startPage) setView(startPage)
      else window.assist.collapse()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [settingsOpen, spellsOpen, view, startPage])

  const canSend = !asking && (draft.trim() !== '' || attachments.length > 0)

  async function runAction(id: ActionId) {
    // Any icon but the spells menu's own closes the spells menu (the settings menu's, below).
    if (id !== 'spells') setSpellsOpen(false)
    if (id === 'apps' || id === 'ask' || id === 'mail') {
      // Swaps the card to that page, or back again: the text box and the Google apps swap with
      // each other, Mail goes back to the start page.
      setSettingsOpen(false)
      const back: View = id === 'apps' ? 'ask' : id === 'ask' ? 'apps' : startPage
      setView(view === id ? back : id)
      return
    }
    if (id === 'spells') {
      setSettingsOpen(false)
      setSpellsOpen(!spellsOpen)
      return
    }
    if (id === 'settings') {
      setSettingsOpen(!settingsOpen)
      // Refresh: "Start with Windows" can also be changed in Windows Settings.
      if (!settingsOpen) setSettings(await window.assist.settings.get())
      return
    }
    setSettingsOpen(false)
    const result = await window.assist.invokeAction(id)
    if (result.message) showToast(result.message, result.ok ? 'info' : 'error')
  }

  function changeDraft(next: string) {
    setDraft(next)
    window.assist.notes.setText(next)
  }

  async function send() {
    if (!canSend) return
    setAsking(true)
    const result = await window.assist.claudeDesktop.ask(draft).finally(() => setAsking(false))
    if (result.ok) setClaudeMissing(false)
    else if (result.reason === 'not-installed') setClaudeMissing(true)
    if (result.ok) {
      // The panel has closed and Claude Desktop has opened with the question filled in.
      setDraft(result.notes.text)
      setAttachments(result.notes.attachments)
    } else if (result.reason !== 'empty') {
      showToast(ASK_ERRORS[result.reason], 'error')
    }
  }

  /** A question about an email, into the text box (after anything already there), to ask Claude. */
  function askAbout(question: string) {
    changeDraft(addToDraft(draft, question))
    setView('ask')
  }

  async function toggleFavorite(id: GoogleAppId, favorite: boolean) {
    setSettings(await window.assist.settings.setFavoriteApp(id, favorite))
  }

  async function attachLatest() {
    const result = await window.assist.notes.attachLatestScreenshot()
    if (result.ok) setAttachments(result.notes.attachments)
    else if (result.reason === 'no-screenshots') {
      showToast('No screenshots yet. Take one with the camera button.', 'error')
    } else showToast('No more screenshots to attach', 'error')
  }

  async function removeAttachment(attachment: Attachment) {
    const notes = await window.assist.notes.removeAttachment(attachment.id)
    setAttachments(notes.attachments)
  }

  async function openAttachment(attachment: Attachment) {
    const opened = await window.assist.screenshots.open(attachment.path)
    if (!opened) showToast("That screenshot can't be found", 'error')
  }

  async function signOutOfGoogle() {
    setSettingsOpen(false)
    await window.assist.google.signOut()
    showToast('Signed out of Google')
  }

  function signInToGoogle() {
    setSettingsOpen(false)
    setView('mail')
    void window.assist.google.signIn()
  }

  async function clearText() {
    const notes = await window.assist.notes.clear()
    setDraft(notes.text)
    setAttachments(notes.attachments)
    setSettingsOpen(false)
    showToast('Text box cleared')
  }

  async function uninstall() {
    setSettingsOpen(false)
    const result = await window.assist.uninstall()
    // On success the uninstaller has started and the app is quitting.
    if (!result.ok) showToast(UNINSTALL_ERRORS[result.reason], 'error')
  }

  async function toggleAutoSend() {
    setSettings(await window.assist.settings.setAutoSend(!settings.autoSend))
  }

  // Clicking anywhere else in the panel closes the settings menu, or the spells menu.
  function closeMenusOnOutsideClick(event: PointerEvent) {
    if (!(event.target instanceof Element)) return
    if (settingsOpen && !event.target.closest('[data-settings-menu], [data-action="settings"]')) {
      setSettingsOpen(false)
    }
    if (spellsOpen && !event.target.closest('[data-spells-menu], [data-action="spells"]')) {
      setSpellsOpen(false)
    }
  }

  async function toggleTheme() {
    setSettings(await window.assist.settings.setTheme(settings.theme === 'dark' ? 'light' : 'dark'))
  }

  const banner = claudeMissing ? (
    <Banner
      action={
        <button
          type="button"
          onClick={() => void window.assist.openExternal(CLAUDE_DOWNLOAD_PAGE)}
          className="shrink-0 rounded-md px-1.5 py-0.5 font-medium text-accent hover:bg-zinc-100 dark:text-accent-soft dark:hover:bg-zinc-800"
        >
          Download
        </button>
      }
    >
      Claude Desktop isn't installed on this PC, and {branding.appName} opens your questions in it.
    </Banner>
  ) : null

  // Everything sits further out the bigger she is (see panelLayout).
  const scale = state.size.scale
  const layout = panelLayout(scale)
  const settingsIndex = branding.actions.indexOf('settings')
  const spellsIndex = branding.actions.indexOf('spells')

  const page =
    view === 'apps' ? (
      <GoogleAppsPage
        open={open}
        google={google}
        favorites={settings.favoriteApps}
        onToggleFavorite={(id, favorite) => void toggleFavorite(id, favorite)}
      />
    ) : view === 'mail' ? (
      <MailPage
        open={open}
        google={google}
        feed={mail}
        appName={branding.appName}
        onAsk={askAbout}
      />
    ) : null

  return (
    <div
      className={cn('group relative h-full w-full', !open && 'pointer-events-none')}
      data-open={open ? '' : undefined}
      onPointerDown={closeMenusOnOutsideClick}
    >
      <ChatBox
        corner={state.corner}
        layout={layout}
        scale={scale}
        open={open}
        toast={toast}
        autoSend={settings.autoSend}
        page={page}
        banner={banner}
        canSend={canSend}
        draft={draft}
        attachments={attachments}
        onDraftChange={changeDraft}
        onSend={() => void send()}
        onAttachLatest={() => void attachLatest()}
        onOpenAttachment={(attachment) => void openAttachment(attachment)}
        onRemoveAttachment={(attachment) => void removeAttachment(attachment)}
      />
      <ActionStack
        corner={state.corner}
        layout={layout}
        actions={branding.actions}
        open={open}
        activeId={
          settingsOpen ? 'settings' : spellsOpen ? 'spells' : view !== startPage ? view : null
        }
        dotted={[
          ...(view !== 'ask' && (draft.trim() !== '' || attachments.length > 0)
            ? (['ask'] as const)
            : []),
          ...(view !== 'mail' && mail.fresh > 0 ? (['mail'] as const) : []),
        ]}
        onAction={(id) => void runAction(id)}
      />
      {open && settingsOpen && settingsIndex >= 0 && (
        <SettingsMenu
          corner={state.corner}
          layout={layout}
          offset={actionOffset(settingsIndex, scale)}
          settings={settings}
          size={state.size}
          branding={branding}
          version={state.version}
          google={google}
          onSignInToGoogle={signInToGoogle}
          onSignOutOfGoogle={() => void signOutOfGoogle()}
          update={update}
          onCheckForUpdates={() => void window.assist.updates.check().then(setUpdate)}
          onToggleTheme={() => void toggleTheme()}
          onSetSize={(next) => void window.assist.character.setSize(next)}
          onSetHabits={async (habits) =>
            setSettings(await window.assist.settings.setHabits(habits))
          }
          onSetRobeColor={async (color) =>
            setSettings(await window.assist.settings.setRobeColor(color))
          }
          onToggleAutoStart={async () =>
            setSettings(await window.assist.settings.setAutoStart(!settings.autoStart))
          }
          onToggleAutoSend={() => void toggleAutoSend()}
          onToggleHideInFullScreen={async () =>
            setSettings(
              await window.assist.settings.setHideInFullScreen(!settings.hideInFullScreen),
            )
          }
          onOpenScreenshotsFolder={() => void window.assist.screenshots.openFolder()}
          onClearText={() => void clearText()}
          onUninstall={() => void uninstall()}
        />
      )}
      {open && spellsOpen && spellsIndex >= 0 && (
        <SpellsMenu
          corner={state.corner}
          layout={layout}
          offset={actionOffset(spellsIndex, scale)}
          onCast={(spell) => {
            setSpellsOpen(false)
            void window.assist.character.castSpell(spell)
          }}
        />
      )}
    </div>
  )
}
```

<!-- /code -->

Props and state:

- `function Panel({ state }: { state: AppState })`: a component receives its props as one object.
  This takes `state` out of it, and `{ state: AppState }` is the type of the props.
- `const open = state.mode === 'expanded'`: the panel is open only in `expanded`. In every other
  mode (collapsed, dragging, returning or capturing) it's closed or hidden.
- `const [draft, setDraft] = useState(state.notes.text)`: the text box's contents. As the comment
  says, it's edited here and mirrored to the main process, which saves it. Like `attachments` and
  `settings`, it starts from the app state but is then owned here: the panel updates it as you
  type and from the main process's replies.
- `const [settingsOpen, setSettingsOpen] = useState(false)`: whether the settings menu is showing.
- `const [spellsOpen, setSpellsOpen] = useState(false)`: whether the spells menu is showing. At
  most one of the two menus is open at a time.
- `const [asking, setAsking] = useState(false)`: true while a question is being handed to Claude
  Desktop, so it can't be sent twice. (Only for that moment: sending it in Claude carries on in
  the main process after the panel has closed.)
- `const [view, setView] = useState<View>(startPage)`: what the card shows: the text box (`ask`),
  the Google apps (`apps`) or the Mail page (`mail`). As the comment says, it's the tenant's start
  page when the panel opens, and another page while its icon is on. `<View>` gives the state its
  type, since TypeScript would otherwise take it to be just the starting value's type.
- `const [google, setGoogle] = useState<GoogleState>({`: the Google sign-in, as the main process
  last reported it. Without a Google client ID in tenant.json (`branding.google` is false), it's
  `not-set-up` for good, and the Mail page says so; with one, it's `loading` until the main
  process answers.
- `const [mail, setMail] = useState<MailFeed>(NO_MAIL)`: the inbox, as the main process last
  reported it: the newest emails, how many are new (`fresh`, for the dot on the Mail icon), and
  whether it's loading or failed.
- `const [update, setUpdate] = useState<UpdateState>({ status: 'idle' })`: how Check for updates
  is going, for the settings menu's row.
- `const [claudeMissing, setClaudeMissing] = useState(false)`: as its comment says, whether Claude
  Desktop was found to be missing, which shows a banner with a Download button.
- `const [toast, showToast] = useToast()`: the current toast and the function to show one.
- `const signingIn = useRef(false)`: whether the user is signing in to Google just now. As the
  comment says, signing in takes them to their browser, which closes the panel (it loses the
  focus). It's a ref, set the moment the new Google state arrives, rather than state read in an
  effect, so it's already true when the closing reaches the page: the main process sends the
  `signing-in` state first.

Effects:

- `window.assist.onModeChanged((mode) => {`: closes the settings menu and the spells menu whenever
  the panel closes, so neither is still open the next time. The arrow returns what
  `onModeChanged` returns, the unsubscribe function, which React uses as the cleanup.
- `if (mode === 'collapsed' && !signingIn.current) setView(startPage)`: as the comment says, once
  the panel has really closed, the next opening is on the start page again. Only `collapsed`
  counts: taking a screenshot hides the panel too (`capturing`), and the user expects to come back
  to the same page afterwards. Signing in to Google doesn't count either: the main process opens
  the panel again once it's done (`src/main/index.ts`), and it should be on the page they signed
  in from (usually Mail), to show how it went. `[startPage]`: the listener reads it, so it's listed
  (it never changes).
- `if (!branding.google) return`: with Google sign-in set up, the sign-in and the inbox are kept up
  to date from their two broadcasts (`onGoogleState`, `onMailFeed`), and asked for once at the
  start (`google.get()`, `mail.get()`), so the dot on the Mail icon can show before the Mail page
  is ever opened. `takeGoogle` notes whether it's signing in (`signingIn`, above) before keeping
  the new state. The cleanup stops both subscriptions: `unsubscribe` is the list of the two stop
  functions, and `forEach` calls each.
- `shown`, `lastShown` and the effect after them: as the comment says, what's new in Mail counts as
  seen once its page opens, and again as it closes, since anything that came in while it was open
  was seen too. `shown` is the page on screen: `view` while the panel is open (in any mode but
  `collapsed`, so taking a screenshot doesn't count as closing), `null` once it has closed.
  `lastShown` is a ref holding the one before, kept from render to render without causing one.
  When `shown` changes to or from `'mail'`, `mail.markSeen()` tells the main process
  (`Mail.markSeen()`), which sets `fresh` back to 0 and sends the inbox again, so the dot goes.
- `if (!branding.updates) return`: when the tenant offers Check for updates, its progress is kept
  up to date from `onUpdateState`, and asked for once at the start (`updates.get()`), so the menu
  shows how the last check went. `onUpdateState` returns its own stop function, which is returned
  as the cleanup.
- `if (!open) return`: each time the panel opens, it asks whether Claude Desktop is installed
  (`window.assist.claudeDesktop.isInstalled()`), so a missing app is pointed out before anything
  is typed. Asking every time, rather than once, picks up Claude Desktop being installed while
  Desktop Wizard is running.
- `let alive = true`, `if (alive) setClaudeMissing(!installed)`: the same guard as in
  `useAssistState`. If the panel closes before the answer arrives, the cleanup sets `alive` to
  `false` and the late answer is ignored. `[open]`: the effect runs again when the panel opens or
  closes.
- `if (event.key !== 'Escape') return`: Esc closes the settings menu if it's open, otherwise the
  spells menu if that's open, otherwise goes back to the start page if another page is showing,
  otherwise asks the main process to close the panel (`BubbleController.collapse`). Keys reach the
  panel because the main process focuses it when it opens. The Mail page's email reader has its
  own Back button; Esc there goes straight back to the start page.
- `}, [settingsOpen, spellsOpen, view, startPage])`: the listener reads these, and a function only
  sees the values from the render it was created in. Listing them here makes React remove the old
  listener and add a fresh one whenever one changes.

The JSX it returns:

- `className={cn('group relative h-full w-full', !open && 'pointer-events-none')}`: the root fills
  the window. `relative` makes it the reference box for the children's `absolute` positions (from
  `anchored`). `group` lets children style themselves from this element's attributes.
- `pointer-events-none`: while closed, nothing in the panel can be clicked, and `useClickThrough`
  finds no `data-hit` element, so the window stays click-through. This covers the moment the panel
  is fading out before the main process hides the window.
- `data-open={open ? '' : undefined}`: the attribute is present while open and left out while
  closed (React omits attributes set to `undefined`). Children use `group-data-open:` classes, such
  as `group-data-open:opacity-100`, so the open and close animations are plain CSS transitions.
- `onPointerDown={closeMenusOnOutsideClick}`: see below.
- `<ChatBox`: the card. It gets what to draw (corner, toast, page, banner, draft and attachments)
  and a callback for each thing you can do there.
- `layout={layout}`: where things sit in the window for her size (`panelLayout()`, below).
  `ChatBox`, `ActionStack`, `SettingsMenu` and `SpellsMenu` all get it, so the card, the icons and
  the menus move out together when she's bigger.
- `scale={scale}`: her size too, so the card's speech-bubble tail can reach her mouth however big
  she is (`SpeechTail` in [the components part](7-renderer-components.md)).
- `autoSend={settings.autoSend}`: whether "Send in Claude automatically" is on, which changes the
  note under the text box and the Ask button's tooltip. It comes from the panel's own `settings`,
  so flipping the switch in the menu shows at once.
- `page={page}`: the page the card shows in place of the text box (the Google apps or Mail), built
  further down, or `null` for the text box.
- `banner={banner}`: the Claude Desktop banner, or `null` (below).
- `canSend={canSend}`: whether Ask does anything just now (below).
- `onSend={() => void send()}`: the handlers are `async`, so they return promises. Each is wrapped
  in an arrow with `void`, which marks the promise as deliberately not awaited and makes the
  callback return nothing.
- `activeId={settingsOpen ? 'settings' : spellsOpen ? 'spells' : view !== startPage ? view : null}`:
  the gear stays highlighted while its menu is open, and the wand while the spells menu is;
  otherwise the icon of the page showing, when it isn't the start page (Google apps while the apps
  are on, for a panel that starts on the text box; Mail while the inbox is). The start page itself
  has no icon to highlight.
- `dotted={[...]}`: small dots on icons with something behind them: Ask Claude while there's an
  unsent question or screenshot, so it isn't forgotten while another page is showing, and Mail
  while there are new emails (`mail.fresh > 0`). No icon gets a dot while its own page is showing.
  `...(condition ? (['ask'] as const) : [])` adds an entry only when its condition holds;
  `as const` keeps it the exact id `'ask'` rather than any string. (A tenant that starts on the
  text box usually doesn't show Ask Claude, and then that dot has nowhere to show.)
- `{open && settingsOpen && settingsIndex >= 0 && (`: JSX's way of saying "only if": when any part
  is false, nothing is rendered. Removing the menu also resets its own state (its "click again to
  confirm" on Clear text box).
- `offset={actionOffset(settingsIndex, scale)}`: how far the gear is from the bubble's edge of the
  window at her size, so the menu lines up with it.
- `size={state.size}`: her size and the biggest she can be, from the app state, so Size in the menu
  shows what she really is.
- `google={google}`, `onSignInToGoogle`, `onSignOutOfGoogle`: the menu's Google rows: who's signed
  in, with **Sign out of Google**, or **Sign in with Google** (`signInToGoogle` and
  `signOutOfGoogle`, below).
- `update={update}`, `onCheckForUpdates={() => void window.assist.updates.check().then(setUpdate)}`:
  the Check for updates row and its click. The answer (`checking`) shows at once; the rest of the
  progress arrives through `onUpdateState`.
- `onToggleTheme={() => void toggleTheme()}`: the menu's Light mode switch (`toggleTheme`, below).
- `onSetSize={(next) => void window.assist.character.setSize(next)}`: Smaller or Bigger under Size
  asks the main process to resize her, which saves it. The panel doesn't use the answer: the new
  size comes back through `onSizeChanged` in `useAssistState`, and with it the new `layout`.
- `onSetHabits={async (habits) => setSettings(await window.assist.settings.setHabits(habits))}`:
  the Stand still, No idle animations and No hat switches. The main process saves the change and
  she does as it says at once; the settings it returns go into `settings`, so the switch shows what
  took effect.
- `onSetRobeColor={async (color) =>`: a colour picked under Robe colour. The main process saves it
  and tells her windows, so she changes as it's picked; the settings it returns go into `settings`,
  so the right swatch is marked.
- `onToggleAutoStart={async () =>`: flips Start with Windows and shows the settings the main
  process returns.
- `onToggleAutoSend={() => void toggleAutoSend()}`: the menu's "Send in Claude automatically"
  switch.
- `onToggleHideInFullScreen={async () =>`: flips Hide in full-screen apps, the same way.
- `onOpenScreenshotsFolder`: opens the folder the screenshots are saved in.
- `onClearText={() => void clearText()}`: the menu's Clear text box.
- `onUninstall={() => void uninstall()}`: the menu's Uninstall.
- `{open && spellsOpen && spellsIndex >= 0 && (`: the spells menu, drawn the same way as the
  settings menu: only while the panel is open, its icon has toggled it on, and the tenant shows the
  wand. `offset={actionOffset(spellsIndex, scale)}` lines it up with the wand.
- `onCast={(spell) => {`: picking a spell closes the menu (`setSpellsOpen(false)`) and asks the
  main process to cast it (`window.assist.character.castSpell(spell)`), which closes the panel too,
  so the spell can be seen. Nothing comes back: she shows what happens.

#### `canSend`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.canSend -->

[`src/renderer/src/views/PanelView.tsx`, line 146](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L146)

```tsx
const canSend = !asking && (draft.trim() !== '' || attachments.length > 0)
```

<!-- /code -->

Worked out on every render from the current state: whether Ask does anything just now.

- `!asking`: not while a question is already being handed to Claude Desktop.
- `draft.trim() !== '' || attachments.length > 0`: there must be some text or at least one
  screenshot. `ChatBox` disables the Ask button, and Enter does nothing, unless `canSend` is true.

#### `runAction`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.runAction -->

[`src/renderer/src/views/PanelView.tsx`, lines 148–173](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L148-L173)

```tsx
async function runAction(id: ActionId) {
  // Any icon but the spells menu's own closes the spells menu (the settings menu's, below).
  if (id !== 'spells') setSpellsOpen(false)
  if (id === 'apps' || id === 'ask' || id === 'mail') {
    // Swaps the card to that page, or back again: the text box and the Google apps swap with
    // each other, Mail goes back to the start page.
    setSettingsOpen(false)
    const back: View = id === 'apps' ? 'ask' : id === 'ask' ? 'apps' : startPage
    setView(view === id ? back : id)
    return
  }
  if (id === 'spells') {
    setSettingsOpen(false)
    setSpellsOpen(!spellsOpen)
    return
  }
  if (id === 'settings') {
    setSettingsOpen(!settingsOpen)
    // Refresh: "Start with Windows" can also be changed in Windows Settings.
    if (!settingsOpen) setSettings(await window.assist.settings.get())
    return
  }
  setSettingsOpen(false)
  const result = await window.assist.invokeAction(id)
  if (result.message) showToast(result.message, result.ok ? 'info' : 'error')
}
```

<!-- /code -->

Runs when an action icon is clicked (`ActionStack`'s `onAction`).

- `if (id !== 'spells') setSpellsOpen(false)`: as the comment says, any icon but the spells menu's
  own closes the spells menu. The settings menu is closed further down, by each branch that needs
  to.
- `if (id === 'apps' || id === 'ask' || id === 'mail') {`: the icons that swap the card to a page:
  Google apps, Ask Claude and Mail, the "popover" actions that open pages (src/shared/actions.ts).
  They close the settings menu. A tenant shows only one of Ask Claude and Google apps: the icon of
  the page it doesn't start on.
- `const back: View = id === 'apps' ? 'ask' : id === 'ask' ? 'apps' : startPage`: where clicking
  the icon of the page that's showing goes back to. As the comment says, the text box and the
  Google apps swap with each other, and Mail goes back to the start page.
- `setView(view === id ? back : id)`: clicking the icon of a page that isn't showing shows it;
  clicking it again goes back.
- `if (id === 'spells') {`: Spells is a "popover" action: it closes the settings menu and opens the
  spells menu, or closes it if it's open. Like Settings, it never reaches the main process itself;
  the spells in the menu do (see `SpellsMenu` in [the components part](7-renderer-components.md)).
- `if (id === 'settings') {`: Settings is a "popover" action too: it opens UI inside the panel and
  never reaches the main process.
- `setSettingsOpen(!settingsOpen)`: setting state doesn't change the variable in this run of the
  function. `settingsOpen` still holds the value from before the toggle, so the next line's
  `if (!settingsOpen)` means "the menu is being opened now".
- `setSettings(await window.assist.settings.get())`: as the comment says, refreshes the settings as
  the menu opens, because Start with Windows can also be changed in Windows Settings.
- `window.assist.invokeAction(id)`: after the page, `spells` and `settings` branches return,
  TypeScript knows `id` is `screenshot`, `screensaver` or `close`, which is exactly the
  `CommandActionId` type `invokeAction` accepts. The main process runs the matching handler from
  src/main/actions.ts.
- `if (result.message) showToast(result.message, result.ok ? 'info' : 'error')`: for example
  "Screenshot saved", or "Couldn't take a screenshot" in red. Close and the screen saver return no
  message when they work (the screen saver closes the panel as the screens whiten, and Close as
  she vanishes, before the app quits).
- There's no change of page after a screenshot: the panel comes back showing whatever it showed
  before (the Mail page, say). The view isn't reset either, because taking a screenshot moves the
  mode through `capturing`, not `collapsed` (see the mode effect above).

#### `changeDraft`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.changeDraft -->

[`src/renderer/src/views/PanelView.tsx`, lines 175–178](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L175-L178)

```tsx
function changeDraft(next: string) {
  setDraft(next)
  window.assist.notes.setText(next)
}
```

<!-- /code -->

Runs on every keystroke in the text box. It updates the box, then sends the text to the main
process (`notes.setText`, which doesn't wait for a reply). There, `NotesStore.setText` keeps it and
writes notes.json about half a second after typing stops, so an unsent question survives a
restart (see [Drafts and screenshots](5-drafts-and-screenshots.md)).

#### `send`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.send -->

[`src/renderer/src/views/PanelView.tsx`, lines 180–193](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L180-L193)

```tsx
async function send() {
  if (!canSend) return
  setAsking(true)
  const result = await window.assist.claudeDesktop.ask(draft).finally(() => setAsking(false))
  if (result.ok) setClaudeMissing(false)
  else if (result.reason === 'not-installed') setClaudeMissing(true)
  if (result.ok) {
    // The panel has closed and Claude Desktop has opened with the question filled in.
    setDraft(result.notes.text)
    setAttachments(result.notes.attachments)
  } else if (result.reason !== 'empty') {
    showToast(ASK_ERRORS[result.reason], 'error')
  }
}
```

<!-- /code -->

Hands the draft to Claude Desktop (see [Claude Desktop](8-claude-desktop.md)). When it works, the
main process has opened Claude Desktop with the question filled in, copied any screenshots for
pasting, closed the panel and emptied the draft. Sending the question in Claude (with "Send in
Claude automatically" on) carries on in the main process; the panel isn't told how it went.

- `if (!canSend) return`: a second guard; `ChatBox` checks too.
- `setAsking(true)`: makes `canSend` false, so Enter and the Ask button do nothing until the
  answer comes back.
- `window.assist.claudeDesktop.ask(draft)`: only the text is passed; the main process takes the
  screenshots from its own copy of the draft.
- `.finally(() => setAsking(false))`: runs whether the request succeeded or failed, so `asking`
  can't get stuck on.
- `if (result.ok) setClaudeMissing(false)`, `else if (result.reason === 'not-installed')`: a
  question that got through hides the Download banner, and `not-installed` shows it. Other
  failures (too long, say) say nothing about whether Claude Desktop is installed, so they leave
  the banner as it was.
- `setDraft(result.notes.text)`: as the comment says, the panel has closed and Claude Desktop has
  opened with the question filled in. The draft comes back empty, and the box and the chips adopt
  it, ready for the next question.
- `else if (result.reason !== 'empty')`: any other failure shows its message from
  [`ASK_ERRORS`](#ask_errors) as a red toast. Once `empty` is ruled out, TypeScript knows
  `result.reason` is one of `ASK_ERRORS`'s keys.

#### `askAbout`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.askAbout -->

[`src/renderer/src/views/PanelView.tsx`, lines 195–199](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L195-L199)

```tsx
/** A question about an email, into the text box (after anything already there), to ask Claude. */
function askAbout(question: string) {
  changeDraft(addToDraft(draft, question))
  setView('ask')
}
```

<!-- /code -->

As its comment says, **Ask Claude about it** on an email in the Mail page: the question about it
(`questionAbout()` in `MailPage`, which writes it with the email's text) goes into the text box,
and the card switches to the text box, where the user can add to it and ask. Nothing is sent by
itself.

- `addToDraft(draft, question)`: if the box already has something in it, the question goes after
  it, with a blank line between; otherwise it's the whole draft. If the two together would be too
  long to hand to Claude Desktop, the question is cut short to fit, never what was already there
  (`src/shared/claudeDesktop.ts`, see
  [Shared code](1-shared-and-preload.md#srcsharedclaudedesktopts-where-to-get-claude-desktop-and-how-long-a-question-can-be)).
  It goes through `changeDraft`, so the main process saves it like anything typed.
- `setView('ask')`: shows the text box. A panel that starts on the Google apps also gets here,
  since the text box is one of the views whatever the start page.

#### `toggleFavorite`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.toggleFavorite -->

[`src/renderer/src/views/PanelView.tsx`, lines 201–203](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L201-L203)

```tsx
async function toggleFavorite(id: GoogleAppId, favorite: boolean) {
  setSettings(await window.assist.settings.setFavoriteApp(id, favorite))
}
```

<!-- /code -->

A star click on the Google apps page. The main process saves the change with the other settings
and returns them; adopting them updates `settings.favoriteApps`, and the page re-orders itself with
the starred apps first.

#### `attachLatest`, `removeAttachment`, `openAttachment`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.attachLatest,removeAttachment,openAttachment -->

[`src/renderer/src/views/PanelView.tsx`, lines 205–221](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L205-L221)

```tsx
async function attachLatest() {
  const result = await window.assist.notes.attachLatestScreenshot()
  if (result.ok) setAttachments(result.notes.attachments)
  else if (result.reason === 'no-screenshots') {
    showToast('No screenshots yet. Take one with the camera button.', 'error')
  } else showToast('No more screenshots to attach', 'error')
}

async function removeAttachment(attachment: Attachment) {
  const notes = await window.assist.notes.removeAttachment(attachment.id)
  setAttachments(notes.attachments)
}

async function openAttachment(attachment: Attachment) {
  const opened = await window.assist.screenshots.open(attachment.path)
  if (!opened) showToast("That screenshot can't be found", 'error')
}
```

<!-- /code -->

The screenshot chips on the draft. Each asks the main process, which owns the draft, and shows the
result.

- `window.assist.notes.attachLatestScreenshot()`: the main process adds the newest screenshot
  that isn't attached yet, so each click goes one further back.
- `'no-screenshots'`: there are none at all, so the toast says how to take one.
- `else showToast('No more screenshots to attach', 'error')`: the only other failure, `no-more`:
  every screenshot is already attached. Both are shown in red, as errors.
- `window.assist.notes.removeAttachment(attachment.id)`: returns the updated draft, whose
  attachment list the panel adopts.
- `window.assist.screenshots.open(attachment.path)`: opens the file in the default image viewer;
  `false` means the file is gone.

#### `signOutOfGoogle`, `signInToGoogle`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.signOutOfGoogle,signInToGoogle -->

[`src/renderer/src/views/PanelView.tsx`, lines 223–233](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L223-L233)

```tsx
async function signOutOfGoogle() {
  setSettingsOpen(false)
  await window.assist.google.signOut()
  showToast('Signed out of Google')
}

function signInToGoogle() {
  setSettingsOpen(false)
  setView('mail')
  void window.assist.google.signIn()
}
```

<!-- /code -->

The settings menu's Google rows. Both close the menu first.

- `await window.assist.google.signOut()`: the main process forgets the saved sign-in (see
  [Google sign-in and Mail](3-google.md)). The new `signed-out` state, and the inbox emptied with
  it, arrive through `onGoogleState` and `onMailFeed`; the toast says it's done.
- `setView('mail')`: **Sign in with Google** shows the Mail page, where the sign-in's progress
  shows ("Finish signing in in your browser…", with Cancel) and, once it's done, the inbox.
- `void window.assist.google.signIn()`: the main process opens Google's sign-in in the browser and
  returns at once. Progress arrives as `GoogleState` changes (`signing-in`, then `signed-in`), and
  the main process reopens the panel when it's done.

#### `clearText`, `uninstall`, `toggleAutoSend`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.clearText,uninstall,toggleAutoSend -->

[`src/renderer/src/views/PanelView.tsx`, lines 235–252](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L235-L252)

```tsx
async function clearText() {
  const notes = await window.assist.notes.clear()
  setDraft(notes.text)
  setAttachments(notes.attachments)
  setSettingsOpen(false)
  showToast('Text box cleared')
}

async function uninstall() {
  setSettingsOpen(false)
  const result = await window.assist.uninstall()
  // On success the uninstaller has started and the app is quitting.
  if (!result.ok) showToast(UNINSTALL_ERRORS[result.reason], 'error')
}

async function toggleAutoSend() {
  setSettings(await window.assist.settings.setAutoSend(!settings.autoSend))
}
```

<!-- /code -->

More of the settings menu's actions.

- `const notes = await window.assist.notes.clear()`: Clear text box. The main process empties the
  draft and its screenshots and returns it; the box and the chips adopt it, the menu closes, and a
  toast says it's done.
- `const result = await window.assist.uninstall()`: starts the uninstaller (see
  `src/main/uninstall.ts` in [Main process: startup, IPC and app plumbing](2-main-startup.md)).
  As the comment says, if it worked, the app is already quitting; otherwise the toast from
  `UNINSTALL_ERRORS` says what to do instead.
- `setSettings(await window.assist.settings.setAutoSend(!settings.autoSend))`: flips "Send in
  Claude automatically" and shows the settings the main process returns. The menu stays open, as
  for the other switches.

#### `closeMenusOnOutsideClick`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.closeMenusOnOutsideClick -->

[`src/renderer/src/views/PanelView.tsx`, lines 254–263](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L254-L263)

```tsx
// Clicking anywhere else in the panel closes the settings menu, or the spells menu.
function closeMenusOnOutsideClick(event: PointerEvent) {
  if (!(event.target instanceof Element)) return
  if (settingsOpen && !event.target.closest('[data-settings-menu], [data-action="settings"]')) {
    setSettingsOpen(false)
  }
  if (spellsOpen && !event.target.closest('[data-spells-menu], [data-action="spells"]')) {
    setSpellsOpen(false)
  }
}
```

<!-- /code -->

As the comment says, closes the settings menu, or the spells menu, when you press anywhere else in
the panel. The page only receives the press where the window takes the mouse, so "elsewhere" means
the card, another icon or the other menu. Clicking outside the panel altogether takes focus away
from the window, the main process closes the panel (`BubbleController.panelBlurred`), and the mode
effect above closes the menus.

- `event: PointerEvent`: React's own event type, imported from `react`, not the browser's.
- `!(event.target instanceof Element)`: `target` is typed as a general `EventTarget`; this check
  lets TypeScript allow `closest`.
- `closest('[data-settings-menu], [data-action="settings"]')`: with the settings menu open, presses
  inside the menu or on the gear don't count. Without the gear exception, pressing the gear would
  close the menu on the way down and its click would open it again straight away.
- `closest('[data-spells-menu], [data-action="spells"]')`: the same for the spells menu and the
  wand.

#### `toggleTheme`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.toggleTheme -->

[`src/renderer/src/views/PanelView.tsx`, lines 265–267](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L265-L267)

```tsx
async function toggleTheme() {
  setSettings(await window.assist.settings.setTheme(settings.theme === 'dark' ? 'light' : 'dark'))
}
```

<!-- /code -->

The settings menu's Light mode switch. It asks the main process for the other mode
(`settings.setTheme()`), which switches every window at once (see `SettingsService.setTheme()` in
[Main process: startup, IPC and app plumbing](2-main-startup.md)), and keeps the settings it
returns, so the switch shows the new mode. The menu stays open, as for the other switches.

#### `banner`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.banner -->

[`src/renderer/src/views/PanelView.tsx`, lines 269–283](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L269-L283)

```tsx
const banner = claudeMissing ? (
  <Banner
    action={
      <button
        type="button"
        onClick={() => void window.assist.openExternal(CLAUDE_DOWNLOAD_PAGE)}
        className="shrink-0 rounded-md px-1.5 py-0.5 font-medium text-accent hover:bg-zinc-100 dark:text-accent-soft dark:hover:bg-zinc-800"
      >
        Download
      </button>
    }
  >
    Claude Desktop isn't installed on this PC, and {branding.appName} opens your questions in it.
  </Banner>
) : null
```

<!-- /code -->

The banner above the text box when Claude Desktop isn't installed (found when the panel opened, or
when asking), or `null`. `ChatBox` shows it above the text box, not over the other pages; it's the
only banner the panel has. It goes away the next time the panel opens and finds Claude Desktop, or
when a question is handed over successfully.

- `window.assist.openExternal(CLAUDE_DOWNLOAD_PAGE)`: the **Download** button opens Claude's
  download page in the browser (see `src/shared/claudeDesktop.ts` in
  [Shared code and the preload bridge](1-shared-and-preload.md)). `shrink-0` stops the long
  message squeezing the button.
- `{branding.appName}`: the tenant's app name, so the message reads "…and Desktop Wizard opens
  your questions in it."

#### `scale`, `layout`, `settingsIndex`, `spellsIndex`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.scale,layout,settingsIndex,spellsIndex -->

[`src/renderer/src/views/PanelView.tsx`, lines 285–289](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L285-L289)

```tsx
// Everything sits further out the bigger she is (see panelLayout).
const scale = state.size.scale

const layout = panelLayout(scale)

const settingsIndex = branding.actions.indexOf('settings')

const spellsIndex = branding.actions.indexOf('spells')
```

<!-- /code -->

- `scale`, `layout`: as the comment says, everything sits further out the bigger she is.
  `state.size.scale` is her size (1 usually), kept live by `useAssistState`, and `panelLayout()`
  (src/shared/geometry.ts) turns it into where each piece sits, measured from the bubble's corner
  of the window: the card beside her and the action stack above her, both past her box and its
  padding, which grow with her. At her usual size the card starts 100 px across and the stack 100
  px up; at twice her size, 188 px. The main process sizes the panel window from the same
  function, so everything fits.
- `settingsIndex`, `spellsIndex`: where the gear and the wand are in the tenant's list of icons
  (`actions` in tenant.json), counting from the bubble. Each is `-1` if the tenant doesn't show
  that icon, and then its menu is never drawn.

#### `page`

<!-- code: apps/desktop/src/renderer/src/views/PanelView.tsx#Panel.page -->

[`src/renderer/src/views/PanelView.tsx`, lines 291–307](../../apps/desktop/src/renderer/src/views/PanelView.tsx#L291-L307)

```tsx
const page =
  view === 'apps' ? (
    <GoogleAppsPage
      open={open}
      google={google}
      favorites={settings.favoriteApps}
      onToggleFavorite={(id, favorite) => void toggleFavorite(id, favorite)}
    />
  ) : view === 'mail' ? (
    <MailPage
      open={open}
      google={google}
      feed={mail}
      appName={branding.appName}
      onAsk={askAbout}
    />
  ) : null
```

<!-- /code -->

What the card shows in place of the text box, worked out on every render: a `GoogleAppsPage` for
`apps`, a `MailPage` for `mail`, or `null` for the text box (see
[the components part](7-renderer-components.md) for both pages).

- `open={open}`: both pages put the focus in their search box as the panel opens (the Google apps
  page only when it has enough apps to need one), and the Mail page asks the main process for the
  inbox each time the panel opens on it.
- `google={google}`: the sign-in, so the Google apps open in the signed-in account (or offer to sign
  in), and the Mail page shows the inbox, or what's needed first.
- `favorites={settings.favoriteApps}`, `onToggleFavorite={...}`: the starred apps, from the panel's
  own copy of the settings, and what a star click does (`toggleFavorite`, above).
- `feed={mail}`: the inbox, kept up to date by the effect above.
- `appName={branding.appName}`: for the Mail page's sign-in message ("Desktop Wizard only ever
  reads your mail…").
- `onAsk={askAbout}`: what **Ask Claude about it** does (`askAbout`, above).
