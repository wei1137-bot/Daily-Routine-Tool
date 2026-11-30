import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import initSqlJs from 'sql.js'
import { afterEach, describe, expect, it } from 'vitest'
import { DatabaseService } from './database'

const directories: string[] = []
afterEach(() => { for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive:true, force:true }) })
const tables = ['events', 'event_plans', 'event_status_overrides', 'event_status_overrides_v2',
  'course_meetings', 'grading_items', 'syllabus_info', 'syllabus_ai_analysis', 'syllabus_summary_translations']
async function fixture() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-routine-course-deletion-'))
  directories.push(directory)
  const db = await DatabaseService.create(path.join(directory, 'test.sqlite'))
  for (const id of ['cs240', 'keep']) {
    db.saveCourse({ id, code:id === 'cs240' ? 'CS 240' : 'MA 351', name:id, term:'Fall 2026', instructor:'', colorKey:'blue', timezone:'Asia/Shanghai', notes:'' })
    db.saveEvent({ id:`event-${id}`, courseId:id, title:`HW ${id}`, type:'assignment', dueAt:'2026-11-20T12:00:00Z', dueTimezone:'Asia/Shanghai', status:'not_done', userEdited:true })
    db.saveEventPlans({ plans:[{ eventId:`event-${id}`, plannedDate:'2026-11-19' }] })
    db.saveSchedule({ meetings:[{ id:`meeting-${id}`, courseId:id, dayOfWeek:3, startTime:'09:00', endTime:'10:00', location:'', instructor:'', label:'Lecture', sourceType:'manual' }] })
    db.saveGradingItems({ courseId:id, items:[{ id:`grade-${id}`, label:'HW', weight:100 }], target:90 })
    db.saveSyllabus({ courseId:id, attendancePolicy:'Optional', latePolicy:'None', officeHours:'None', rawSummary:'Original summary' })
  }
  db.saveDetected({ id:'detected-cs', courseId:'cs240', courseCode:'CS 240', title:'Quiz', type:'quiz', dueAt:'2026-11-20', dueTimezone:'Asia/Shanghai', sourceType:'email' })
  db.saveDetected({ id:'unmatched-cs', courseCode:'cs240', title:'Quiz', type:'quiz', dueAt:'2026-11-20', dueTimezone:'Asia/Shanghai', sourceType:'email' })
  db.saveDetected({ id:'unmatched-keep', courseCode:'OTHER 101', title:'Quiz', type:'quiz', dueAt:'2026-11-20', dueTimezone:'Asia/Shanghai', sourceType:'email' })
  db.savePlannerTasks([{ id:'personal', title:'洗衣服', date:null, time:null, done:false, rawText:'洗衣服' }])
  db.saveSetting({ key:'courseOrder', value:JSON.stringify(['cs240', 'keep']) })
  const SQL = await initSqlJs({ locateFile:() => require.resolve('sql.js/dist/sql-wasm.wasm') })
  const raw = new SQL.Database(fs.readFileSync(db.filePath))
  for (const id of ['cs240', 'keep']) {
    raw.run('INSERT INTO syllabus_ai_analysis VALUES (?, ?, ?, ?)', [id,'hash','{}','2026-11-17'])
    raw.run('INSERT INTO syllabus_summary_translations VALUES (?, ?, ?, ?, ?, ?)', [id,'rawSummary','Original summary','中文摘要','hash','2026-11-17'])
  }
  fs.writeFileSync(db.filePath, raw.export()); raw.close()
  return { directory, filePath:db.filePath, SQL }
}

describe('course deletion including related records', () => {
  it('removes all children after multiple saves, preserving other courses and personal plans', async () => {
    const { filePath, SQL } = await fixture()
    const db = await DatabaseService.create(filePath)
    const before = db.getState()
    const deleted = db.deleteCourse('cs240')
    expect(deleted.courses.map((c) => c.id)).toEqual(['keep'])
    expect(deleted.events).toEqual(before.events.filter((e) => e.courseId === 'keep'))
    expect(deleted.meetings.map((m) => m.id)).toEqual(['meeting-keep'])
    expect(deleted.detectedEvents.map((d) => d.id)).toEqual(['unmatched-keep'])
    expect(deleted.plannerTasks).toEqual(before.plannerTasks)
    expect(deleted.settings.courseOrder).toBe('["keep"]')
    expect(deleted.settings['gradingMode:cs240']).toBeUndefined()
    const raw = new SQL.Database(fs.readFileSync(filePath))
    for (const table of tables) expect(raw.exec(`SELECT COUNT(*) FROM ${table}`)[0].values[0][0], table).toBe(1)
    raw.close()
    const reopened = await DatabaseService.create(filePath)
    expect(reopened.getState().events).toEqual(deleted.events)
  })

  it('repairs legacy orphan placeholders on startup, with a safety snapshot', async () => {
    const { directory, filePath, SQL } = await fixture()
    const raw = new SQL.Database(fs.readFileSync(filePath))
    raw.run("PRAGMA foreign_keys=OFF; DELETE FROM courses WHERE id='cs240'")
    raw.run("INSERT INTO event_plans VALUES ('already-deleted-event', '2026-11-20', '2026-11-17')")
    fs.writeFileSync(filePath, raw.export()); raw.close()
    const repaired = await DatabaseService.create(filePath)
    const state = repaired.getState()
    expect(state.events.map((e) => e.id)).toEqual(['event-keep'])
    expect(state.eventPlans.map((p) => p.eventId)).toEqual(['event-keep'])
    expect(state.meetings.map((m) => m.id)).toEqual(['meeting-keep'])
    expect(state.detectedEvents.map((d) => d.id)).toEqual(['unmatched-keep'])
    expect(state.plannerTasks.map((t) => t.id)).toEqual(['personal'])
    expect(fs.readdirSync(path.join(directory,'backups')).some((name) => name.includes('before-cleanup-deleted-courses'))).toBe(true)
    const reopened = await DatabaseService.create(filePath)
    expect(reopened.getState()).toEqual(state)
  })
})
