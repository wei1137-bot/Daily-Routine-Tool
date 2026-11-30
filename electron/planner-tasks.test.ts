import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DatabaseService } from './database'

const directories: string[] = []
afterEach(() => { for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true }) })
async function create() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'daily-routine-planner-'))
  directories.push(directory)
  return DatabaseService.create(path.join(directory, 'test.sqlite'))
}
const task = { id: 'personal-1', title: '洗衣服', date: '2026-11-18', time: null, done: false, rawText: '周三洗衣服' }
describe('personal planner persistence', () => {
  it('saves without a course, survives reopening, and supports editing, completion and deletion', async () => {
    const db = await create()
    const initialCourses = db.getState().courses
    db.savePlannerTasks([task, { ...task, id: 'undated', title: '整理书桌', date: null, rawText: '整理书桌' }])
    const reopened = await DatabaseService.create(db.filePath)
    expect(reopened.getState().plannerTasks).toEqual(expect.arrayContaining([expect.objectContaining(task)]))
    expect(reopened.getState().plannerTasks.find((t) => t.id === 'undated')?.date).toBeNull()
    reopened.savePlannerTasks([{ ...task, done: true, date: '2026-11-20', time: '15:30' }])
    expect(reopened.getState().plannerTasks.find((t) => t.id === task.id)).toMatchObject({ done: true, date: '2026-11-20', time: '15:30' })
    reopened.deletePlannerTask(task.id)
    expect(reopened.getState().plannerTasks.map((t) => t.id)).toEqual(['undated'])
    expect(reopened.getState().courses).toEqual(initialCourses)
  })
  it('validates the whole batch before saving any task', async () => {
    const db = await create()
    for (const invalid of [
      { ...task, date: '2026-02-30' }, { ...task, date: 'tomorrow' }, { ...task, time: '24:00' },
      { ...task, date: null, time: '12:30' }, { ...task, title: ' ' }, { ...task, done: 'false' },
    ]) expect(() => db.savePlannerTasks([task, { ...invalid, id: 'invalid' }])).toThrow()
    expect(db.getState().plannerTasks).toEqual([])
  })
  it('adds the table to an existing academic database without altering courses or deadlines', async () => {
    const db = await create()
    db.saveCourse({ id: 'course', code: 'TEST 1', name: 'Test', instructor: '', term: '', colorKey: 'blue', timezone: 'Asia/Shanghai', notes: '' })
    db.saveEvent({ id: 'deadline', courseId: 'course', title: 'HW1', dueAt: '2026-11-20T12:00:00Z', dueTimezone: 'Asia/Shanghai', status: 'not_done', sourceType: 'manual', type: 'assignment' })
    const before = db.getState()
    db.savePlannerTasks([task])
    const reopened = await DatabaseService.create(db.filePath)
    expect(reopened.getState().courses).toEqual(before.courses)
    expect(reopened.getState().events).toEqual(before.events)
  })
})
