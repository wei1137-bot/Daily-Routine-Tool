import { describe, expect, it } from 'vitest'
import { mostRecentActivity, refreshDue } from './refresh-schedule'

describe('automatic refresh scheduling', () => {
  it('uses a newer manual success instead of an older automatic attempt', () => {
    const automaticAttempt = '2026-10-04T17:00:00.000Z'
    const manualSuccess = '2026-10-05T12:55:52.000Z'
    const now = Date.parse('2026-10-05T17:00:00.000Z')

    expect(mostRecentActivity(automaticAttempt, manualSuccess)).toBe(manualSuccess)
    expect(refreshDue([automaticAttempt, manualSuccess], now)).toBe(false)
  })

  it('refreshes after 24 hours from the most recent activity', () => {
    const reference = '2026-10-05T12:55:52.000Z'
    expect(refreshDue([reference], Date.parse('2026-10-06T12:55:51.000Z'))).toBe(false)
    expect(refreshDue([reference], Date.parse('2026-10-06T12:55:52.000Z'))).toBe(true)
  })
})
