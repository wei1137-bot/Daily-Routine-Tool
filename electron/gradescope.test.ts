import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CredentialStore } from './credential-store'

const browser = vi.hoisted(() => ({
  authenticated: false,
  rejectLogin: false,
  offline: false,
  submissions: 0,
  windows: [] as Array<{ closed: boolean }>,
  flushStorageData: vi.fn(async () => undefined),
  clearStorageData: vi.fn(async () => { browser.authenticated = false }),
  clearCache: vi.fn(async () => undefined)
}))

vi.mock('electron', () => ({
  session: { fromPartition: vi.fn(() => browser) },
  BrowserWindow: class {
    closed = false
    url = ''
    constructor() { browser.windows.push(this) }
    isDestroyed() { return this.closed }
    close() { this.closed = true }
    async loadURL(url: string) {
      if (browser.offline) throw new Error('net::ERR_INTERNET_DISCONNECTED')
      this.url = url.endsWith('/account') && !browser.authenticated
        ? 'https://www.gradescope.com/login' : url
    }
    webContents = {
      isDestroyed: () => this.closed,
      getURL: () => this.url,
      setWindowOpenHandler: vi.fn(),
      executeJavaScript: async (script: string) => {
        if (script.includes("location.pathname === '/account'")) {
          return browser.authenticated && this.url.endsWith('/account')
        }
        if (script.includes('form.requestSubmit()')) {
          browser.submissions++
          if (browser.rejectLogin) return false
          browser.authenticated = true
          this.url = 'https://www.gradescope.com/account'
          return true
        }
        if (script.includes('.courseList--term')) return []
        throw new Error('Unexpected browser script')
      }
    }
  }
}))

import { GradescopeService } from './gradescope'

describe('Gradescope session renewal', () => {
  let directory: string
  let credentials: CredentialStore
  let service: GradescopeService

  beforeEach(() => {
    browser.authenticated = false
    browser.rejectLogin = false
    browser.offline = false
    browser.submissions = 0
    browser.windows = []
    vi.clearAllMocks()
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'gradescope-session-test-'))
    credentials = {
      load: vi.fn(() => ({ email: 'student@example.edu', password: 'test-secret' })),
      status: vi.fn(() => ({ enabled: true, encryptionAvailable: true, emailHint: 'st***@example.edu' }))
    } as unknown as CredentialStore
    service = new GradescopeService(path.join(directory, 'gradescope.log'), credentials)
  })

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true })
  })

  it('renews an expired session during a status check without a manual sync', async () => {
    expect(await service.getStatus()).toMatchObject({ connected: true })
    expect(browser.submissions).toBe(1)
    expect(browser.flushStorageData).toHaveBeenCalled()
    expect(browser.windows.every((win) => win.closed)).toBe(true)
    expect(fs.readFileSync(service.logPath, 'utf8')).not.toContain('test-secret')
  })

  it('keeps a valid session without submitting another login form', async () => {
    browser.authenticated = true
    expect(await service.getStatus()).toMatchObject({ connected: true })
    expect(credentials.load).not.toHaveBeenCalled()
    expect(browser.submissions).toBe(0)
  })

  it('shares session renewal between concurrent status checks and a sync', async () => {
    const [first, payload, second] = await Promise.all([
      service.getStatus(), service.sync('UTC'), service.getStatus()
    ])
    expect(first.connected).toBe(true)
    expect(second.connected).toBe(true)
    expect(payload.courses).toEqual([])
    expect(browser.submissions).toBe(1)
    expect(browser.windows.every((win) => win.closed)).toBe(true)
  })

  it('leaves an explicitly disconnected session logged out even with saved credentials', async () => {
    await service.getStatus()
    expect(await service.disconnect()).toMatchObject({ connected: false })
    expect(await service.getStatus(false)).toMatchObject({ connected: false })
    expect(browser.submissions).toBe(1)
    expect(browser.authenticated).toBe(false)
    expect(browser.clearStorageData).toHaveBeenCalledOnce()
  })

  it('supports reconnecting with an explicit refresh after disconnect', async () => {
    await service.disconnect()
    await service.sync('UTC')
    expect(browser.authenticated).toBe(true)
    expect(browser.submissions).toBe(1)
  })

  it('reports missing credentials without pretending the session is connected', async () => {
    vi.mocked(credentials.load).mockReturnValue(null)
    expect(await service.getStatus()).toMatchObject({ connected: false })
    expect(browser.submissions).toBe(0)
  })

  it('preserves saved credentials when renewal fails', async () => {
    browser.rejectLogin = true
    expect(await service.getStatus()).toMatchObject({ connected: false })
    expect(credentials.load()).not.toBeNull()
    expect(browser.windows.every((win) => win.closed)).toBe(true)
  })

  it('releases the queue and hidden window after a failed sync so a later check can recover', async () => {
    browser.offline = true
    await expect(service.sync('UTC')).rejects.toThrow('net::ERR_INTERNET_DISCONNECTED')
    expect(await service.getStatus()).toMatchObject({ connected: false, message: expect.stringContaining('网络') })
    browser.offline = false
    expect(await service.getStatus()).toMatchObject({ connected: true })
    expect(browser.windows.every((win) => win.closed)).toBe(true)
  })
})
