import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { CodexRpc, findCodexExecutable } from './codex-rpc'
import { AssistantTools, ASSISTANT_INSTRUCTIONS, ASSISTANT_TOOLS, SUMMARY_TRANSLATION_PREFERENCE, isSummaryTranslationRequest } from './assistant-tools'
import type { DatabaseService } from './database'
import { academicAssistantConfig } from './assistant-config'

interface Message { id:string; role:'user'|'assistant'|'action'; text:string }
export class AssistantService {
  private rpc?:CodexRpc
  private connecting?:Promise<void>
  private threadId?:string
  private resumed = false
  private turnId?:string
  private busy = false
  private cancelRequested = false
  private summaryOnly = false
  private stopping = false
  private status:'disconnected'|'connecting'|'ready'|'login_required'|'error' = 'disconnected'
  private error?:string
  private plan?:string
  private messages:Message[] = []
  private tools:AssistantTools
  private workspace:string
  private historyPath:string
  private saveTimer?:NodeJS.Timeout
  constructor(private readonly root:string, database:DatabaseService, private readonly emit:(event:any) => void) {
    this.workspace = path.join(root, 'assistant-workspace'); fs.mkdirSync(this.workspace, { recursive:true })
    this.historyPath = path.join(root, 'assistant-chat.json')
    try {
      const saved = JSON.parse(fs.readFileSync(this.historyPath, 'utf8'))
      this.threadId = typeof saved.threadId === 'string' ? saved.threadId : undefined
      this.messages = Array.isArray(saved.messages) ? saved.messages.filter((m:any) => ['user','assistant','action'].includes(m.role) && typeof m.id === 'string' && typeof m.text === 'string').slice(-500) : []
    } catch { /* First conversation. */ }
    this.tools = new AssistantTools(database, (summary) => {
      this.messages.push({ id:randomUUID(), role:'action', text:summary }); this.publish()
      this.emit({ type:'state-changed' })
    }, (page, courseId) => this.emit({ type:'navigate', page, courseId }))
  }
  snapshot() { return { status:this.status, error:this.error, busy:this.busy, plan:this.plan, messages:this.messages } }
  private saveHistory() {
    try {
      const temp = `${this.historyPath}.tmp`
      fs.writeFileSync(temp, JSON.stringify({ threadId:this.threadId, messages:this.messages.slice(-500) }), { mode:0o600 })
      fs.renameSync(temp, this.historyPath)
    } catch { this.error = '聊天记录暂时无法保存，请检查磁盘空间。' }
  }
  private publish(streaming=false) {
    // Send independent arrays so React observes streamed changes; debounce disk writes.
    if (streaming) {
      if (!this.saveTimer) this.saveTimer = setTimeout(() => { this.saveTimer = undefined; this.saveHistory() }, 500)
    } else {
      if (this.saveTimer) clearTimeout(this.saveTimer)
      this.saveTimer = undefined; this.saveHistory()
    }
    this.emit({ type:'snapshot', ...this.snapshot(), messages:this.messages.map((message) => ({ ...message })) })
  }
  async connect() {
    if (!this.connecting) this.connecting = this.connectInternal().finally(() => { this.connecting = undefined })
    await this.connecting
    return this.snapshot()
  }
  private async connectInternal() {
    this.error = undefined; this.status = 'connecting'; this.publish()
    try {
      if (!this.rpc) {
        const rpc:CodexRpc = new CodexRpc(findCodexExecutable(), this.workspace, (method, params) => {
          if (this.rpc === rpc) this.notification(method, params)
        }, async (method, params) => {
          if (this.rpc !== rpc) throw new Error('Codex 连接已过期。')
          return this.serverRequest(method, params)
        }, (error) => {
            if (this.rpc !== rpc) return
            this.rpc = undefined; this.resumed = false; this.busy = false; this.turnId = undefined
            if (!this.stopping) { this.status = 'error'; this.error = error.message; this.publish() }
          })
        this.rpc = rpc
        try {
          await this.rpc.request('initialize', { clientInfo:{ name:'daily_routine', title:'Daily Routine', version:'0.1.0' }, capabilities:{ experimentalApi:true } })
        } catch (error) { this.rpc?.close(); this.rpc = undefined; throw error }
        this.rpc.notify('initialized')
      }
      const result = await this.rpc.request('account/read', { refreshToken:false })
      if (result.account?.type === 'apiKey') throw new Error('当前 Codex 使用 API Key。请改用 ChatGPT 账号登录后重试；此聊天框使用订阅额度。')
      this.plan = result.account?.type === 'chatgpt' ? result.account.planType : undefined
      this.status = result.account?.type === 'chatgpt' ? 'ready' : 'login_required'
    } catch (error) { this.status = 'error'; this.error = error instanceof Error ? error.message : String(error) }
    this.publish()
  }
  async login():Promise<string> {
    await this.connect()
    if (!this.rpc) throw new Error(this.error || 'Codex 尚未连接。')
    const result = await this.rpc.request('account/login/start', { type:'chatgpt' })
    if (result.type !== 'chatgpt' || typeof result.authUrl !== 'string') throw new Error('无法启动 ChatGPT 登录。')
    const url = new URL(result.authUrl)
    if (url.protocol !== 'https:' || !['auth.openai.com','auth.chatgpt.com','chatgpt.com'].includes(url.hostname)) throw new Error('登录地址无效。')
    return result.authUrl
  }
  async send(payload:unknown) {
    if (this.busy) throw new Error('请等待当前回复完成，或先停止。')
    const input = payload as { text?:unknown; courseId?:unknown; page?:unknown }
    if (typeof input?.text !== 'string' || !input.text.trim() || input.text.length > 30000) throw new Error('消息不能为空，且不能超过 30000 字符。')
    this.busy = true; this.cancelRequested = false; this.error = undefined; this.publish()
    this.summaryOnly = isSummaryTranslationRequest(input.text)
    try {
      await this.connect()
      if (this.cancelRequested) throw new Error('已停止发送。')
      if (this.status !== 'ready' || !this.rpc) throw new Error(this.error || '请先登录 ChatGPT。')
      if (!this.resumed) {
        const { config } = await this.rpc.request('config/read', { cwd:this.workspace, includeLayers:false })
        const options = { cwd:this.workspace, modelProvider:'openai', approvalPolicy:'never', sandbox:'read-only',
          developerInstructions:ASSISTANT_INSTRUCTIONS, config:academicAssistantConfig(config) }
        let result
        if (this.threadId) {
          try {
            result = await this.rpc.request('thread/resume', { ...options, threadId:this.threadId, excludeTurns:true })
          } catch (error) {
            if (!(error instanceof Error) || !/already has an active writer\b/i.test(error.message)) throw error
            // Recovery happens before submitting the new user turn. Copy the
            // stored history to an independent writer; never replay a turn or
            // interrupt a writer belonging to another process.
            result = await this.rpc.request('thread/fork', { ...options, threadId:this.threadId, excludeTurns:true })
          }
        } else {
          result = await this.rpc.request('thread/start', { ...options, environments:[], selectedCapabilityRoots:[], dynamicTools:ASSISTANT_TOOLS })
        }
        this.threadId = result.thread.id; this.resumed = true
      }
      if (this.cancelRequested) throw new Error('已停止发送。')
      this.messages.push({ id:randomUUID(), role:'user', text:input.text.trim() }); this.publish()
      const context = JSON.stringify({ page:typeof input.page === 'string' ? input.page : undefined,
        currentCourseId:typeof input.courseId === 'string' ? input.courseId : undefined })
      const result = await this.rpc.request('turn/start', { threadId:this.threadId, environments:[],
        input:[{ type:'text', text:`Application preferences:\n${SUMMARY_TRANSLATION_PREFERENCE}\n\nCurrent app view (context only): ${context}\n\nUser request:\n${input.text.trim()}` }] })
      if (this.busy) this.turnId = result.turn.id
      if (this.cancelRequested && this.busy && this.turnId) await this.cancel()
    } catch (error) {
      this.busy = false; this.turnId = undefined; this.error = error instanceof Error ? error.message : String(error); this.publish()
      throw error
    }
    return this.snapshot()
  }
  async cancel() {
    this.cancelRequested = true
    if (this.rpc && this.threadId && this.turnId) await this.rpc.request('turn/interrupt', { threadId:this.threadId, turnId:this.turnId })
    return this.snapshot()
  }
  newConversation() {
    if (this.busy) throw new Error('请先停止当前回复。')
    this.threadId = undefined; this.resumed = false; this.messages = []; this.error = undefined; this.publish()
    return this.snapshot()
  }
  private notification(method:string, params:any) {
    if (method === 'account/login/completed' || method === 'account/updated') { void this.connect(); return }
    if (!this.threadId || params?.threadId !== this.threadId) return
    if (method === 'turn/started') { this.turnId = params.turn.id; return }
    if (method === 'item/agentMessage/delta') {
      let message = this.messages.find((item) => item.id === params.itemId)
      if (!message) { message = { id:params.itemId, role:'assistant', text:'' }; this.messages.push(message) }
      message.text += params.delta; this.publish(true)
    } else if (method === 'item/completed' && params.item?.type === 'agentMessage') {
      const message = this.messages.find((item) => item.id === params.item.id)
      if (message) message.text = params.item.text
      else this.messages.push({ id:params.item.id, role:'assistant', text:params.item.text })
      this.publish()
    } else if (method === 'turn/completed') {
      this.busy = false; this.turnId = undefined
      if (params.turn.error) this.error = params.turn.error.message
      this.publish()
    } else if (method === 'error' && !params.willRetry) { this.error = params.error?.message || 'Codex 回复失败。'; this.publish() }
  }
  private async serverRequest(method:string, params:any):Promise<unknown> {
    if (method === 'item/tool/call') {
      if (!this.busy || this.cancelRequested || params.threadId !== this.threadId
        || (this.turnId && params.turnId !== this.turnId)) throw new Error('工具调用不属于当前对话，或回复已停止。')
      try {
        const result = await this.tools.execute(params.tool, params.arguments, {summaryOnly:this.summaryOnly})
        return { success:true, contentItems:[{ type:'inputText', text:JSON.stringify(result) }] }
      } catch (error) {
        return { success:false, contentItems:[{ type:'inputText', text:JSON.stringify({ error:error instanceof Error ? error.message : String(error) }) }] }
      }
    }
    if (method === 'currentTime/read') return { currentTimeAt:Math.floor(Date.now()/1000) }
    if (method === 'item/permissions/requestApproval') return { permissions:{}, scope:'turn' }
    if (method.endsWith('/requestApproval')) return { decision:'decline' }
    throw new Error('此聊天框只支持课程和日程工具，请在聊天中向用户询问。')
  }
  close() {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveHistory(); this.stopping = true; this.rpc?.close(); this.rpc = undefined
  }
}
