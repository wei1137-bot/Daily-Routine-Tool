# Daily Routine

Daily Routine is a local-first personal agenda with course deadlines, syllabi, and academic imports available alongside your daily plans.

## Quick personal agenda

The app opens to **我的日程 / My agenda**, with no course setup required. Type or use Typeless in the capture field, then press Enter to save (Shift+Enter for a new line, one item per line). Parsing happens locally and the preview shows the exact date before saving.

- `周三洗衣服` → Wednesday **of the current Monday–Sunday week**, including when that Wednesday has passed; a past-date label makes this explicit.
- `明天下午三点半见 Alex` → tomorrow, 15:30. Without a time, a plan has only a date.
- `下周一交材料`, `11月20日看展`, `2027-01-02 回家` → explicit calendar dates.
- `整理书桌` → Unscheduled. Dates and times can be added or cleared later.

Personal plans use the computer's local calendar and appear in both the agenda and month calendar. They are stored independently of courses and academic deadlines; syncing or deleting a course does not remove them. Mark plans complete, edit their text/date/time, or delete them from the agenda. The current parser supports the Chinese date expressions above; recurrence and vague dates such as `下个月` require a specific date.

While the app is running, **Ctrl+Shift+Space** (macOS: **⌘+Shift+Space**) opens the app and focuses quick capture, if the shortcut is available. Typeless remains an external dictation input; this app does not record audio itself.

## Current MVP

- Chronological Dashboard grouped into overdue, today, tomorrow, next 7 days, and later
- Today's classes, course-filtered upcoming exams, and hide-completed control
- Course create/edit/delete, consistent course colors, and timezone settings
- Freely editable course notes with local autosave
- Unified event create/edit/delete and three-state status control
- Course Deadlines and Syllabus tabs, including percentage/points grading and score planning
- Weekly timetable with manual editing and local image recognition
- PDF syllabus attachment plus editable summary, policies, office hours, and grading breakdown
- Month calendar with course-specific event markers
- Local deterministic parser for pasted Brightspace activity-summary emails
- Read-only Brightspace sync for active courses, assignment folders, and quizzes
- Interactive Brightspace/SSO login in a dedicated persistent Electron session; MFA remains user-controlled
- Exact Brightspace API deadlines enter the schedule directly, with stable source IDs preventing duplicate re-imports; pasted email interpretations still enter Inbox for review
- Brightspace syllabus discovery through course overview and content topics, with local PDF text extraction into the existing syllabus fields
- Gradescope login through a separate persistent browser session, with current student assignment deadlines merged directly into the same course schedule
- Basic duplicate warning based on course, normalized title, and nearby due time
- Source labels and original raw source text in event details
- Real SQLite storage powered by `sql.js`, persisted as a local `.sqlite` file
- Realistic Fall 2026 demo data and one-click reset
- Isolated Gmail and Outlook adapter extension points
- Windows and macOS application icons generated from the supplied artwork
- Windows keeps its existing close-to-tray behavior; on macOS, closing the window leaves the app available in the Dock and menu bar and clicking the Dock icon reopens it

Daily Routine never asks for or stores a Brightspace password. Brightspace sign-in happens on the provider's real page; Electron keeps only that dedicated browser session in the local app profile so later syncs can usually renew silently.

## Built-in academic assistant

The bottom-right chat panel connects to a locally installed Codex CLI through its stdio app-server. On Windows it also detects the CLI bundled with the Codex desktop app. Use a recent Codex version supporting experimental dynamic tools. Sign in with **ChatGPT** from the panel if needed; desktop-app sign-in may not provide a CLI login session. This integration uses your Codex subscription allowance and requires internet access; no API key is requested, and API-key authentication is rejected. See the official [app-server](https://learn.chatgpt.com/docs/app-server) and [authentication](https://learn.chatgpt.com/docs/auth) documentation.

You can ask it to plan study days, update task status, add events, edit class meetings, or open a course/calendar. Plans are stored separately from actual deadlines. On a course page, ask it to analyze the syllabus or translate it into Chinese: Chinese summaries and translated evidence appear in the Syllabus cards; a saved full translation adds a language switch to the document viewer. English source text remains intact. Evidence quotations must match the original, and changing the original invalidates its saved AI analysis.

Chat history is saved locally in `assistant-chat.json` alongside the app data. Course data and syllabus text requested during a conversation are sent to Codex for processing. The assistant uses explicit academic tools in an isolated workspace with environment access disabled; it does not edit the app's source. External MCP/app tools and shell access are disabled for this conversation without changing global Codex settings.

Example requests: “把 HW1 标记为进行中”, “把这份作业安排到周日，保持截止日期”, or “分析这门课的 syllabus，保存中文总结和英文片段的译文”.

## Stack

Electron, React 18, TypeScript, Vite, SQLite (`sql.js`), Luxon, Vitest, and plain maintainable CSS.

## Setup

Node.js 20 or newer is recommended. pnpm is preferred:

```bash
pnpm install
pnpm dev
```

The `dev` command starts Vite and then opens the Electron desktop window.

On macOS, both Apple Silicon and Intel Electron builds are supported. The app uses the normal macOS application menu and keyboard roles, and the menu-bar icon follows the system template-icon appearance.

On this Windows workspace, a **Daily Routine** shortcut is also created on the desktop. It launches without leaving a PowerShell window open.

## Quality and build commands

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm start
pnpm pack:win
pnpm dist:win
pnpm pack:mac
pnpm dist:mac
```

Run `pnpm build` before `pnpm start`. The production renderer is written to `dist/` and Electron code to `dist-electron/`.
The packaging commands run the production build themselves. `pack:*` creates an unpacked application for smoke testing; `dist:win` keeps the NSIS installer, while `dist:mac` creates separate Apple Silicon and Intel `.app` bundles and `.dmg` installers under `release/`.

macOS packages are intentionally unsigned and not notarized. Signing can be added later without changing the application identifier or package layout.

## Local database

The database is named `daily-routine.sqlite` inside Electron's platform-specific user-data directory:

- Windows: `%APPDATA%/Daily Routine/daily-routine.sqlite`
- macOS: `~/Library/Application Support/Daily Routine/daily-routine.sqlite`

The exact active path appears under **Settings → Data** in the app.

Brightspace and Gradescope browser cookies remain in their dedicated persistent Electron partitions under this same user-data directory. Downloaded Brightspace syllabus files are stored under `brightspace-syllabi/`; credentials are outside SQLite and are encrypted with Electron `safeStorage` (Windows DPAPI or macOS Keychain). If secure storage is unavailable, automatic-login credentials are not saved—there is no plaintext fallback.

## Brightspace sync

Open **Settings → Brightspace**, confirm the institution URL, and choose **Connect / re-login**. Complete the institution login and MFA in the separate window. After authentication, Daily Routine reads active course enrollments and the available assignment and quiz due dates, then adds exact API deadlines directly to each course's **Deadlines** tab.

After a successful connection, later app launches start the same sync in the background when the saved session is still usable. This never opens an MFA window automatically; an expired session is logged and waits for a manual **Connect / re-login**.

The connector uses the same Brightspace API flow as Brightspace Bar: a persistent browser session obtains D2L cookies and an XSRF token, exchanges them for a short-lived bearer token, and performs read-only API calls. Cookies and tokens are never written into the Daily Routine SQLite database or exposed to the renderer. **Disconnect** deletes the dedicated Electron browser session but keeps already imported academic data.

The sync applies Brightspace Bar's “current course” rule: active enrollment, already started (or undated), and not ended. It also derives a conservative semester window from explicit names such as `Spring 2026`, because some Purdue courses remain API-readable after their semester ends. Only entries with a recognizable academic subject and course number are retained, so training and Civics shells are excluded. At least one of the assignment or quiz routes must be readable before importing a course. If both routes fail—commonly HTTP 403 for an ended course—the course is excluded.

For each retained course, sync reads the Brightspace course overview and `content/toc`, finds File topics whose title or module path mentions `syllabus`, downloads the file through the authenticated API, and extracts PDF text locally. The existing Course summary, Office hours, Attendance policy, Late policy, Grade breakdown, and syllabus exam dates are populated when recognized. Manually edited syllabus data is not overwritten by later automatic syncs.

Each connection and sync writes a rotating diagnostic log available through **Settings → Brightspace → Open log**. It records timestamps, course IDs/names, filtering decisions, HTTP outcomes, and import counts. It deliberately never records cookies, CSRF tokens, bearer tokens, passwords, or MFA answers.

## Gradescope sync

Open **Settings → Gradescope** and choose **Login / re-login**. Sign in on Gradescope's own page; Daily Routine never reads or stores the entered password. It keeps the dedicated browser session locally, reads the student assignment table, and sends exact due dates directly to **Deadlines**. Current-term courses are included, and a course whose Gradescope term is wrong is still included when its academic course code or name matches an existing Daily Routine course. Submitted assignments enter as completed, stable source IDs update changed dates without duplication, and an assignment already imported from Brightspace is de-duplicated by course, title, and nearby due time.

Gradescope does not offer a generally available student REST API, so the connector reads the authenticated, server-rendered dashboard rather than calling a private API. After the first successful sync it refreshes in the background on later launches. A separate rotating log is available under **Settings → Gradescope → Open log** and never contains credentials or cookies.

With automatic login configured, connection checks renew expired sessions using the credentials encrypted in the operating system's secure storage. While running, the app checks the Gradescope session at startup and every 15 minutes, separately from the daily data refresh. Login and sync operations share a queue so concurrent checks cannot submit competing login forms. Disconnect pauses background renewal and status checks will not automatically sign back in; an explicit login or sync can reconnect.

## Demo data and reset

A new installation starts empty so that a missing or moved database can never be mistaken for a successful reset. **Settings → Data → Reset demo data** remains an explicit, confirmed action for product testing and replaces all current app data.

## Architecture

- `electron/` — secure desktop host, IPC boundary, and SQLite persistence
- `src/domain/` — shared course/event data model and date logic
- `src/services/` — isolated matching and future parser services
- `src/integrations/` — email parser and connector adapter boundaries
- `src/components/` — reusable interface pieces and edit dialogs
- `src/pages/` — product screens

The renderer never accesses the filesystem or database directly; a narrow context-isolated preload API mediates operations. Imported values carry source metadata and a `userEdited` marker so future re-import logic can preserve manual corrections.

## Known limitations

- A manually attached PDF remains editable but is not parsed automatically; Brightspace-discovered syllabus PDFs are extracted automatically.
- Gmail and Outlook OAuth are not implemented. Email import is paste-based.
- Gradescope's student dashboard markup is not a public API and may require a connector update if Gradescope changes its HTML structure.
- Brightspace API versions and institution SSO pages can change; use **Connect / re-login** if a saved session no longer renews.
- `.eml` import, notifications, cloud sync, and sharing UI are out of scope.
- Distributed macOS builds are not yet code-signed or notarized.

## macOS verification

Run these commands in a fresh checkout on a Mac:

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
pnpm build
pnpm dev
pnpm pack:mac
pnpm dist:mac
```

`pack:mac` and `dist:mac` build both `arm64` and `x64`. The packaging hook fails the build if the app icon, Tesseract language data/worker/core, SQLite WASM, PDF parser/worker, or architecture-matched PDF canvas native module is missing.

On the Mac, smoke-test both the development app and the unpacked `.app`: close and reopen the main window from the Dock, use **Daily Routine → Quit**, open the menu-bar menu, launch a second instance and confirm the first window is focused, log in to Brightspace and Gradescope, quit/relaunch and confirm both sessions persist, save/restore Gradescope automatic login through Keychain, open a downloaded syllabus PDF, and run timetable image recognition. Use `file` on the executable inside each `.app` if you want to confirm its `arm64` or `x86_64` architecture.

## Future integrations

`EmailAdapter`, `GmailAdapter`, `OutlookAdapter`, `GradescopeAdapter`, and the deterministic `SourceParser` boundary allow authenticated connectors or richer parsers to be added without changing the core academic-event model.
