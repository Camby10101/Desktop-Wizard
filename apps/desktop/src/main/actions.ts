import type { CommandActionId } from '@shared/actions'
import type { ActionResult } from '@shared/types'
import type { BubbleController } from './bubble/BubbleController'
import type { ScreenshotService } from './screenshots/ScreenshotService'

export type ActionHandlers = Record<CommandActionId, () => Promise<ActionResult>>

/** Main-process handlers for the `command` actions in the registry (src/shared/actions.ts). */
export function createActionHandlers(deps: {
  controller: BubbleController
  screenshots: ScreenshotService
  /** Starts the screen saver (main/screenSaver.ts). */
  startScreenSaver: () => void
  quit: () => void
}): ActionHandlers {
  return {
    async screenshot() {
      try {
        await deps.controller.whileHidden(() => deps.screenshots.capture())
        return { ok: true, message: 'Screenshot saved' }
      } catch (error) {
        console.error('Screenshot failed', error)
        return { ok: false, message: "Couldn't take a screenshot" }
      }
    },
    async screensaver() {
      deps.controller.collapse()
      deps.startScreenSaver()
      return { ok: true }
    },
    async close() {
      // She vanishes into white motes first, then the app quits.
      deps.controller.farewell(deps.quit)
      return { ok: true }
    },
  }
}
