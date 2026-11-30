import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Check, Minus, Plus, Send, Sparkles, Square, Loader2 } from 'lucide-react'
import type { AssistantSnapshot } from '../domain/assistant'
import type { Page } from '../domain/types'
import { useI18n } from '../i18n'
import { AssistantLauncher } from './AssistantLauncher'
const AssistantMarkdown = lazy(async () => ({ default:(await import('./AssistantMarkdown')).AssistantMarkdown }))

export function AssistantPanel({ page, courseId }: { page:Page; courseId?:string }) {
  const { language } = useI18n()
  const zh = language === 'zh'
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<AssistantSnapshot>({ status:'disconnected', busy:false, messages:[] })
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const follow = useRef(true)
  useEffect(() => {
    if (!window.dailyRoutine.onAssistantEvent || !window.dailyRoutine.getAssistant) {
      setState((current) => ({ ...current, status:'error' }))
      setError(zh ? '请重启应用以启用日程助手。' : 'Restart the app to enable the assistant.')
      return
    }
    const unsubscribe = window.dailyRoutine.onAssistantEvent((event) => {
      if (event.type === 'snapshot') setState(event)
    })
    void window.dailyRoutine.getAssistant().then(setState).catch((e) => setError(String(e)))
    return unsubscribe
  }, [])
  useEffect(() => {
    if (open && state.status === 'disconnected') void run(() => window.dailyRoutine.connectAssistant())
    if (open) input.current?.focus()
  }, [open])
  useEffect(() => {
    if (open && follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [open, state.messages, state.busy])
  const run = async (operation:() => Promise<AssistantSnapshot>) => {
    try { setError(undefined); setState(await operation()) }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
  }
  const send = async () => {
    if (!draft.trim() || state.busy || submitting || state.status !== 'ready') return
    const text = draft.trim(); setSubmitting(true); setError(undefined); follow.current = true
    try { await window.dailyRoutine.sendAssistant({ text, page, courseId:page === 'course' ? courseId : undefined }); setDraft('') }
    catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setSubmitting(false); input.current?.focus() }
  }
  const busy = state.busy || submitting
  const prompts = zh ? ['帮我规划接下来一周的学习日程', ...(page === 'course' ? ['分析这门课的 syllabus，保存中文总结和原文片段译文', '将这门课的 syllabus 全文翻译成中文并保存'] : [])]
    : ['Plan my study schedule for the next week', ...(page === 'course' ? ['Analyze this syllabus and save Chinese summaries with translated evidence', 'Translate this syllabus into Chinese and save it'] : [])]
  return <>
    <AssistantLauncher hidden={open} label={zh ? '打开日程助手' : 'Open schedule assistant'} onOpen={() => setOpen(true)}/>
    {open && <aside className="assistant-panel" role="region" aria-label={zh ? '日程助手' : 'Schedule assistant'}>
      <header className="assistant-header"><span className="assistant-mark"><Sparkles size={19}/></span><div><strong>{zh ? '日程助手' : 'Schedule assistant'}</strong></div>
        <button className="icon-button" disabled={busy} title={zh ? '新对话' : 'New conversation'} aria-label={zh ? '新对话' : 'New conversation'} onClick={() => void run(() => window.dailyRoutine.newAssistantConversation())}><Plus size={18}/></button>
        <button className="icon-button" aria-label={zh ? '收起聊天' : 'Minimize chat'} onClick={() => setOpen(false)}><Minus size={18}/></button>
      </header>
      <div className="assistant-messages" ref={scroll} onScroll={() => { if (scroll.current) follow.current = scroll.current.scrollHeight - scroll.current.scrollTop - scroll.current.clientHeight < 70 }}>
        {!state.messages.length && <div className="assistant-welcome"><Sparkles size={28}/><h3>{zh ? '从课程到学习计划' : 'From courses to study plans'}</h3><p>{zh ? '分析大纲、翻译原文，或直接安排日程和更新事项状态。' : 'Analyze syllabi, translate source text, plan your schedule and update tasks.'}</p><div>{prompts.map((prompt) => <button key={prompt} onClick={() => { setDraft(prompt); input.current?.focus() }}>{prompt}</button>)}</div></div>}
        {state.messages.map((message) => <div key={message.id} className={`assistant-message ${message.role}`}>
          {message.role === 'action' && <Check size={14}/>}<div>{message.role === 'assistant' ? <Suspense fallback={<Loader2 size={14} className="spin" aria-label={zh ? '正在显示回复' : 'Rendering reply'}/>}><AssistantMarkdown text={message.text}/></Suspense> : message.text}</div>
        </div>)}
        {busy && <div className="assistant-thinking"><Loader2 size={14} className="spin"/>{zh ? 'Codex 正在处理…' : 'Codex is working…'}</div>}
      </div>
      {(error || state.error) && <div className="assistant-error" role="alert">{error || state.error}</div>}
      {state.status !== 'ready' && state.status !== 'connecting' && <div className="assistant-connect"><button className="button secondary small" onClick={() => void run(() => window.dailyRoutine.connectAssistant())}>{zh ? '重新连接' : 'Reconnect'}</button><button className="button primary small" onClick={() => void run(() => window.dailyRoutine.loginAssistant())}>{zh ? '登录 ChatGPT' : 'Sign in'}</button></div>}
      <form className="assistant-composer" onSubmit={(e) => { e.preventDefault(); void send() }}>
        <textarea ref={input} aria-label={zh ? '给日程助手发消息' : 'Message assistant'} placeholder={zh ? '周三洗衣服，或者帮我调整安排…' : 'Plan your day or ask about a course…'} value={draft} maxLength={30000} rows={3}
          onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() } }}/>
        <div>{busy ? <button type="button" className="icon-button bordered" aria-label={zh ? '停止回复' : 'Stop response'} onClick={() => void run(() => window.dailyRoutine.cancelAssistant())}><Square size={15}/></button>
          : <button className="button primary small" disabled={!draft.trim() || state.status !== 'ready'} aria-label={zh ? '发送消息' : 'Send message'}><Send size={16}/></button>}</div>
      </form>
    </aside>}
  </>
}
