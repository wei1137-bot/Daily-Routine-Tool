import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseService } from './database'
import { AssistantTools, isSummaryTranslationRequest } from './assistant-tools'
import { syllabusFingerprint } from './syllabus-ai'

let root:string, db:DatabaseService, tools:AssistantTools
const original='Attendance is optional. Late work loses 10% per day.'
const analysis=() => ({ fields:{
  rawSummary:{ summaryZh:'未说明', sources:[] }, officeHours:{ summaryZh:'未说明', sources:[] },
  attendancePolicy:{ summaryZh:'出勤自愿。', sources:[{ quote:'Attendance is optional.', translationZh:'出勤自愿。', page:null }] },
  latePolicy:{ summaryZh:'迟交每天扣10%。', sources:[{ quote:'Late work loses 10% per day.', translationZh:'迟交作业每天扣10%。', page:null }] }
}, documentTranslationZh:'出勤自愿。迟交作业每天扣10%。' })
beforeEach(async () => {
  root=fs.mkdtempSync(path.join(os.tmpdir(),'assistant-tools-'))
  db=await DatabaseService.create(path.join(root,'test.sqlite'))
  db.saveCourse({id:'c',code:'TEST 101',name:'Test',instructor:'',term:'Fall 2026',colorKey:'blue',timezone:'America/New_York',notes:''})
  db.saveEvent({id:'e',courseId:'c',title:'Homework',type:'assignment',dueAt:'2026-10-01T23:59:00Z',dueTimezone:'America/New_York',status:'not_done',sourceType:'manual'})
  db.saveSyllabus({courseId:'c',rawText:original,attendancePolicy:'optional',latePolicy:'10%',officeHours:'',rawSummary:''})
  tools=new AssistantTools(db,vi.fn(),vi.fn())
})
afterEach(() => fs.rmSync(root,{recursive:true,force:true}))
describe('academic assistant tools', () => {
  it('creates and reschedules personal plans without modifying academic deadlines', async () => {
    const before = db.getState().events
    const result = await tools.execute('save_personal_plan', { title:'洗衣服', date:'2026-11-18', time:null, done:false }) as any
    expect(result.success).toBe(true)
    await tools.execute('save_personal_plan', { id:result.task.id, title:'洗衣服', date:null, time:null, done:true })
    expect(db.getState().plannerTasks[0]).toMatchObject({ date:null, time:null, done:true })
    expect(db.getState().events).toEqual(before)
    const context = await tools.execute('get_academic_context', {}) as any
    expect(context.plannerTasks).toHaveLength(1)
    expect(context.localTimezone).toBeTruthy()
    await expect(tools.execute('save_personal_plan', { id:'missing', title:'test', date:null, time:null, done:false })).rejects.toThrow('没有找到')
  })
  it('recognizes summary-only requests while leaving explicit analysis and full translations separate', () => {
    expect(isSummaryTranslationRequest('把 ma375 的 syllabus 摘要翻译成中文')).toBe(true)
    expect(isSummaryTranslationRequest('Translate the summaries to Chinese')).toBe(true)
    expect(isSummaryTranslationRequest('只翻译摘要为中文，不要额外分析')).toBe(true)
    expect(isSummaryTranslationRequest('分析大纲并翻译摘要')).toBe(false)
    expect(isSummaryTranslationRequest('翻译全文和摘要')).toBe(false)
  })
  it('saves only requested summary translations, preserving English and omitting analysis and excerpts', async () => {
    await tools.execute('save_syllabus_summaries',{courseId:'c',sourceHash:syllabusFingerprint(original),translations:{attendancePolicy:'可自由选择是否出勤。'}})
    const reopened=await DatabaseService.create(db.filePath)
    expect(reopened.getState().syllabi[0]).toMatchObject({rawText:original,attendancePolicy:'optional',latePolicy:'10%',summaryTranslationsZh:{attendancePolicy:'可自由选择是否出勤。'}})
    expect(reopened.getState().syllabi[0].aiAnalysis).toBeUndefined()
    expect(reopened.getState().syllabi[0].summaryTranslationsZh.latePolicy).toBeUndefined()
    db.saveSyllabus({...db.getState().syllabi[0],attendancePolicy:'Required'})
    expect(db.getState().syllabi[0].summaryTranslationsZh.attendancePolicy).toBeUndefined()
  })
  it('routes old conversations to summary-only storage even if they supply analysis or a full translation', async () => {
    await tools.execute('save_syllabus_analysis',{courseId:'c',sourceHash:syllabusFingerprint(original),analysis:analysis()},{summaryOnly:true})
    expect(db.getState().syllabi[0].summaryTranslationsZh).toEqual({attendancePolicy:'出勤自愿。',latePolicy:'迟交每天扣10%。'})
    expect(db.getState().syllabi[0].aiAnalysis).toBeUndefined()
    expect(db.getState().syllabi[0].rawText).toBe(original)
  })
  it('writes status and plans without moving deadlines', async () => {
    const before=db.getState().events[0].dueAt
    await tools.execute('set_event_status',{eventId:'e',status:'in_progress'})
    await tools.execute('set_study_plans',{plans:[{eventId:'e',plannedDate:'2026-09-20'}]})
    expect(db.getState().events[0]).toMatchObject({status:'in_progress',dueAt:before})
    expect(db.getState().eventPlans).toEqual([{eventId:'e',plannedDate:'2026-09-20'}])
  })
  it('rejects an invalid batch without partially changing plans', async () => {
    await expect(tools.execute('set_study_plans',{plans:[{eventId:'e',plannedDate:'2026-09-20'},{eventId:'missing',plannedDate:'2026-09-21'}]})).rejects.toThrow()
    expect(db.getState().eventPlans).toEqual([])
    await expect(tools.execute('set_study_plans',{plans:[{eventId:'e',plannedDate:'2026-10-02'}]})).rejects.toThrow('晚于')
    await expect(tools.execute('set_study_plans',{plans:[{eventId:'e',plannedDate:'2026-02-30'}]})).rejects.toThrow('有效')
  })
  it('persists Chinese analysis separately from English originals across restart', async () => {
    await tools.execute('save_syllabus_analysis',{courseId:'c',sourceHash:syllabusFingerprint(original),analysis:analysis()})
    const reopened=await DatabaseService.create(db.filePath)
    expect(reopened.getState().syllabi[0]).toMatchObject({rawText:original,attendancePolicy:'optional',latePolicy:'10%',aiAnalysis:{documentTranslationZh:analysis().documentTranslationZh}})
  })
  it('rejects fabricated evidence and stale original versions', async () => {
    const fabricated=analysis(); fabricated.fields.latePolicy.sources[0].quote='Late work is accepted without penalty.'
    await expect(tools.execute('save_syllabus_analysis',{courseId:'c',sourceHash:syllabusFingerprint(original),analysis:fabricated})).rejects.toThrow('原文')
    await expect(tools.execute('save_syllabus_analysis',{courseId:'c',sourceHash:syllabusFingerprint('old source'),analysis:analysis()})).rejects.toThrow('已更新')
    expect(db.getState().syllabi[0].aiAnalysis).toBeUndefined()
  })
  it('retains the full translation when refreshing only the field analysis', async () => {
    await tools.execute('save_syllabus_analysis',{courseId:'c',sourceHash:syllabusFingerprint(original),analysis:analysis()})
    const {documentTranslationZh:_,...fieldsOnly}=analysis()
    await tools.execute('save_syllabus_analysis',{courseId:'c',sourceHash:syllabusFingerprint(original),analysis:fieldsOnly})
    expect(db.getState().syllabi[0].aiAnalysis?.documentTranslationZh).toBe(analysis().documentTranslationZh)
  })
  it('hides translations after the source changes', async () => {
    await tools.execute('save_syllabus_analysis',{courseId:'c',sourceHash:syllabusFingerprint(original),analysis:analysis()})
    const sql=(db as any).db
    sql.run('UPDATE syllabus_info SET raw_text=? WHERE course_id=?',['New source','c'])
    expect(db.getState().syllabi[0].aiAnalysis).toBeUndefined()
  })
  it('invalidates old text and evidence when attaching a replacement PDF', async () => {
    await tools.execute('save_syllabus_analysis',{courseId:'c',sourceHash:syllabusFingerprint(original),analysis:analysis()})
    db.saveSyllabus({...db.getState().syllabi[0],filePath:path.join(root,'replacement.pdf'),rawText:undefined})
    expect(db.getState().syllabi[0].rawText).toBeNull()
    expect(db.getState().syllabi[0].aiAnalysis).toBeUndefined()
    await expect(tools.execute('get_syllabus',{courseId:'c'})).rejects.toThrow('原文')
  })
  it('returns only academic data, excluding settings and local file paths', async () => {
    db.saveSetting({key:'secret',value:'never-return-this'})
    const context=JSON.stringify(await tools.execute('get_academic_context',{}))
    expect(context).not.toContain('never-return-this')
    const syllabus=await tools.execute('get_syllabus',{courseId:'c',offset:0,length:10}) as any
    expect(syllabus.original).toBe(original.slice(0,10)); expect(syllabus.nextOffset).toBe(10)
    expect(syllabus.filePath).toBeUndefined()
  })
  it('requires explicit datetime offsets and rejects cross-course meeting updates', async () => {
    await expect(tools.execute('create_event',{courseId:'c',title:'Exam',type:'exam',dueAt:'2026-10-02T10:00:00'})).rejects.toThrow('时区')
    await expect(tools.execute('save_class_meeting',{courseId:'c',meetingId:'missing',dayOfWeek:1,startTime:'10:00',endTime:'11:00',label:'Lecture',location:''})).rejects.toThrow('没有找到')
  })
})
