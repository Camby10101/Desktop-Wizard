import { createServer } from 'node:net'
import { describe, expect, it } from 'vitest'
import {
  listenForRedirect,
  SignInCancelledError,
  SignInTimeoutError,
} from '../src/main/google/loopback'

/** A port nothing is listening on. */
function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address()
      probe.close(() => resolve(typeof address === 'object' && address ? address.port : 0))
    })
  })
}

describe('listenForRedirect', () => {
  it('listens on a port the system picks, at the root path', async () => {
    const listener = await listenForRedirect()
    expect(listener.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    expect(Number(new URL(listener.redirectUri).port)).toBeGreaterThan(0)
    listener.close()
  })

  it('catches the browser coming back, answers it, then stops listening', async () => {
    const listener = await listenForRedirect()
    const page = await fetch(`${listener.redirectUri}/?code=abc&state=xyz`)
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('signed in')
    expect(await listener.result).toBe(`${listener.redirectUri}/?code=abc&state=xyz`)

    await expect(fetch(listener.redirectUri)).rejects.toThrow() // closed
  })

  it('listens on the port it is given', async () => {
    const port = await freePort()
    const listener = await listenForRedirect({ port })
    expect(listener.redirectUri).toBe(`http://127.0.0.1:${port}`)
    listener.close()
  })

  it('ignores other paths, and requests without an answer', async () => {
    const listener = await listenForRedirect()
    expect((await fetch(`${listener.redirectUri}/favicon.ico`)).status).toBe(404)
    expect((await fetch(`${listener.redirectUri}/`)).status).toBe(404)
    expect((await fetch(`${listener.redirectUri}/other?code=abc`)).status).toBe(404)
    listener.close()
  })

  it('shows the error the sign-in page sent back, safely', async () => {
    const listener = await listenForRedirect()
    const page = await fetch(
      `${listener.redirectUri}/?error=access_denied&error_description=${encodeURIComponent('<b>No</b>')}`,
    )
    const html = await page.text()
    expect(html).toContain('&#60;b&#62;No&#60;/b&#62;')
    expect(html).not.toContain('<b>No</b>')
    // The app still gets the URL, to say what went wrong.
    expect(await listener.result).toContain('error=access_denied')
  })

  it('rejects when cancelled', async () => {
    const listener = await listenForRedirect()
    listener.close()
    await expect(listener.result).rejects.toBeInstanceOf(SignInCancelledError)
  })

  it('gives up after the timeout', async () => {
    const listener = await listenForRedirect({ timeoutMs: 20 })
    await expect(listener.result).rejects.toBeInstanceOf(SignInTimeoutError)
  })

  it('explains when the port is taken', async () => {
    const port = await freePort()
    const first = await listenForRedirect({ port })
    await expect(listenForRedirect({ port })).rejects.toThrow(/in use/)
    first.close()
  })
})
