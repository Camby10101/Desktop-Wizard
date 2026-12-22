// Vite's additions to TypeScript for the main process, e.g. import.meta.glob and `?asset` imports.
/// <reference types="vite/client" />
/// <reference types="electron-vite/node" />

/**
 * The edition's Google client from tenants/<TENANT>/google.local.json (kept out of git), or null
 * without one. Put in by electron.vite.config.ts at build time.
 */
declare const __LOCAL_GOOGLE_CLIENT__: unknown
