import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('dailyRoutine', {
  getAssistant: () => ipcRenderer.invoke('assistant:get'),
  connectAssistant: () => ipcRenderer.invoke('assistant:connect'),
  sendAssistant: (payload: unknown) => ipcRenderer.invoke('assistant:send', payload),
  cancelAssistant: () => ipcRenderer.invoke('assistant:cancel'),
  newAssistantConversation: () => ipcRenderer.invoke('assistant:new'),
  loginAssistant: () => ipcRenderer.invoke('assistant:login'),
  onAssistantEvent: (callback: (event: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, value: unknown) => callback(value)
    ipcRenderer.on('assistant:event', listener)
    return () => { ipcRenderer.removeListener('assistant:event', listener) }
  },
  getState: () => ipcRenderer.invoke('db:get-state'),
  savePlannerTasks: (tasks: unknown) => ipcRenderer.invoke('db:save-planner-tasks', tasks),
  deletePlannerTask: (id: string) => ipcRenderer.invoke('db:delete-planner-task', id),
  onQuickCapture: (callback: () => void) => {
    const listener = () => callback()
    ipcRenderer.on('planner:quick-capture', listener)
    return () => { ipcRenderer.removeListener('planner:quick-capture', listener) }
  },
  saveCourse: (course: unknown) => ipcRenderer.invoke('db:save-course', course),
  deleteCourse: (id: string) => ipcRenderer.invoke('db:delete-course', id),
  saveEvent: (event: unknown) => ipcRenderer.invoke('db:save-event', event),
  saveEventStatus: (payload: unknown) => ipcRenderer.invoke('db:save-event-status', payload),
  deleteEvent: (id: string) => ipcRenderer.invoke('db:delete-event', id),
  saveSyllabus: (syllabus: unknown) => ipcRenderer.invoke('db:save-syllabus', syllabus),
  saveGradingItems: (payload: unknown) => ipcRenderer.invoke('db:save-grading-items', payload),
  saveSchedule: (payload: unknown) => ipcRenderer.invoke('db:save-schedule', payload),
  saveEventPlans: (payload: unknown) => ipcRenderer.invoke('db:save-event-plans', payload),
  recognizeScheduleImage: (payload: unknown) => ipcRenderer.invoke('schedule:recognize-image', payload),
  saveDetected: (item: unknown) => ipcRenderer.invoke('db:save-detected', item),
  resolveDetected: (payload: unknown) => ipcRenderer.invoke('db:resolve-detected', payload),
  saveSetting: (payload: unknown) => ipcRenderer.invoke('db:save-setting', payload),
  getWindowPreferences: () => ipcRenderer.invoke('window:get-preferences'),
  previewWindowZoom: (value: number) => ipcRenderer.invoke('window:preview-zoom', value),
  resetDemo: () => ipcRenderer.invoke('db:reset-demo'),
  chooseSyllabus: () => ipcRenderer.invoke('file:choose-syllabus'),
  openPath: (path: string) => ipcRenderer.invoke('file:open-path', path),
  openExternalUrl: (url: string) => ipcRenderer.invoke('file:open-external-url', url),
  getDataPath: () => ipcRenderer.invoke('db:get-path'),
  getBrightspaceStatus: (baseUrl: string) => ipcRenderer.invoke('brightspace:status', baseUrl),
  connectBrightspace: (baseUrl: string) => ipcRenderer.invoke('brightspace:connect', baseUrl),
  disconnectBrightspace: (baseUrl: string) => ipcRenderer.invoke('brightspace:disconnect', baseUrl),
  getBrightspaceLogPath: () => ipcRenderer.invoke('brightspace:get-log-path'),
  syncBrightspace: (baseUrl: string) => ipcRenderer.invoke('brightspace:sync', baseUrl),
  getGradescopeStatus: () => ipcRenderer.invoke('gradescope:status'),
  connectGradescope: () => ipcRenderer.invoke('gradescope:connect'),
  disconnectGradescope: () => ipcRenderer.invoke('gradescope:disconnect'),
  getGradescopeLogPath: () => ipcRenderer.invoke('gradescope:get-log-path'),
  syncGradescope: () => ipcRenderer.invoke('gradescope:sync'),
  getGradescopeAutoLoginStatus: () => ipcRenderer.invoke('gradescope:auto-login-status'),
  configureGradescopeAutoLogin: (credentials: unknown) => ipcRenderer.invoke('gradescope:configure-auto-login', credentials),
  disableGradescopeAutoLogin: () => ipcRenderer.invoke('gradescope:disable-auto-login'),
  onGradescopeStatus: (onChange: (status: unknown) => void) => {
    const change = (_event: Electron.IpcRendererEvent, status: unknown) => onChange(status)
    ipcRenderer.on('gradescope:status-changed', change)
    return () => { ipcRenderer.removeListener('gradescope:status-changed', change) }
  },
  onBrightspaceStatus: (onChange: (status: unknown) => void) => {
    const change = (_event: Electron.IpcRendererEvent, status: unknown) => onChange(status)
    ipcRenderer.on('brightspace:status-changed', change)
    return () => { ipcRenderer.removeListener('brightspace:status-changed', change) }
  },
  onBrightspaceSync: (onComplete: (result: unknown) => void, onError: (message: string) => void) => {
    const complete = (_event: Electron.IpcRendererEvent, result: unknown) => onComplete(result)
    const error = (_event: Electron.IpcRendererEvent, message: string) => onError(message)
    ipcRenderer.on('brightspace:sync-complete', complete)
    ipcRenderer.on('brightspace:sync-error', error)
    return () => {
      ipcRenderer.removeListener('brightspace:sync-complete', complete)
      ipcRenderer.removeListener('brightspace:sync-error', error)
    }
  },
  onGradescopeSync: (onComplete: (result: unknown) => void, onError: (message: string) => void) => {
    const complete = (_event: Electron.IpcRendererEvent, result: unknown) => onComplete(result)
    const error = (_event: Electron.IpcRendererEvent, message: string) => onError(message)
    ipcRenderer.on('gradescope:sync-complete', complete)
    ipcRenderer.on('gradescope:sync-error', error)
    return () => {
      ipcRenderer.removeListener('gradescope:sync-complete', complete)
      ipcRenderer.removeListener('gradescope:sync-error', error)
    }
  }
})
