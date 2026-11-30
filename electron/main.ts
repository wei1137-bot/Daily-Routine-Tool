import path from 'node:path'
import fs from 'node:fs'
import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, session, shell, Tray } from 'electron'
import { DatabaseService } from './database'
import { AssistantService } from './assistant'
import { BRIGHTSPACE_SESSION_PARTITION, BrightspaceService } from './brightspace'
import { GRADESCOPE_SESSION_PARTITION, GradescopeService } from './gradescope'
import { recognizeScheduleImage } from './schedule-ocr'
import { CredentialStore } from './credential-store'
import { canonicalAppDataRoot, prepareStableUserData } from './user-data'
import { trayLabels } from './tray-menu'
import { macApplicationMenuTemplate } from './app-menu'
import { appZoomPercent, hidesMainWindowOnClose, mainWindowDevToolsEnabled, MINIMUM_WINDOW_SIZE, resolveWindowSize, usesMacApplicationMenu } from './platform'
import { assertTesseractLanguageData, runtimeAssetPath, tesseractLanguagePath } from './runtime-resources'
import { refreshDue } from './refresh-schedule'

let database: DatabaseService
let assistant: AssistantService
let brightspace: BrightspaceService
let gradescope: GradescopeService
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let quitPrepared = false
let quitPreparation: Promise<void> | null = null
let brightspaceSyncInFlight: Promise<ReturnType<DatabaseService['importBrightspace']>> | null = null
let brightspaceKeepAliveInFlight: Promise<void> | null = null
let gradescopeSyncInFlight: Promise<ReturnType<DatabaseService['importGradescope']>> | null = null
let dailyRefreshTimer: NodeJS.Timeout | null = null
let gradescopeSessionTimer: NodeJS.Timeout | null = null
let gradescopeSessionCheckInFlight: Promise<void> | null = null
const GRADESCOPE_SESSION_CHECK_MS = 15 * 60 * 1000
const DAILY_REFRESH_CHECK_MS = 60 * 60 * 1000

function writeStartupDiagnostic(message: string) {
  try {
    const logPath = path.join(app.getPath('logs'), 'startup.log')
    fs.mkdirSync(path.dirname(logPath), { recursive: true })
    fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${message}\n`)
  } catch { /* Startup diagnostics must never prevent the app from opening. */ }
}

const resourceContext = () => ({
  isPackaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appRoot: path.join(__dirname, '..')
})

const assetPath = (name: string) => runtimeAssetPath(name, resourceContext())

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return false
  mainWindow.show()
  if (mainWindow.isMinimized()) mainWindow.restore()
  mainWindow.focus()
  return true
}

async function showOrCreateWindow() {
  if (!showWindow() && database) await createWindow()
}

async function prepareToQuit() {
  isQuitting = true
  assistant?.close()
  globalShortcut.unregisterAll()
  if (dailyRefreshTimer) clearInterval(dailyRefreshTimer)
  if (gradescopeSessionTimer) clearInterval(gradescopeSessionTimer)
  if (app.isReady()) {
    await Promise.allSettled([
      session.fromPartition(BRIGHTSPACE_SESSION_PARTITION).flushStorageData(),
      session.fromPartition(GRADESCOPE_SESSION_PARTITION).flushStorageData()
    ])
  }
  quitPrepared = true
}

function requestQuit() {
  if (quitPrepared) { app.quit(); return }
  quitPreparation ??= prepareToQuit()
  void quitPreparation.finally(() => app.quit())
}

async function createWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) { showWindow(); return }
  const settings = database.getState().settings
  const windowSize = resolveWindowSize(settings, process.platform, screen.getPrimaryDisplay().workAreaSize)
  const allowMainWindowDevTools = mainWindowDevToolsEnabled()
  mainWindow = new BrowserWindow({
    ...windowSize,
    center: process.platform === 'darwin',
    minWidth: MINIMUM_WINDOW_SIZE.width,
    minHeight: MINIMUM_WINDOW_SIZE.height,
    icon: assetPath(process.platform === 'win32' ? 'icon.ico' : 'app-icon.png'),
    backgroundColor: '#f7f8fa',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      zoomFactor: appZoomPercent(settings.appZoomPercent) / 100,
      // A docked DevTools pane shrinks the renderer and appears as a large blank
      // block when its frontend fails to load. Keep it opt-in in every build.
      devTools: allowMainWindowDevTools
    }
  })
  if (!allowMainWindowDevTools) {
    mainWindow.webContents.on('devtools-opened', () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.closeDevTools()
    })
  }
  if (!usesMacApplicationMenu()) mainWindow.setMenuBarVisibility(false)
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.on('close', (event) => {
    if (!isQuitting && hidesMainWindowOnClose()) { event.preventDefault(); mainWindow?.hide() }
  })
  mainWindow.on('closed', () => { mainWindow = null })
  if (process.env.VITE_DEV_SERVER_URL) await mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL)
  else await mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'))
}

function getWindowPreferences() {
  const settings = database.getState().settings
  const defaultSize = resolveWindowSize(settings, process.platform, screen.getPrimaryDisplay().workAreaSize)
  const [currentWidth, currentHeight] = mainWindow && !mainWindow.isDestroyed()
    ? mainWindow.getSize()
    : [defaultSize.width, defaultSize.height]
  return {
    platform: process.platform,
    currentWidth,
    currentHeight,
    defaultWidth: defaultSize.width,
    defaultHeight: defaultSize.height,
    zoomPercent: appZoomPercent(settings.appZoomPercent)
  }
}

function createTray() {
  if (tray) return
  const isMac = usesMacApplicationMenu()
  // macOS template images use the alpha channel as the complete silhouette. The
  // normal artwork includes a dark outline, so using it here makes the menu-bar
  // glyph much heavier than neighboring icons. A dedicated outline-free 1x/2x
  // template pair preserves the regular Windows tray icon unchanged.
  const sourceImage = nativeImage.createFromPath(assetPath(isMac ? 'tray-iconTemplate.png' : 'app-icon.png'))
  const trayImage = isMac ? sourceImage : sourceImage.resize({ width: 20, height: 20 })
  if (isMac) trayImage.setTemplateImage(true)
  tray = new Tray(trayImage)
  tray.setToolTip('Daily Routine')
  updateTrayMenu()
  if (!usesMacApplicationMenu()) {
    tray.on('click', () => { void showOrCreateWindow() })
    tray.on('double-click', () => { void showOrCreateWindow() })
  }
}

function updateTrayMenu(language = database.getState().settings.language) {
  if (!tray) return
  const labels = trayLabels(language)
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: labels.open, click: () => { void showOrCreateWindow() } },
    { type: 'separator' },
    { label: labels.quit, click: requestQuit }
  ]))
}

function runBrightspaceSync(baseUrl: string, allowInteractiveRecovery = false) {
  if (brightspaceSyncInFlight) return brightspaceSyncInFlight
  const timezone = database.getState().settings.defaultTimezone ?? 'America/Indiana/Indianapolis'
  brightspaceSyncInFlight = brightspace.sync(baseUrl, timezone, { allowInteractiveRecovery }).then((payload) => {
    const result = database.importBrightspace(payload)
    brightspace.recordImportSummary(result.summary)
    return result
  }).finally(() => { brightspaceSyncInFlight = null })
  return brightspaceSyncInFlight
}

async function autoSyncBrightspace() {
  const settings = database.getState().settings
  const baseUrl = settings.brightspaceBaseUrl
  if (!baseUrl) return
  try {
    const result = await runBrightspaceSync(baseUrl)
    mainWindow?.webContents.send('brightspace:sync-complete', result)
  } catch (error) {
    mainWindow?.webContents.send('brightspace:sync-error', error instanceof Error ? error.message : String(error))
  }
}

function maintainBrightspaceSession(baseUrl: string): Promise<void> {
  if (brightspaceKeepAliveInFlight || brightspaceSyncInFlight) {
    return brightspaceKeepAliveInFlight ?? Promise.resolve()
  }
  brightspaceKeepAliveInFlight = brightspace.getStatus(baseUrl).then(async (status) => {
    if (!status.connected) return
    const refreshed = await brightspace.keepAlive(baseUrl)
    mainWindow?.webContents.send('brightspace:status-changed', refreshed)
  }).catch(async (error) => {
    writeStartupDiagnostic(`Brightspace session maintenance failed: ${error instanceof Error ? error.name : 'Unknown error'}`)
    const status = await brightspace.getStatus(baseUrl).catch(() => null)
    if (status) mainWindow?.webContents.send('brightspace:status-changed', status)
  }).finally(() => { brightspaceKeepAliveInFlight = null })
  return brightspaceKeepAliveInFlight
}

function runGradescopeSync() {
  if (gradescopeSyncInFlight) return gradescopeSyncInFlight
  const state = database.getState()
  const timezone = state.settings.defaultTimezone ?? 'America/Indiana/Indianapolis'
  gradescopeSyncInFlight = gradescope.sync(timezone, state.courses.map((course) => ({
    code: String(course.code ?? ''), name: String(course.name ?? '')
  }))).then((payload) => {
    const result = database.importGradescope(payload)
    gradescope.recordImportSummary(result.summary)
    return result
  }).finally(() => { gradescopeSyncInFlight = null })
  return gradescopeSyncInFlight
}

async function autoSyncGradescope() {
  if (database.getState().settings.gradescopeAutoSync !== 'true') return
  try {
    const result = await runGradescopeSync()
    mainWindow?.webContents.send('gradescope:sync-complete', result)
  } catch (error) {
    mainWindow?.webContents.send('gradescope:sync-error', error instanceof Error ? error.message : String(error))
  }
}

function maintainGradescopeSession(): Promise<void> {
  if (gradescopeSessionCheckInFlight) return gradescopeSessionCheckInFlight
  const autoSync = database.getState().settings.gradescopeAutoSync
  if (autoSync === 'false' || (autoSync !== 'true' && !gradescope.getAutoLoginStatus().enabled)) {
    return Promise.resolve()
  }
  gradescopeSessionCheckInFlight = gradescope.getStatus().then((status) => {
    // Disconnect may have been requested while the check was running.
    if (database.getState().settings.gradescopeAutoSync !== 'false') {
      mainWindow?.webContents.send('gradescope:status-changed', status)
    }
  }).catch((error) => {
    writeStartupDiagnostic(`Gradescope session maintenance failed: ${error instanceof Error ? error.name : 'Unknown error'}`)
  }).finally(() => { gradescopeSessionCheckInFlight = null })
  return gradescopeSessionCheckInFlight
}

async function runDailyRefresh() {
  const settings = database.getState().settings
  const jobs: Promise<void>[] = []
  const stamp = new Date().toISOString()
  if (settings.brightspaceBaseUrl) {
    if (refreshDue([settings.brightspaceLastAutoSyncAttemptAt, settings.brightspaceLastSyncAt])) {
      database.saveSetting({ key: 'brightspaceLastAutoSyncAttemptAt', value: stamp })
      jobs.push(autoSyncBrightspace())
    } else {
      jobs.push(maintainBrightspaceSession(settings.brightspaceBaseUrl))
    }
  }
  if (settings.gradescopeAutoSync === 'true' && refreshDue([
    settings.gradescopeLastAutoSyncAttemptAt,
    settings.gradescopeLastSyncAt
  ])) {
    database.saveSetting({ key: 'gradescopeLastAutoSyncAttemptAt', value: stamp })
    jobs.push(autoSyncGradescope())
  }
  await Promise.all(jobs)
}

const electronAppDataPath = app.getPath('appData')
const electronHomePath = app.getPath('home')
const canonicalDataRoot = canonicalAppDataRoot(
  electronAppDataPath,
  electronHomePath,
  process.platform,
  process.env.APPDATA
)
const userData = prepareStableUserData(canonicalDataRoot)
app.setPath('userData', userData.stablePath)
const hasLock = app.requestSingleInstanceLock()
writeStartupDiagnostic(`module loaded; single-instance lock=${hasLock ? 'acquired' : 'unavailable'}`)
writeStartupDiagnostic(`data paths; electronAppData=${electronAppDataPath}; electronHome=${electronHomePath}; environmentAppData=${process.env.APPDATA ?? 'unset'}; canonicalRoot=${canonicalDataRoot}; userData=${userData.stablePath}`)
if (userData.databaseMigrated) writeStartupDiagnostic(`migrated legacy database from ${userData.legacyDatabase}`)
if (!hasLock) { isQuitting = true; app.quit() }
else {
  app.setAppUserModelId('com.dailyroutine.desktop')
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--quit-for-update')) requestQuit()
    else void showOrCreateWindow()
  })
  app.whenReady().then(async () => {
    if (usesMacApplicationMenu()) {
      Menu.setApplicationMenu(Menu.buildFromTemplate(macApplicationMenuTemplate(app.isPackaged)))
      // macOS 26 puts legacy foreground-only ICNS artwork on a gray rounded tile.
      // Override the running Dock tile with the original transparent mark in both
      // development and packaged builds so only the K glyph is visible.
      app.dock?.setIcon(assetPath('logo.png'))
    }
    const databasePath = userData.stableDatabase
    database = await DatabaseService.create(databasePath)
    assistant = new AssistantService(app.getPath('userData'), database, (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('assistant:event', event)
    })
    const initialState = database.getState()
    writeStartupDiagnostic(`database opened; path=${databasePath}; courses=${initialState.courses.length}; meetings=${initialState.meetings.length}; events=${initialState.events.length}; language=${initialState.settings.language ?? 'unset'}`)
    brightspace = new BrightspaceService(
      path.join(userData.stablePath, 'brightspace.log'),
      path.join(app.getPath('userData'), 'brightspace-syllabi')
    )
    gradescope = new GradescopeService(
      path.join(userData.stablePath, 'gradescope.log'),
      new CredentialStore(path.join(app.getPath('userData'), 'gradescope-credentials.json'))
    )
    createTray()
    await createWindow()
    const quickCaptureRegistered = globalShortcut.register('CommandOrControl+Shift+Space', () => {
      void showOrCreateWindow().then(() => mainWindow?.webContents.send('planner:quick-capture'))
    })
    if (!quickCaptureRegistered) writeStartupDiagnostic('Quick capture shortcut unavailable; use the My agenda sidebar entry.')
    void maintainGradescopeSession()
    gradescopeSessionTimer = setInterval(() => { void maintainGradescopeSession() }, GRADESCOPE_SESSION_CHECK_MS)
    void runDailyRefresh()
    dailyRefreshTimer = setInterval(() => { void runDailyRefresh() }, DAILY_REFRESH_CHECK_MS)
  }).catch((error) => {
    const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error)
    try {
      writeStartupDiagnostic(message)
    } catch { /* Avoid hiding the original startup failure. */ }
    console.error('Daily Routine startup failed:', error)
    app.quit()
  })
}
app.on('before-quit', (event) => {
  if (quitPrepared) return
  event.preventDefault()
  requestQuit()
})
app.on('window-all-closed', () => { /* Windows stays in the tray; macOS stays available from the Dock/menu bar. */ })
app.on('activate', () => { void showOrCreateWindow() })

ipcMain.handle('db:get-state', () => database.getState())
ipcMain.handle('db:save-planner-tasks', (_e, value) => database.savePlannerTasks(value))
ipcMain.handle('db:delete-planner-task', (_e, id) => database.deletePlannerTask(id))
ipcMain.handle('assistant:get', () => assistant.snapshot())
ipcMain.handle('assistant:connect', () => assistant.connect())
ipcMain.handle('assistant:send', (_e, payload) => assistant.send(payload))
ipcMain.handle('assistant:cancel', () => assistant.cancel())
ipcMain.handle('assistant:new', () => assistant.newConversation())
ipcMain.handle('assistant:login', async () => { await shell.openExternal(await assistant.login()); return assistant.snapshot() })
ipcMain.handle('db:save-course', (_e, value) => database.saveCourse(value))
ipcMain.handle('db:delete-course', (_e, id) => database.deleteCourse(id))
ipcMain.handle('db:save-event', (_e, value) => database.saveEvent(value))
ipcMain.handle('db:save-event-status', (_e, value) => database.saveEventStatus(value))
ipcMain.handle('db:delete-event', (_e, id) => database.deleteEvent(id))
ipcMain.handle('db:save-syllabus', (_e, value) => database.saveSyllabus(value))
ipcMain.handle('db:save-grading-items', (_e, value) => database.saveGradingItems(value))
ipcMain.handle('db:save-schedule', (_e, value) => database.saveSchedule(value))
ipcMain.handle('db:save-event-plans', (_e, value) => database.saveEventPlans(value))
ipcMain.handle('db:save-detected', (_e, value) => database.saveDetected(value))
ipcMain.handle('db:resolve-detected', (_e, value) => database.resolveDetected(value))
ipcMain.handle('db:save-setting', (_e, value) => {
  const state = database.saveSetting(value)
  if (value?.key === 'language') updateTrayMenu(state.settings.language)
  if (value?.key === 'appZoomPercent' && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(appZoomPercent(value.value) / 100)
  }
  return state
})
ipcMain.handle('window:get-preferences', () => getWindowPreferences())
ipcMain.handle('window:preview-zoom', (_e, value: number) => {
  const zoomPercent = appZoomPercent(value)
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.setZoomFactor(zoomPercent / 100)
  return zoomPercent
})
ipcMain.handle('db:reset-demo', () => {
  const state = database.resetDemo()
  updateTrayMenu(state.settings.language)
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(appZoomPercent(state.settings.appZoomPercent) / 100)
  }
  return state
})
ipcMain.handle('db:get-path', () => database.filePath)
ipcMain.handle('brightspace:status', (_e, baseUrl: string) => brightspace.getStatus(baseUrl))
ipcMain.handle('brightspace:connect', (_e, baseUrl: string) => brightspace.connect(baseUrl))
ipcMain.handle('brightspace:disconnect', (_e, baseUrl: string) => brightspace.disconnect(baseUrl))
ipcMain.handle('brightspace:get-log-path', () => brightspace.logPath)
ipcMain.handle('brightspace:sync', async (_e, baseUrl: string) => {
  return runBrightspaceSync(baseUrl, true)
})
ipcMain.handle('gradescope:status', () => gradescope.getStatus(database.getState().settings.gradescopeAutoSync !== 'false'))
ipcMain.handle('gradescope:connect', () => gradescope.connect())
ipcMain.handle('gradescope:disconnect', async () => {
  database.saveSetting({ key: 'gradescopeAutoSync', value: false })
  const status = await gradescope.disconnect()
  return status
})
ipcMain.handle('gradescope:get-log-path', () => gradescope.logPath)
ipcMain.handle('gradescope:sync', () => runGradescopeSync())
ipcMain.handle('gradescope:auto-login-status', () => gradescope.getAutoLoginStatus())
ipcMain.handle('gradescope:configure-auto-login', async (_e, value: { email: string; password: string }) => {
  try {
    const status = await gradescope.configureAutoLogin(value)
    database.saveSetting({ key: 'gradescopeAutoLogin', value: true })
    database.saveSetting({ key: 'gradescopeAutoSync', value: true })
    return status
  } catch (error) {
    database.saveSetting({ key: 'gradescopeAutoLogin', value: false })
    throw error
  }
})
ipcMain.handle('gradescope:disable-auto-login', () => {
  const status = gradescope.disableAutoLogin()
  database.saveSetting({ key: 'gradescopeAutoLogin', value: false })
  return status
})
ipcMain.handle('file:choose-syllabus', async () => {
  const result = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'PDF syllabus', extensions: ['pdf'] }] })
  if (result.canceled || !result.filePaths[0]) return null
  return { filePath: result.filePaths[0], fileName: path.basename(result.filePaths[0]) }
})
ipcMain.handle('file:open-path', async (_e, filePath: string) => shell.openPath(filePath))
ipcMain.handle('file:open-external-url', async (_e, value: unknown) => {
  if (typeof value !== 'string' || value.length > 8000) throw new Error('链接无效。')
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('链接无效。')
  await shell.openExternal(url.href)
})
ipcMain.handle('schedule:recognize-image', async (_e, payload: { bytes: Uint8Array; name: string }) => {
  const bytes = Buffer.from(payload.bytes)
  if (!bytes.length || bytes.length > 15 * 1024 * 1024) throw new Error('Please choose an image smaller than 15 MB.')
  const englishData = require('@tesseract.js-data/eng') as { langPath: string }
  const langPath = tesseractLanguagePath(resourceContext(), englishData.langPath)
  assertTesseractLanguageData(langPath)
  return recognizeScheduleImage(bytes, payload.name, database.getState().courses.map((course) => String(course.code)), langPath)
})
