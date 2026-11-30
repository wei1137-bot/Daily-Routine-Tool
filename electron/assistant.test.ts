import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DatabaseService } from './database'

const fake=vi.hoisted(() => ({ notification:null as any, serverRequest:null as any, disconnected:null as any,
  account:{type:'chatgpt',planType:'plus'} as any, calls:[] as any[], errors:{} as Record<string,Error> }))
vi.mock('./codex-rpc', () => ({ findCodexExecutable:()=>'codex', CodexRpc:class {
  constructor(_exe:any,_cwd:any,notify:any,request:any,disconnected:any){fake.notification=notify;fake.serverRequest=request;fake.disconnected=disconnected}
  async request(method:string,params:any){
    fake.calls.push({method,params})
    if(fake.errors[method])throw fake.errors[method]
    if(method==='account/read')return {account:fake.account}
    if(method==='thread/start'||method==='thread/resume'||method==='thread/fork')return {thread:{id:'t'}}
    if(method==='turn/start'){fake.notification('turn/started',{threadId:'t',turn:{id:'turn'}});return {turn:{id:'turn'}}}
    return {}
  }
  notify(){} close(){}
} }))
import { AssistantService } from './assistant'
import { academicAssistantConfig } from './assistant-config'
let root:string, service:AssistantService, db:DatabaseService
beforeEach(async () => {
  fake.calls=[];fake.errors={};fake.account={type:'chatgpt',planType:'plus'}
  root=fs.mkdtempSync(path.join(os.tmpdir(),'assistant-service-'))
  db=await DatabaseService.create(path.join(root,'db.sqlite'))
  service=new AssistantService(root,db,vi.fn())
})
afterEach(() => {service.close();fs.rmSync(root,{recursive:true,force:true})})
describe('Codex assistant lifecycle', () => {
  it('disables inherited external tools in this conversation without editing global config', () => {
    const config={mcp_servers:{node_repl:{command:'private-command',args:['--stdio'],env:{TEST:'value'},tool_timeout_sec:null},'server.with.dots':{url:'https://example.test/mcp'}},plugins:{'example@market':{enabled:true}},apps:{example:{enabled:true}}}
    const overrides=academicAssistantConfig(config)
    expect(overrides).toMatchObject({'features.shell_tool':false,'agents.enabled':false,'web_search':'disabled',
      mcp_servers:{node_repl:{enabled:false},'server.with.dots':{enabled:false}},
      plugins:{'example@market':{enabled:false}},apps:{example:{enabled:false}}})
    expect(Object.keys(overrides)).not.toContain('mcp_servers."node_repl".enabled')
    expect(config.mcp_servers.node_repl).not.toHaveProperty('enabled')
    expect(JSON.stringify(overrides)).not.toContain('tool_timeout_sec')
    expect(config.plugins['example@market'].enabled).toBe(true)
  })
  it('uses subscription authentication and disables environment access on threads and turns', async () => {
    await service.send({text:'Hello',page:'calendar'})
    expect(service.snapshot()).toMatchObject({status:'ready',busy:true,plan:'plus'})
    const thread=fake.calls.find(c=>c.method==='thread/start').params
    expect(thread).toMatchObject({sandbox:'read-only',approvalPolicy:'never',environments:[]})
    expect(thread.cwd).toContain('assistant-workspace');expect(thread.dynamicTools.length).toBeGreaterThan(5)
    expect(fake.calls.find(c=>c.method==='turn/start').params.environments).toEqual([])
    await expect(service.send({text:'Second'})).rejects.toThrow('等待')
  })
  it('streams text without duplicating final messages and persists history for resume', async () => {
    await service.send({text:'Hello'})
    fake.notification('item/agentMessage/delta',{threadId:'t',itemId:'m',delta:'你好'})
    fake.notification('item/completed',{threadId:'t',item:{id:'m',type:'agentMessage',text:'你好。'}})
    fake.notification('turn/completed',{threadId:'t',turn:{id:'turn',status:'completed'}})
    expect(service.snapshot().messages.filter(m=>m.role==='assistant')).toEqual([{id:'m',role:'assistant',text:'你好。'}])
    service.close();service=new AssistantService(root,db,vi.fn())
    await service.send({text:'Continue'})
    expect(fake.calls.some(c=>c.method==='thread/resume')).toBe(true)
  })
  it('recovers an occupied persisted writer while retaining messages and submitting the new turn once', async () => {
    await service.send({text:'First'})
    fake.notification('item/completed',{threadId:'t',item:{id:'m',type:'agentMessage',text:'已回答'}})
    fake.notification('turn/completed',{threadId:'t',turn:{id:'turn'}})
    service.close();service=new AssistantService(root,db,vi.fn())
    fake.calls=[];fake.errors['thread/resume']=new Error('thread t already has an active writer')
    await service.send({text:'Continue'})
    expect(fake.calls.filter(c=>c.method==='thread/fork')).toHaveLength(1)
    expect(fake.calls.find(c=>c.method==='thread/fork').params).toMatchObject({threadId:'t',sandbox:'read-only',approvalPolicy:'never',excludeTurns:true})
    expect(fake.calls.filter(c=>c.method==='turn/start')).toHaveLength(1)
    expect(service.snapshot().messages.map(m=>m.text)).toEqual(['First','已回答','Continue'])
    fake.notification('turn/completed',{threadId:'t',turn:{id:'turn'}})
    await service.send({text:'Next'})
    expect(fake.calls.filter(c=>c.method==='thread/fork')).toHaveLength(1)
    expect(fake.calls.filter(c=>c.method==='turn/start')).toHaveLength(2)
  })
  it('does not recover unrelated resume errors or replay a submitted turn', async () => {
    service.close()
    fs.writeFileSync(path.join(root,'assistant-chat.json'),JSON.stringify({threadId:'t',messages:[]}))
    service=new AssistantService(root,db,vi.fn())
    fake.errors['thread/resume']=new Error('Invalid configuration')
    await expect(service.send({text:'Hello'})).rejects.toThrow('Invalid configuration')
    expect(fake.calls.some(c=>c.method==='thread/fork'||c.method==='turn/start')).toBe(false)
    delete fake.errors['thread/resume']
    fake.errors['turn/start']=new Error('thread t already has an active writer')
    await expect(service.send({text:'Hello'})).rejects.toThrow('active writer')
    expect(fake.calls.filter(c=>c.method==='turn/start')).toHaveLength(1)
    expect(fake.calls.some(c=>c.method==='thread/fork')).toBe(false)
  })
  it('ignores late notifications and disconnects from a replaced connection', async () => {
    await service.send({text:'First'})
    const oldNotify=fake.notification,oldDisconnect=fake.disconnected,oldTool=fake.serverRequest
    oldDisconnect(new Error('断线'))
    await service.send({text:'Second'})
    oldNotify('turn/completed',{threadId:'t',turn:{id:'turn'}})
    oldDisconnect(new Error('旧连接断线'))
    expect(service.snapshot()).toMatchObject({busy:true,status:'ready'})
    await expect(oldTool('item/tool/call',{threadId:'t',tool:'get_academic_context',arguments:{}})).rejects.toThrow('过期')
  })
  it('returns tool failures as failures, and denies unrelated calls', async () => {
    await service.send({text:'Test'})
    const response=await fake.serverRequest('item/tool/call',{threadId:'t',turnId:'turn',tool:'set_event_status',arguments:{eventId:'unknown',status:'done'}})
    expect(response.success).toBe(false)
    await expect(fake.serverRequest('item/tool/call',{threadId:'other',tool:'get_academic_context',arguments:{}})).rejects.toThrow('当前对话')
    expect(await fake.serverRequest('item/permissions/requestApproval',{})).toEqual({permissions:{},scope:'turn'})
    await expect(fake.serverRequest('item/tool/call',{threadId:'t',turnId:'old-turn',tool:'get_academic_context',arguments:{}})).rejects.toThrow('当前对话')
  })
  it('refuses API key authentication and clearly reports missing ChatGPT login', async () => {
    fake.account={type:'apiKey'}
    await expect(service.send({text:'Hello'})).rejects.toThrow('API Key')
    expect(fake.calls.some(c=>c.method==='turn/start')).toBe(false)
    fake.account=null
    expect((await service.connect()).status).toBe('login_required')
    expect(service.snapshot().busy).toBe(false)
  })
  it('interrupts a turn and retains history until a new conversation is requested', async () => {
    await service.send({text:'Hello'});await service.cancel()
    expect(fake.calls.find(c=>c.method==='turn/interrupt').params).toEqual({threadId:'t',turnId:'turn'})
    await expect(fake.serverRequest('item/tool/call',{threadId:'t',turnId:'turn',tool:'get_academic_context',arguments:{}})).rejects.toThrow('停止')
    expect(()=>service.newConversation()).toThrow('停止')
    fake.notification('turn/completed',{threadId:'t',turn:{id:'turn',status:'interrupted'}})
    expect(service.newConversation().messages).toEqual([])
  })
})
