import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it, vi } from 'vitest'
const fake=vi.hoisted(() => ({ process:null as any, options:null as any }))
vi.mock('node:child_process',()=>({spawn:(_exe:any,_args:any,options:any)=>{fake.options=options;return fake.process}}))
import { CodexRpc } from './codex-rpc'
function client(notify=vi.fn(),server=vi.fn().mockResolvedValue({success:true}),disconnected=vi.fn()) {
  const process=new EventEmitter() as any
  process.stdin=new PassThrough();process.stdout=new PassThrough();process.stderr=new PassThrough();process.kill=vi.fn()
  fake.process=process
  const writes:string[]=[]
  process.stdin.on('data',(data:Buffer)=>writes.push(data.toString()))
  const rpc=new CodexRpc('codex','test-workspace',notify,server,disconnected)
  return {rpc,process,writes,notify,server,disconnected}
}
afterEach(()=>vi.useRealTimers())
describe('Codex stdio transport',()=>{
  it('matches responses by ID even when notifications and invalid lines interleave',async()=>{
    const c=client();const first=c.rpc.request('one',{}),second=c.rpc.request('two',{})
    c.process.stdout.write('not JSON\n{"method":"notice","params":{"ok":true}}\n{"id":2,"result":"second"}\n{"id":1,"result":"first"}\n')
    expect(await first).toBe('first');expect(await second).toBe('second');expect(c.notify).toHaveBeenCalledWith('notice',{ok:true})
    expect(fake.options.windowsHide).toBe(true);c.rpc.close()
  })
  it('returns dynamic tool results with the server request ID',async()=>{
    const c=client();c.process.stdout.write('{"id":"server-call","method":"item/tool/call","params":{"tool":"get_academic_context"}}\n')
    await vi.waitFor(()=>expect(c.writes.length).toBe(1))
    expect(JSON.parse(c.writes[0])).toEqual({id:'server-call',result:{success:true}});c.rpc.close()
  })
  it('rejects requests on process exit instead of leaving the UI busy forever',async()=>{
    const c=client();const pending=c.rpc.request('one',{})
    const rejected=expect(pending).rejects.toThrow('连接已关闭')
    c.process.emit('exit',1);await rejected
    expect(c.disconnected).toHaveBeenCalledOnce();c.rpc.close()
  })
  it('closes the writer on timeouts instead of allowing uncertain requests to continue',async()=>{
    vi.useFakeTimers();const c=client();const pending=c.rpc.request('slow',{},100)
    const rejected=expect(pending).rejects.toThrow('超时')
    await vi.advanceTimersByTimeAsync(101);await rejected
    expect(c.process.kill).toHaveBeenCalledOnce()
    expect(c.disconnected).toHaveBeenCalledOnce()
    await expect(c.rpc.request('another',{})).rejects.toThrow('连接已关闭')
    c.rpc.close();expect(c.process.kill).toHaveBeenCalledOnce()
  })
  it('surfaces protocol errors without closing a healthy transport',async()=>{
    const c=client()
    const bad=c.rpc.request('bad',{})
    c.process.stdout.write('{"id":1,"error":{"message":"unsupported method"}}\n')
    await expect(bad).rejects.toThrow('unsupported method');c.rpc.close()
  })
  it('stops an orphaned child on pipe errors and ignores its late output',async()=>{
    const c=client()
    c.process.stdin.emit('error',new Error('broken pipe'))
    expect(c.process.kill).toHaveBeenCalledOnce()
    c.process.stdout.write('{"method":"notice","params":{}}\n{"id":"tool","method":"item/tool/call","params":{}}\n')
    expect(c.notify).not.toHaveBeenCalled();expect(c.server).not.toHaveBeenCalled()
    expect(c.disconnected).toHaveBeenCalledOnce()
  })
})
