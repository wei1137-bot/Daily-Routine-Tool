import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, CornerDownLeft, Pencil, Plus, Trash2, X } from 'lucide-react'
import { DateTime } from 'luxon'
import type { PlannerTask } from '../domain/types'
import { parseQuickSchedule } from '../domain/quickSchedule'
import { useI18n } from '../i18n'

type View = 'all' | 'week' | 'undated' | 'done'

export function PlannerPage({ tasks, captureKey, onSave, onDelete }: {
  tasks: PlannerTask[]; captureKey: number
  onSave: (tasks: PlannerTask[]) => Promise<void>; onDelete: (id: string) => Promise<void>
}) {
  const { language } = useI18n()
  const zh = language === 'zh'
  const text = (cn: string, en: string) => zh ? cn : en
  const [clock, setClock] = useState(() => DateTime.local())
  const today = clock.toISODate()!
  const [input, setInput] = useState('')
  const [view, setView] = useState<View>('all')
  const [weekOffset, setWeekOffset] = useState(0)
  const [selectedDate, setSelectedDate] = useState<string>()
  const [editing, setEditing] = useState<PlannerTask>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const saving = useRef(false)
  useEffect(() => {
    const tick = () => setClock(DateTime.local())
    const timer = window.setInterval(tick, 30000)
    window.addEventListener('focus', tick)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', tick) }
  }, [])
  useEffect(() => { inputRef.current?.focus() }, [captureKey])
  const drafts = useMemo(() => input.split(/\n/).map((line) => line.trim()).filter(Boolean).map((line) => parseQuickSchedule(line, clock)), [input, clock])
  const week = clock.startOf('week').plus({ weeks: weekOffset })
  const days = Array.from({ length: 7 }, (_, i) => week.plus({ days: i }))
  const active = tasks.filter((task) => !task.done)
  const visible = tasks.filter((task) => {
    if (view === 'done') return task.done
    if (task.done) return false
    if (selectedDate) return task.date === selectedDate
    if (view === 'undated') return !task.date
    if (view === 'week') return !!task.date && task.date >= week.toISODate()! && task.date <= week.plus({ days: 6 }).toISODate()!
    return true
  }).sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || (a.time ?? '').localeCompare(b.time ?? '') || (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
  const groups = new Map<string, PlannerTask[]>()
  for (const task of visible) {
    const key = task.date ?? 'undated'
    groups.set(key, [...(groups.get(key) ?? []), task])
  }
  const label = (date: string | null) => {
    if (!date) return text('待安排', 'Unscheduled')
    const day = DateTime.fromISO(date)
    const relative = date === today ? text('今天', 'Today') : date === clock.plus({ days: 1 }).toISODate() ? text('明天', 'Tomorrow') : ''
    return [relative, day.setLocale(zh ? 'zh-CN' : 'en').toFormat(zh ? 'M月d日 cccc' : 'ccc, MMM d')].filter(Boolean).join(' · ')
  }
  const run = async (operation: () => Promise<void>) => {
    if (saving.current) return
    saving.current = true
    setBusy(true); setError('')
    try { await operation() } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { saving.current = false; setBusy(false) }
  }
  const capture = () => {
    if (!drafts.length || drafts.some((draft) => draft.error) || drafts.length > 100) return
    void run(async () => {
      await onSave(drafts.map(({ title, date, time, rawText }) => ({ id: crypto.randomUUID(), title, date, time, rawText, done: false })))
      setNotice(text(`已记下 ${drafts.length} 件事`, `Saved ${drafts.length} item(s)`)); setInput(''); setSelectedDate(undefined); setView('all')
      inputRef.current?.focus()
    })
  }
  return <div className="page planner-page">
    <header className="page-header"><div><p className="eyebrow">{text('留点空间，安排生活', 'MAKE ROOM FOR YOUR DAY')}</p><h1>{text('我的日程', 'My agenda')}</h1><p className="subtitle">{text('想到就记下。只定哪一天，也很好。', 'Capture a thought. A date is enough.')}</p></div><span className="planner-today">{clock.setLocale(zh ? 'zh-CN' : 'en').toFormat(zh ? 'M月d日 · cccc' : 'ccc, MMM d')}</span></header>
    <section className="quick-capture" aria-label={text('快速记录', 'Quick capture')}>
      <div className="capture-heading"><span><Plus size={16}/>{text('记一件事', 'Capture something')}</span><kbd>Ctrl / ⌘ + Shift + Space</kbd></div>
      <textarea ref={inputRef} value={input} disabled={busy} onChange={(e) => { setInput(e.target.value); setNotice('') }} placeholder={text('随想随记', 'Capture a thought')} aria-label={text('输入日程，每行一件事', 'Enter plans, one per line')} onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); capture() }
      }}/>
      {!!drafts.length && <div className="capture-preview" aria-live="polite">{drafts.map((draft, i) => <div className={`capture-preview-row ${draft.error ? 'invalid' : ''}`} key={i}><CalendarDays size={14}/><span>{draft.error ?? `${label(draft.date)}${draft.time ? ` · ${draft.time}` : ''}`}</span><strong>{draft.title}</strong>{draft.date && draft.date < today && !draft.error && <small>{text('日期已过去', 'Past date')}</small>}</div>)}</div>}
      {drafts.length > 100 && <p role="alert">{text('每次最多记录 100 件事。', 'Up to 100 items at once.')}</p>}
      <div className="capture-footer"><span>{text('Typeless：默认按右 Alt 开始语音输入，再按一次结束（macOS：Fn）', 'Typeless: press Right Alt to start dictation, then again to finish (macOS: Fn).')}</span><button className="button primary" disabled={busy || !drafts.length || drafts.some((draft) => draft.error) || drafts.length > 100} onClick={capture}>{busy ? text('保存中…', 'Saving…') : text('记下', 'Save')}<CornerDownLeft size={15}/></button></div>
    </section>
    <div className="planner-feedback" aria-live="polite">{notice}</div>
    {error && <p className="planner-error" role="alert">{error}</p>}
    <section className="planner-week"><header><strong>{week.toFormat('M.d')} – {week.plus({ days: 6 }).toFormat('M.d')}</strong><div><button className="icon-button" aria-label={text('上一周', 'Previous week')} onClick={() => { setWeekOffset((n) => n - 1); setView('week'); setSelectedDate(undefined) }}><ChevronLeft size={16}/></button><button className="button secondary small" onClick={() => { setWeekOffset(0); setView('week'); setSelectedDate(undefined) }}>{text('本周', 'This week')}</button><button className="icon-button" aria-label={text('下一周', 'Next week')} onClick={() => { setWeekOffset((n) => n + 1); setView('week'); setSelectedDate(undefined) }}><ChevronRight size={16}/></button></div></header><div className="planner-week-days">{days.map((day) => {
      const date = day.toISODate()!
      const count = active.filter((task) => task.date === date).length
      return <button key={date} className={`${date === today ? 'today' : ''} ${date === selectedDate ? 'selected' : ''}`} aria-pressed={date === selectedDate} onClick={() => { setSelectedDate(date); setView('week') }}><small>{day.setLocale(zh ? 'zh-CN' : 'en').toFormat('ccc')}</small><strong>{day.day}</strong><span>{count ? text(`${count} 件事`, `${count} planned`) : '—'}</span></button>
    })}</div></section>
    <nav className="planner-tabs" aria-label={text('日程筛选', 'Filter agenda')}>{(['all', 'week', 'undated', 'done'] as View[]).map((value) => <button className={value === view && !selectedDate ? 'active' : ''} key={value} onClick={() => { setView(value); setSelectedDate(undefined) }}>{({ all: text('全部安排', 'All plans'), week: text('这一周', 'This week'), undated: text('待安排', 'Unscheduled'), done: text('已完成', 'Completed') })[value]}<span>{value === 'done' ? tasks.filter((task) => task.done).length : value === 'undated' ? active.filter((task) => !task.date).length : value === 'all' ? active.length : active.filter((task) => task.date && task.date >= week.toISODate()! && task.date <= week.plus({ days: 6 }).toISODate()!).length}</span></button>)}</nav>
    {selectedDate && <div className="planner-date-filter">{label(selectedDate)}<button className="icon-button" aria-label={text('清除日期筛选', 'Clear date filter')} onClick={() => setSelectedDate(undefined)}><X size={14}/></button></div>}
    {!visible.length && <div className="agenda-empty"><CalendarDays size={28}/><h2>{text('这里还很空，慢慢安排。', 'A little room to plan.')}</h2><p>{text('在上面写一句话，或者用 Typeless 直接说出来。', 'Type a plan above, or dictate it with Typeless.')}</p></div>}
    {[...groups].map(([date, items]) => <section className="planner-group" key={date}><header><h2>{label(date === 'undated' ? null : date)}</h2>{date !== 'undated' && date < today && <span>{text('之前的安排', 'Earlier plans')}</span>}</header>{items.map((task) => <div className={`agenda-task ${task.done ? 'done' : ''}`} key={task.id}><button className="planner-check" role="checkbox" aria-checked={task.done} aria-label={text(`完成：${task.title}`, `Complete: ${task.title}`)} disabled={busy} onClick={() => void run(() => onSave([{ ...task, done: !task.done }]))}>{task.done && <Check size={14}/>}</button><button className="agenda-task-title" disabled={busy} onClick={() => setEditing({ ...task })}>{task.title}{task.time && <small>{task.time}</small>}</button><button className="icon-button" disabled={busy} aria-label={text(`编辑：${task.title}`, `Edit: ${task.title}`)} onClick={() => setEditing({ ...task })}><Pencil size={14}/></button></div>)}</section>)}
    {editing && <div className="modal-backdrop" onClick={() => { if (!busy) setEditing(undefined) }}><form className="modal planner-editor" role="dialog" aria-modal="true" aria-labelledby="planner-edit-title" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape' && !busy) setEditing(undefined) }} onSubmit={(e) => { e.preventDefault(); void run(async () => { await onSave([editing]); setEditing(undefined) }) }}><header><h2 id="planner-edit-title">{text('编辑日程', 'Edit plan')}</h2><button type="button" className="icon-button" disabled={busy} aria-label={text('关闭', 'Close')} onClick={() => setEditing(undefined)}><X size={18}/></button></header><div className="planner-editor-fields"><label>{text('要做什么', 'What to do')}<input autoFocus required maxLength={2000} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })}/></label><label>{text('哪一天（可留空）', 'Date (optional)')}<input type="date" value={editing.date ?? ''} onChange={(e) => setEditing({ ...editing, date: e.target.value || null, time: e.target.value ? editing.time : null })}/></label><label>{text('几点（可留空）', 'Time (optional)')}<input type="time" disabled={!editing.date} value={editing.time ?? ''} onChange={(e) => setEditing({ ...editing, time: e.target.value || null })}/></label>{editing.rawText && <p>{text('原始记录：', 'Original: ')}{editing.rawText}</p>}{error && <p role="alert" className="planner-error">{error}</p>}</div><footer><button type="button" className="button danger" disabled={busy} onClick={() => { if (window.confirm(text('删除这条日程？', 'Delete this plan?'))) void run(async () => { await onDelete(editing.id); setEditing(undefined) }) }}><Trash2 size={15}/>{text('删除', 'Delete')}</button><button className="button primary" disabled={busy || !editing.title.trim()} type="submit">{text('保存', 'Save')}</button></footer></form></div>}
  </div>
}
