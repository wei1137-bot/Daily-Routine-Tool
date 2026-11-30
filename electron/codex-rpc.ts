import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'

export function findCodexExecutable(): string {
  const names = process.platform === 'win32' ? ['codex.exe'] : ['codex']
  const directories = (process.env.PATH || '').split(path.delimiter)
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    const root = path.join(process.env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin')
    try {
      directories.push(...fs.readdirSync(root).map((name) => path.join(root, name))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs))
    } catch { /* The desktop app is optional. */ }
  } else {
    directories.push('/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin'))
  }
  for (const directory of directories) for (const name of names) {
    const candidate = path.join(directory, name)
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate
  }
  throw new Error('没有找到 Codex。请先安装或打开 Codex 桌面版，或安装 Codex CLI 后重试。')
}

export class CodexRpc {
  private process: ChildProcessWithoutNullStreams
  private sequence = 0
  private pending = new Map<number, { resolve:(value:any) => void; reject:(error:Error) => void; timer:NodeJS.Timeout }>()
  private closed = false
  constructor(executable: string, cwd: string, private readonly notification:(method:string, params:any) => void,
    private readonly serverRequest:(method:string, params:any) => Promise<unknown>, private readonly disconnected:(error:Error) => void) {
    this.process = spawn(executable, ['app-server', '--stdio'], { cwd, windowsHide:true, stdio:'pipe' })
    // Drain stderr without exposing authentication/configuration diagnostics to the renderer.
    this.process.stderr.on('data', () => undefined)
    createInterface({ input:this.process.stdout }).on('line', (line) => {
      if (this.closed) return
      let message:any
      try { message = JSON.parse(line) } catch { return }
      if (message.method && message.id !== undefined) {
        void this.serverRequest(message.method, message.params).then(
          (result) => this.write({ id:message.id, result }),
          (error) => this.write({ id:message.id, error:{ code:-32603, message:error instanceof Error ? error.message : String(error) } }))
      } else if (message.method) this.notification(message.method, message.params)
      else {
        const pending = this.pending.get(message.id)
        if (!pending) return
        clearTimeout(pending.timer); this.pending.delete(message.id)
        if (message.error) pending.reject(new Error(message.error.message || 'Codex 请求失败'))
        else pending.resolve(message.result)
      }
    })
    this.process.stdin.on('error', (error) => this.fail(error))
    this.process.stdout.on('end', () => this.fail(new Error('Codex 连接已关闭，请重新连接。')))
    this.process.on('error', (error) => this.fail(error))
    this.process.on('exit', () => this.fail(new Error('Codex 连接已关闭，请重新连接。')))
  }
  private write(message:unknown) {
    if (!this.closed) this.process.stdin.write(`${JSON.stringify(message)}\n`)
  }
  request(method:string, params:unknown, timeout=60000):Promise<any> {
    if (this.closed) return Promise.reject(new Error('Codex 连接已关闭。'))
    const id = ++this.sequence
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error(`Codex 请求超时：${method}；请重新连接后确认上一条请求的结果。`)), timeout)
      this.pending.set(id, { resolve, reject, timer }); this.write({ id, method, params })
    })
  }
  notify(method:string, params:unknown = {}) { this.write({ method, params }) }
  private fail(error:Error) {
    if (this.closed) return
    this.closed = true
    // A broken pipe does not guarantee app-server exited. Stop only our child
    // so it cannot retain a thread writer after the service reconnects.
    this.process.kill()
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error) }
    this.pending.clear(); this.disconnected(error)
  }
  close() { this.fail(new Error('Codex 连接已关闭。')) }
}
