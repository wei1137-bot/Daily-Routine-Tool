import type { AcademicEvent, AppState, BrightspaceStatus, BrightspaceSyncResult, Course, CourseMeeting, DetectedEvent, GradescopeAutoLoginStatus, GradescopeStatus, GradescopeSyncResult, GradingItem, ScheduleRecognition, SyllabusInfo } from './domain/types'
import type { AssistantEvent, AssistantSnapshot } from './domain/assistant'
import type { PlannerTask } from './domain/types'

declare global {
  interface Window {
    dailyRoutine: {
      getAssistant(): Promise<AssistantSnapshot>
      connectAssistant(): Promise<AssistantSnapshot>
      sendAssistant(payload: { text:string; page:string; courseId?:string }): Promise<AssistantSnapshot>
      cancelAssistant(): Promise<AssistantSnapshot>
      newAssistantConversation(): Promise<AssistantSnapshot>
      loginAssistant(): Promise<AssistantSnapshot>
      onAssistantEvent(callback:(event:AssistantEvent) => void): () => void
      getState(): Promise<AppState>
      savePlannerTasks(tasks: PlannerTask[]): Promise<AppState>
      deletePlannerTask(id: string): Promise<AppState>
      onQuickCapture(callback: () => void): () => void
      saveCourse(course: Course): Promise<AppState>
      deleteCourse(id: string): Promise<AppState>
      saveEvent(event: AcademicEvent): Promise<AppState>
      saveEventStatus(payload: Pick<AcademicEvent, 'id' | 'status'>): Promise<AppState>
      deleteEvent(id: string): Promise<AppState>
      saveSyllabus(syllabus: SyllabusInfo): Promise<AppState>
      saveGradingItems(payload: { courseId: string; items: GradingItem[]; gradingMode: 'percentage' | 'points'; target: number }): Promise<AppState>
      saveSchedule(payload: { meetings: CourseMeeting[]; deletedIds: string[] }): Promise<AppState>
      saveEventPlans(payload: { plans: Array<{ eventId: string; plannedDate: string | null }> }): Promise<AppState>
      recognizeScheduleImage(payload: { bytes: Uint8Array; name: string }): Promise<ScheduleRecognition>
      saveDetected(item: DetectedEvent): Promise<AppState>
      resolveDetected(payload: { id: string; action: 'confirm' | 'ignored'; event?: AcademicEvent }): Promise<AppState>
      saveSetting(payload: { key: string; value: string | boolean }): Promise<AppState>
      getWindowPreferences(): Promise<{
        platform: string
        currentWidth: number
        currentHeight: number
        defaultWidth: number
        defaultHeight: number
        zoomPercent: number
      }>
      previewWindowZoom(value: number): Promise<number>
      resetDemo(): Promise<AppState>
      chooseSyllabus(): Promise<{ filePath: string; fileName: string } | null>
      openPath(path: string): Promise<string>
      openExternalUrl(url: string): Promise<void>
      getDataPath(): Promise<string>
      getBrightspaceStatus(baseUrl: string): Promise<BrightspaceStatus>
      connectBrightspace(baseUrl: string): Promise<BrightspaceStatus>
      disconnectBrightspace(baseUrl: string): Promise<BrightspaceStatus>
      getBrightspaceLogPath(): Promise<string>
      syncBrightspace(baseUrl: string): Promise<BrightspaceSyncResult>
      onBrightspaceStatus(onChange: (status: BrightspaceStatus) => void): () => void
      onBrightspaceSync(onComplete: (result: BrightspaceSyncResult) => void, onError: (message: string) => void): () => void
      getGradescopeStatus(): Promise<GradescopeStatus>
      connectGradescope(): Promise<GradescopeStatus>
      disconnectGradescope(): Promise<GradescopeStatus>
      getGradescopeLogPath(): Promise<string>
      syncGradescope(): Promise<GradescopeSyncResult>
      getGradescopeAutoLoginStatus(): Promise<GradescopeAutoLoginStatus>
      configureGradescopeAutoLogin(credentials: { email: string; password: string }): Promise<GradescopeAutoLoginStatus>
      disableGradescopeAutoLogin(): Promise<GradescopeAutoLoginStatus>
      onGradescopeStatus(onChange: (status: GradescopeStatus) => void): () => void
      onGradescopeSync(onComplete: (result: GradescopeSyncResult) => void, onError: (message: string) => void): () => void
    }
  }
}

export {}
