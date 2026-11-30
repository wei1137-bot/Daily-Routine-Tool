import { describe, expect, it } from 'vitest'
import { readableIpcError } from './ipcError'

describe('readableIpcError', () => {
  it('removes Electron remote invocation noise from an integration error', () => {
    expect(readableIpcError(new Error(
      "Error invoking remote method 'brightspace:sync': Error: Brightspace 登录已过期，请重新连接。"
    ))).toBe('Brightspace 登录已过期，请重新连接。')
  })

  it('keeps an ordinary error message unchanged', () => {
    expect(readableIpcError(new Error('网络连接失败'))).toBe('网络连接失败')
  })
})
