import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import { IPC, type AssistApi } from '@shared/ipc'

function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload)
  ipcRenderer.on(channel, listener)
  return () => {
    ipcRenderer.removeListener(channel, listener)
  }
}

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

contextBridge.exposeInMainWorld('assist', api)
