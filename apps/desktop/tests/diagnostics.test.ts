import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLog, describe as describeDetail } from '../src/main/log'

describe('log', () => {
  let dir: string
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'desktop-assist-log-'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(dir, { recursive: true, force: true })
  })

  it('describes errors with their status, request ID and body', () => {
    const error = Object.assign(new Error('Token exchange failed'), {
      status: 401,
      requestID: 'req_1',
      body: 'Authentication failed',
    })
    expect(describeDetail(error)).toContain('"status":401')
    expect(describeDetail(error)).toContain('"requestId":"req_1"')
    expect(describeDetail(error)).toContain('Authentication failed')
  })

  it('appends lines to the file, creating its folder', async () => {
    const file = join(dir, 'logs', 'app.log')
    const log = createLog(file)
    log('first')
    log('second:', { a: 1 })
    const text = await readFile(file, 'utf8')
    expect(text).toMatch(/first\n.*second: \{"a":1\}\n$/)
  })

  it('starts a new file once the log gets large', async () => {
    const file = join(dir, 'app.log')
    await writeFile(file, 'x'.repeat(1_000_001))
    createLog(file)('fresh')
    expect(await readFile(file, 'utf8')).toMatch(/fresh\n$/)
    expect((await readFile(`${file}.old`, 'utf8')).length).toBe(1_000_001)
  })
})
