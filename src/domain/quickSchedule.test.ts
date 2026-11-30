import { describe, expect, it } from 'vitest'
import { DateTime } from 'luxon'
import { parseQuickSchedule } from './quickSchedule'

const tuesday = DateTime.fromISO('2026-11-17T10:00', { zone: 'Asia/Shanghai' })
describe('quick schedule calendar dates', () => {
  it.each([
    ['周三洗衣服', '2026-11-18', '洗衣服', null],
    ['星期天去超市', '2026-11-22', '去超市', null],
    ['下周一交材料', '2026-11-23', '交材料', null],
    ['这周三做 xx 事', '2026-11-18', '做 xx 事', null],
    ['下下周日整理房间', '2026-12-06', '整理房间', null],
    ['明天买牛奶', '2026-11-18', '买牛奶', null],
    ['后天取快递', '2026-11-19', '取快递', null],
    ['11月20日看展', '2026-11-20', '看展', null],
    ['2027年1月2日回家', '2027-01-02', '回家', null],
    ['2026-12-01 看牙', '2026-12-01', '看牙', null],
    ['12/1 看牙', '2026-12-01', '看牙', null],
    ['明天下午三点半见 Alex', '2026-11-18', '见 Alex', '15:30'],
    ['周三 14:30 开会', '2026-11-18', '开会', '14:30'],
    ['周三晚上八点十五分跑步', '2026-11-18', '跑步', '20:15'],
    ['帮我记一下，周三洗衣服。', '2026-11-18', '洗衣服', null],
    ['整理书桌', null, '整理书桌', null],
  ])('parses %s', (input, date, title, time) => {
    expect(parseQuickSchedule(input, tuesday)).toMatchObject({ date, title, time, rawText: input })
    expect(parseQuickSchedule(input, tuesday).error).toBeUndefined()
  })
  it('keeps bare Wednesday in this week even after Wednesday', () => {
    expect(parseQuickSchedule('周三洗衣服', tuesday.plus({ days: 4 })).date).toBe('2026-11-18')
  })
  it('uses the local week across month/year boundaries and time zones', () => {
    const now = DateTime.fromISO('2027-01-03T23:30', { zone: 'America/Los_Angeles' })
    expect(parseQuickSchedule('周一洗衣服', now).date).toBe('2026-12-28')
    expect(parseQuickSchedule('明天洗衣服', now).date).toBe('2027-01-04')
  })
  it.each(['2月30日出发', '周三25:00开会', '明天三点六十分出发', '下个月去旅行', '周三', '周三洗衣服，周五买菜', '每天读书', '下午三点见面', '2027年整理相册'])('requires clarification for %s', (input) => {
    expect(parseQuickSchedule(input, tuesday).error).toBeTruthy()
  })
})
