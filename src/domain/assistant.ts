import type { Page } from './types'
export interface AssistantMessage { id:string; role:'user'|'assistant'|'action'; text:string }
export interface AssistantSnapshot {
  status:'disconnected'|'connecting'|'ready'|'login_required'|'error'
  error?:string; busy:boolean; plan?:string; messages:AssistantMessage[]
}
export type AssistantEvent = ({ type:'snapshot' } & AssistantSnapshot)
  | { type:'state-changed' } | { type:'navigate'; page:Page; courseId?:string }
