import { createHash } from 'node:crypto'

export const AI_SYLLABUS_FIELDS = ['rawSummary', 'officeHours', 'attendancePolicy', 'latePolicy'] as const
export type AiSyllabusFieldKey = typeof AI_SYLLABUS_FIELDS[number]
export interface AiSyllabusSource { quote: string; translationZh: string; page: number | null }
export interface AiSyllabusField { summaryZh: string; sources: AiSyllabusSource[] }
export interface AiSyllabusAnalysis {
  fields: Record<AiSyllabusFieldKey, AiSyllabusField>
  documentTranslationZh?: string
  updatedAt?: string
}

export function syllabusFingerprint(text: string) {
  return createHash('sha256').update(text).digest('hex')
}

export function validateSyllabusAnalysis(value: unknown, original: string): AiSyllabusAnalysis {
  if (!original.trim()) throw new Error('没有可供分析的 syllabus 英文原文。')
  if (!value || typeof value !== 'object') throw new Error('Syllabus 分析格式无效。')
  const input = value as Record<string, unknown>
  const fields = input.fields as Record<string, unknown> | undefined
  const normalizedOriginal = original.replace(/\s+/g, ' ').trim()
  const result = {} as AiSyllabusAnalysis['fields']
  for (const key of AI_SYLLABUS_FIELDS) {
    const field = fields?.[key] as Record<string, unknown> | undefined
    if (!field || typeof field.summaryZh !== 'string' || field.summaryZh.length > 8000 || !Array.isArray(field.sources)) {
      throw new Error(`Syllabus 分析字段无效：${key}`)
    }
    if (field.sources.length > 30) throw new Error('单个字段引用片段过多。')
    const sources = field.sources.map((value) => {
      const source = value as Record<string, unknown>
      if (!source || typeof source.quote !== 'string' || !source.quote.trim()
        || !normalizedOriginal.includes(source.quote.replace(/\s+/g, ' ').trim())) {
        throw new Error(`英文依据无法在 syllabus 原文中找到：${key}`)
      }
      if (typeof source.translationZh !== 'string' || !source.translationZh.trim() || source.translationZh.length > 20000) {
        throw new Error('引用片段缺少有效的中文译文。')
      }
      const page = source.page === null || source.page === undefined ? null : source.page
      if (page !== null && (typeof page !== 'number' || !Number.isInteger(page) || page < 1)) throw new Error('原文页码无效。')
      return { quote:source.quote, translationZh:source.translationZh, page }
    })
    // "Not specified" may have no quotation; a substantive finding needs evidence.
    if (!sources.length && field.summaryZh.trim() && !/未(?:提及|说明|找到|提供)|无法确定|not (?:specified|found)/i.test(field.summaryZh)) {
      throw new Error(`分析结论缺少英文依据：${key}`)
    }
    result[key] = { summaryZh:field.summaryZh, sources }
  }
  const translation = input.documentTranslationZh
  if (translation !== undefined && (typeof translation !== 'string' || translation.length > 200000)) {
    throw new Error('完整中文译文格式无效或过长。')
  }
  return { fields:result, ...(typeof translation === 'string' ? { documentTranslationZh:translation } : {}), updatedAt:new Date().toISOString() }
}
