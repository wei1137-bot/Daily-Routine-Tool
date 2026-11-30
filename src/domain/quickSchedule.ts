import { DateTime } from 'luxon'

export interface ScheduleDraft {
  title: string; date: string | null; time: string | null; rawText: string
  error?: string
}

// Calendar dates deliberately stay as yyyy-MM-dd, never midnight UTC timestamps.
export function parseQuickSchedule(input: string, now: DateTime = DateTime.local()): ScheduleDraft {
  const rawText = input.trim()
  let title = rawText.replace(/^(?:请)?(?:帮我|给我)?(?:记一下|记得|记下|记录一下|安排一下)[，,：:\s]*/, '')
  let date: DateTime | undefined
  let dateToken = ''
  let error: string | undefined
  const explicit = title.match(/(?<!\d)(?:(\d{4})[-年/])?(\d{1,2})[-月/](\d{1,2})(?:日|号)?(?!\d)/)
  const weekday = title.match(/(下下|上上|本|这|下|上)?(?:个)?(?:周|星期|礼拜)([一二三四五六日天1-7])/)
  const relative = title.match(/大后天|大前天|今天|明天|后天|昨天|前天/)
  if (explicit) {
    dateToken = explicit[0]
    date = DateTime.fromObject({ year: Number(explicit[1] ?? now.year), month: Number(explicit[2]), day: Number(explicit[3]) }, { zone: now.zone })
  } else if (weekday) {
    dateToken = weekday[0]
    const day = '一二三四五六日'.indexOf(weekday[2]) + 1 || (weekday[2] === '天' ? 7 : Number(weekday[2]))
    const weeks = ({ 下下: 2, 下: 1, 上: -1, 上上: -2 } as Record<string, number>)[weekday[1]] ?? 0
    date = now.startOf('week').plus({ weeks, days: day - 1 })
  } else if (relative) {
    dateToken = relative[0]
    date = now.startOf('day').plus({ days: ({ 今天: 0, 明天: 1, 后天: 2, 大后天: 3, 昨天: -1, 前天: -2, 大前天: -3 } as Record<string, number>)[dateToken] })
  }
  if (date && !date.isValid) error = '这个日期不存在，请修改后再保存。'
  if (dateToken) title = title.replace(dateToken, ' ')

  let time: string | null = null
  const clock = title.match(/(?:(凌晨|早上|上午|中午|下午|晚上)\s*)?([零〇一二两三四五六七八九十\d]{1,3})(?:[：:](\d{2})|点(?:(半|一刻|三刻)|([零〇一二两三四五六七八九十\d]{1,3})分?)?)/)
  if (clock) {
    let hour = chineseNumber(clock[2])
    const minute = clock[3] ? Number(clock[3]) : clock[4] ? ({ 半: 30, 一刻: 15, 三刻: 45 } as Record<string, number>)[clock[4]] : clock[5] ? chineseNumber(clock[5]) : 0
    if (['下午', '晚上'].includes(clock[1]) && hour < 12) hour += 12
    if (clock[1] === '中午' && hour < 11) hour += 12
    if (clock[1] === '凌晨' && hour === 12) hour = 0
    if (hour > 23 || minute > 59 || hour < 0 || minute < 0) error = '这个时间无效，请修改后再保存。'
    else time = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
    title = title.replace(clock[0], ' ')
    if (!dateToken) error = '写了时间，还需要一个日期，例如“今天下午三点”。'
  }
  // Don't silently strip a second date or guess unsupported relative expressions.
  if (/(?:周|星期|礼拜)[一二三四五六日天1-7]|今天|明天|后天|昨天|前天|\d{1,2}月\d{1,2}|\d{1,2}[/-]\d{1,2}|\d{4}年|下个月|下月|月底|月末|周末|这周|本周|下周|每天|每周|每月/.test(title)) {
    error = '日期还不明确，请用“周三”“明天”或“11月20日”；多件事请分行记录。'
  }
  title = title.replace(/^[\s，,。；;：:、]+|[\s，,。；;：:、]+$/g, '').replace(/\s+/g, ' ')
  if (!title) error = '再写一下要做什么。'
  return { title, date: date?.isValid ? date.toISODate() : null, time, rawText, ...(error ? { error } : {}) }
}

function chineseNumber(value: string) {
  if (/^\d+$/.test(value)) return Number(value)
  const digits = '零一二三四五六七八九'
  const text = value.replace(/两/g, '二').replace(/〇/g, '零')
  if (text.includes('十')) {
    const [tens, ones] = text.split('十')
    return (tens ? digits.indexOf(tens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0)
  }
  return digits.indexOf(text)
}
