import { PrtsButton } from './components/PrtsFormControls'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  LayoutDashboard,
  ListTodo,
  FileText,
  FolderOpen,
  Sparkles,
  Search,
  ChevronRight,
  Menu,
  X,
  Check,
  PanelLeftClose,
  WifiOff,
  LockKeyhole,
  CalendarDays,
  Grid2X2,
  MapPin,
  Bookmark as BookmarkIcon,
} from 'lucide-react'
import {
  makeId,
  validateWorkspace,
  type Workspace,
  type Task,
  type Note,
  type Activity,
  type Settings,
  type CalendarEvent,
  type Bookmark,
} from './lib/workspace'
import { listFiles, type WorkspaceFile } from './lib/files'
import { useFocusTimer } from './lib/useFocusTimer'
import { createTaskCategory, renameTaskCategory, deleteTaskCategory } from './lib/taskCategories'
import { Logo, Modal } from './components/UI'
import Overview from './components/Overview'
import TasksView, { TaskDialog } from './components/TasksView'
import NotesView from './components/NotesView'
import FilesView from './components/FilesView'
import AssistantView, { type ApiHealth } from './components/AssistantView'
import TaskReminders from './components/TaskReminders'
import SettingsView from './components/SettingsView'
import CommandPalette from './components/CommandPalette'
import BootSequence from './components/BootSequence'
import AppVersion from './components/AppVersion'
import CalendarView from './components/CalendarView'
import TaskQuadrantsView from './components/TaskQuadrantsView'
import CalendarEventDialog from './components/CalendarEventDialog'
import { dateKey, eventStartDate } from './lib/calendar'
import { timelineSlotRange, type TimeRange } from './lib/calendarTimeline'
import { apiFetch } from './lib/api'
import { useServerStore } from './lib/serverStore'
import { useAppearance } from './lib/appearance'
import { themeIdentity } from './lib/themes'
import { observeInterfaceMotion, stopInterfaceMotion, transitionView } from './lib/motion'
import { placeMatchesTab, placeEventDraft, type Place } from './lib/places'
import { allowWorkspaceNavigation } from './lib/navigationGuard'
const PlacesView = lazy(() => import('./components/PlacesView'))
const BookmarksView = lazy(() => import('./components/BookmarksView'))
const navItems = [
  { id: 'overview', label: '总览', en: 'OVERVIEW', icon: LayoutDashboard },
  { id: 'tasks', label: '任务中枢', en: 'TASK CENTER', icon: ListTodo },
  { id: 'quadrants', label: '四象限法', en: 'PRIORITY MATRIX', icon: Grid2X2 },
  { id: 'calendar', label: '日历日程', en: 'CALENDAR', icon: CalendarDays },
  { id: 'places', label: '想去', en: 'PLACES', icon: MapPin },
  { id: 'bookmarks', label: '网站收藏', en: 'BOOKMARKS', icon: BookmarkIcon },
  { id: 'notes', label: '个人思考', en: 'THOUGHTS', icon: FileText },
  { id: 'files', label: '文件资料库', en: 'FILE STORAGE', icon: FolderOpen },
  { id: 'assistant', label: 'PRTS 助手', en: 'INTELLIGENCE', icon: Sparkles },
]
const validPages = [
  'overview',
  'tasks',
  'quadrants',
  'calendar',
  'places',
  'bookmarks',
  'notes',
  'files',
  'assistant',
  'settings',
]
function readPage() {
  const h = location.hash.slice(1).split('?')[0]
  if (h.startsWith('settings/')) return 'settings'
  return validPages.includes(h) ? h : 'overview'
}
function activity(text: string, type: Activity['type']): Activity {
  return { id: makeId(), text, type, time: new Date().toISOString() }
}
export default function App({ onLock }: { onLock: () => void }) {
  const store = useServerStore()
  const workspace = store.documents.workspace.value
  const preferences = store.documents.preferences.value
  const { theme, applyTheme } = useAppearance()
  const identity = themeIdentity[theme]
  useLayoutEffect(
    () => applyTheme(preferences.appearance.theme),
    [preferences.appearance.theme, applyTheme],
  )
  const motionEnabled = preferences.motionEnabled
  const storageError = store.error
  const [page, setPage] = useState(readPage),
    [mobileOpen, setMobileOpen] = useState(false),
    [searchOpen, setSearchOpen] = useState(false),
    [taskDialog, setTaskDialog] = useState<Task | null | undefined>(undefined),
    [eventDialog, setEventDialog] = useState<{
      event: CalendarEvent | null
      day: string
      range?: TimeRange
      prefill?: { title: string; location: string; description: string }
    } | null>(null),
    [newTaskCategoryId, setNewTaskCategoryId] = useState(''),
    [selectedNoteId, setSelectedNoteId] = useState<string | null>(null),
    [toast, setToast] = useState(''),
    [confirmReload, setConfirmReload] = useState(false),
    [files, setFiles] = useState<WorkspaceFile[]>([]),
    [time, setTime] = useState(new Date()),
    [health, setHealth] = useState<ApiHealth>({
      configured: false,
      model: '',
      provider: '',
      reachable: false,
    })
  const [booting, setBooting] = useState(() => {
    try {
      return sessionStorage.getItem('prts-boot-seen') !== '1'
    } catch {
      return true
    }
  })
  const bootTriggerRef = useRef<HTMLElement | null>(null)
  const pageRef = useRef(page)
  const focusOnNavigation = useRef(false)
  const workspaceRef = useRef(workspace),
    toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    mainRef = useRef<HTMLElement>(null),
    drawerRef = useRef<HTMLElement>(null),
    menuRef = useRef<HTMLButtonElement>(null)
  const notify = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(''), 4500)
  }, [])
  workspaceRef.current = workspace
  const update = useCallback(
    (fn: (w: Workspace) => Workspace, successMessage?: string) => {
      const next = validateWorkspace(fn(workspaceRef.current))
      workspaceRef.current = next
      return store.save('workspace', next).then((saved) => {
        if (saved && successMessage) notify(successMessage)
        return saved
      })
    },
    [notify, store.save],
  )
  const log = useCallback(
    (text: string, type: Activity['type']) =>
      update((w) => ({ ...w, activities: [activity(text, type), ...w.activities].slice(0, 100) })),
    [update],
  )
  useEffect(() => {
    document.documentElement.dataset.motion = motionEnabled ? 'on' : 'off'
  }, [motionEnabled])
  useEffect(observeInterfaceMotion, [])
  const finishBoot = useCallback(() => {
    setBooting(false)
    try {
      sessionStorage.setItem('prts-boot-seen', '1')
    } catch {
      /* repeat safely on next visit */
    }
    requestAnimationFrame(() => {
      ;(bootTriggerRef.current || mainRef.current)?.focus({ preventScroll: true })
      bootTriggerRef.current = null
    })
  }, [])
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000)
    return () => {
      clearInterval(timer)
      if (toastTimer.current) clearTimeout(toastTimer.current)
    }
  }, [])
  const navigate = useCallback((target: string) => {
    const targetPage = target.startsWith('settings/') ? 'settings' : target.split('?')[0]
    if (!validPages.includes(targetPage)) return
    setMobileOpen(false)
    if (location.hash === `#${target}`) {
      mainRef.current?.scrollTo({ top: 0 })
      mainRef.current?.focus({ preventScroll: true })
      return
    }
    focusOnNavigation.current = true
    location.hash = target
  }, [])
  useEffect(() => {
    const onHash = () => {
      if (!allowWorkspaceNavigation(location.hash)) return
      const next = readPage()
      setMobileOpen(false)
      if (next === pageRef.current) {
        // A settings hash has its own content transition, managed by SettingsView.
        stopInterfaceMotion(next === 'settings' ? 'page' : undefined)
        return
      }
      const direction = validPages.indexOf(next) - validPages.indexOf(pageRef.current)
      transitionView(
        () => {
          pageRef.current = next
          setPage(next)
          mainRef.current?.scrollTo({ top: 0 })
          if (focusOnNavigation.current) {
            focusOnNavigation.current = false
            requestAnimationFrame(() => mainRef.current?.focus({ preventScroll: true }))
          }
        },
        { scope: 'page', direction },
      )
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setSearchOpen((o) => !o)
      }
      if (e.key === 'Escape') setMobileOpen(false)
    }
    window.addEventListener('hashchange', onHash)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('hashchange', onHash)
      window.removeEventListener('keydown', onKey)
    }
  }, [])
  useEffect(() => {
    if (!mobileOpen) return
    const drawer = drawerRef.current
    const buttons = drawer?.querySelectorAll<HTMLButtonElement>('button')
    buttons?.[0]?.focus()
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' || !buttons?.length) return
      const first = buttons[0],
        last = buttons[buttons.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    drawer?.addEventListener('keydown', trap)
    return () => {
      drawer?.removeEventListener('keydown', trap)
      menuRef.current?.focus()
    }
  }, [mobileOpen])
  const refreshHealth = useCallback(async () => {
    try {
      const r = await apiFetch('/api/health', { signal: AbortSignal.timeout(6000) })
      if (!r.ok) throw new Error()
      const data = await r.json()
      setHealth({
        configured: data.configured === true,
        model: data.model || '',
        provider: data.provider || '',
        reachable: true,
      })
    } catch {
      setHealth({ configured: false, model: '', provider: '', reachable: false })
    }
  }, [])
  const refreshFiles = useCallback(() => {
    listFiles()
      .then(setFiles)
      .catch(() => {
        /* files view surfaces storage error */
      })
  }, [])
  useEffect(() => {
    void refreshHealth()
    refreshFiles()
  }, [refreshHealth, refreshFiles])
  function completeFocus() {
    notify('专注协议完成。辛苦了，博士。')
    if (workspaceRef.current.settings.sound) {
      try {
        const ctx = new AudioContext()
        const oscillator = ctx.createOscillator(),
          gain = ctx.createGain()
        oscillator.connect(gain)
        gain.connect(ctx.destination)
        oscillator.frequency.value = 660
        gain.gain.setValueAtTime(0.07, ctx.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.8)
        oscillator.start()
        oscillator.stop(ctx.currentTime + 0.8)
        oscillator.onended = () => void ctx.close()
      } catch {
        /* optional sound */
      }
    }
  }
  const timer = useFocusTimer(workspace.settings.focusMinutes, completeFocus)
  function toggleTask(id: string) {
    update((w) => {
      const task = w.tasks.find((t) => t.id === id)
      if (!task) return w
      return {
        ...w,
        tasks: w.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t)),
        activities: [
          activity(`${task.done ? '恢复了' : '完成了'}「${task.title}」`, 'task'),
          ...w.activities,
        ].slice(0, 100),
      }
    })
  }
  function createTask(title: string) {
    const task: Task = {
      id: makeId(),
      title,
      priority: 'medium',
      categoryId: '',
      dueDate: '',
      done: false,
      createdAt: new Date().toISOString(),
    }
    return update((w) => ({
      ...w,
      tasks: [task, ...w.tasks],
      activities: [activity(`添加了任务「${title}」`, 'task'), ...w.activities].slice(0, 100),
    }))
  }
  function openNewTask(categoryId = '') {
    setNewTaskCategoryId(categoryId)
    setTaskDialog(null)
  }
  function changeTaskCategories(change: (w: Workspace) => Workspace, message: string) {
    try {
      update(
        (w) => ({
          ...change(w),
          activities: [activity(message, 'task'), ...w.activities].slice(0, 100),
        }),
        message,
      )
      return undefined
    } catch (error) {
      return error instanceof Error ? error.message : '分类操作失败，请重试。'
    }
  }
  function saveTask(
    value: Pick<Task, 'title' | 'description' | 'priority' | 'dueDate' | 'dueAt' | 'categoryId'>,
  ) {
    const editing = taskDialog
    update(
      (w) => ({
        ...w,
        tasks: editing
          ? w.tasks.map((t) => (t.id === editing.id ? { ...t, ...value } : t))
          : [
              { ...value, id: makeId(), createdAt: new Date().toISOString(), done: false },
              ...w.tasks,
            ],
        activities: [
          activity(`${editing ? '更新了' : '添加了'}任务「${value.title}」`, 'task'),
          ...w.activities,
        ].slice(0, 100),
      }),
      editing ? '任务已更新' : '新目标已加入任务中枢',
    )
    setTaskDialog(undefined)
  }
  function changeNotes(notes: Note[]) {
    update((w) => {
      const changed = notes.find((n) => !w.notes.some((old) => old.id === n.id))
      const removed = w.notes.find((n) => !notes.some((next) => next.id === n.id))
      return {
        ...w,
        notes,
        activities: changed
          ? [activity('创建了一篇新笔记', 'note'), ...w.activities].slice(0, 100)
          : removed
            ? [activity(`删除了笔记「${removed.title}」`, 'note'), ...w.activities].slice(0, 100)
            : w.activities,
      }
    })
  }
  function newNote() {
    const note: Note = {
      id: makeId(),
      title: '未命名笔记',
      content: '',
      tag: '随想',
      updatedAt: new Date().toISOString(),
      pinned: false,
    }
    changeNotes([note, ...workspaceRef.current.notes])
    setSelectedNoteId(note.id)
    navigate('notes')
  }
  function openNote(id: string) {
    setSelectedNoteId(id)
    navigate('notes')
  }
  function saveSettings(settings: Settings) {
    void update((w) => ({ ...w, settings }), '个人偏好已保存')
  }
  function savePlace(place: Place, message: string) {
    return update(
      (w) => ({
        ...w,
        places: w.places.some((item) => item.id === place.id)
          ? w.places.map((item) => (item.id === place.id ? place : item))
          : [place, ...w.places],
        activities: [activity(`${message}「${place.name}」`, 'system'), ...w.activities].slice(
          0,
          100,
        ),
      }),
      message,
    )
  }
  function saveBookmark(bookmark: Bookmark, original: Bookmark | null) {
    return update(
      (w) => {
        const current = w.bookmarks.find((item) => item.id === bookmark.id)
        if (original ? JSON.stringify(current) !== JSON.stringify(original) : Boolean(current))
          throw new Error('该网站收藏已变化或被删除，请保留草稿并重新载入后再修改。')
        return {
          ...w,
          bookmarks: original
            ? w.bookmarks.map((item) => (item.id === bookmark.id ? bookmark : item))
            : [bookmark, ...w.bookmarks],
          activities: [
            activity(`${original ? '更新' : '收藏'}了网站「${bookmark.title}」`, 'system'),
            ...w.activities,
          ].slice(0, 100),
        }
      },
      original ? '网站收藏已更新' : '网站已收藏',
    )
  }
  function openEvent(id: string) {
    const event = workspaceRef.current.calendarEvents.find((item) => item.id === id)
    if (!event) return
    navigate('calendar')
    setEventDialog({ event, day: eventStartDate(event) })
  }
  async function saveEvent(event: CalendarEvent) {
    const saved = await update(
      (w) => ({
        ...w,
        calendarEvents: w.calendarEvents.some((item) => item.id === event.id)
          ? w.calendarEvents.map((item) => (item.id === event.id ? event : item))
          : [...w.calendarEvents, event],
        activities: [
          activity(`${eventDialog?.event ? '更新了' : '添加了'}日程「${event.title}」`, 'system'),
          ...w.activities,
        ].slice(0, 100),
      }),
      eventDialog?.event ? '日程已更新' : '日程已创建',
    )
    if (saved) setEventDialog(null)
    return saved
  }
  const currentLabel = navItems.find((n) => n.id === page)?.label || '系统设置'
  return (
    <>
      <div className="app-shell" inert={booting}>
        <a className="skip-link" href="#main-content">
          跳到主要内容
        </a>
        {mobileOpen && (
          <PrtsButton
            className="sidebar-overlay"
            aria-label="关闭导航"
            onClick={() => setMobileOpen(false)}
          />
        )}
        <aside
          className={`sidebar ${mobileOpen ? 'is-open' : ''}`}
          ref={drawerRef}
          aria-label="主导航"
          role={mobileOpen ? 'dialog' : undefined}
          aria-modal={mobileOpen ? true : undefined}
        >
          <PrtsButton
            className="sidebar-close icon-button"
            aria-label="关闭导航"
            onClick={() => setMobileOpen(false)}
          >
            <PanelLeftClose size={20} />
          </PrtsButton>
          <PrtsButton
            className="brand"
            onClick={() => navigate('overview')}
            aria-label="PRTS 返回总览"
          >
            <Logo />
            <strong>
              {identity.brand}
              <span>®</span>
            </strong>
            <small className="mono">{identity.terminal}</small>
          </PrtsButton>
          <div className="nav-section-label mono">
            {identity.index}
            <span>01—{String(navItems.length).padStart(2, '0')}</span>
          </div>
          <nav>
            {navItems.map((n) => (
              <PrtsButton
                className={`nav-item ${page === n.id ? 'active' : ''}`}
                onClick={() => navigate(n.id)}
                aria-label={n.label}
                aria-current={page === n.id ? 'page' : undefined}
                key={n.id}
              >
                <n.icon size={19} strokeWidth={1.5} />
                <div>
                  {n.label}
                  <span className="mono">{n.en}</span>
                </div>
                {n.id === 'tasks' && (
                  <small className="nav-count mono">
                    {String(workspace.tasks.filter((t) => !t.done).length).padStart(2, '0')}
                  </small>
                )}
                {n.id === 'places' && (
                  <small className="nav-count mono">
                    {String(
                      workspace.places.filter((place) => placeMatchesTab(place, 'want')).length,
                    ).padStart(2, '0')}
                  </small>
                )}
                {page === n.id && <span className="nav-active-mark" />}
              </PrtsButton>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="sidebar-message mono">
              <span className="live-dot" />
              {identity.status}
              <div>{identity.motto}</div>
            </div>
            <PrtsButton
              className="profile-button"
              onClick={() => navigate('settings')}
              aria-label={`个人设置：${workspace.settings.name}`}
              aria-current={page === 'settings' ? 'page' : undefined}
            >
              <div className="profile-avatar">
                <Logo small />
              </div>
              <div>
                <strong className="mono">Dr. {workspace.settings.name}</strong>
                <span>{identity.profile}</span>
              </div>
              <ChevronRight size={15} />
            </PrtsButton>
          </div>
        </aside>
        <div className="workspace-shell">
          <header className="topbar">
            <div className="breadcrumb">
              <PrtsButton
                ref={menuRef}
                className="icon-button mobile-menu"
                onClick={() => setMobileOpen(true)}
                aria-label="打开导航"
                aria-expanded={mobileOpen}
              >
                <Menu size={20} />
              </PrtsButton>
              <span className="breadcrumb-icon">◈</span>
              <span>{identity.workspace}</span>
              <ChevronRight size={12} />
              <strong key={page}>{currentLabel}</strong>
            </div>
            <div className="topbar-right">
              <PrtsButton
                className="icon-button"
                onClick={() => {
                  stopInterfaceMotion()
                  onLock()
                }}
                aria-label="锁定终端"
                title="锁定终端"
              >
                <LockKeyhole size={17} />
              </PrtsButton>
              <PrtsButton
                className="global-search"
                onClick={() => setSearchOpen(true)}
                aria-label="搜索任务、日程、地点、笔记或文件"
              >
                <Search size={15} />
                <span>搜索任务、日程、地点、笔记或文件…</span>
                <kbd>⌘ K</kbd>
              </PrtsButton>
              <div className="topbar-date">
                <span className="mono">
                  {time.toLocaleDateString('en-CA').replaceAll('-', ' / ')}
                </span>
                <small>
                  {time.toLocaleDateString('zh-CN', { weekday: 'long' })}
                  <span className="mono">
                    {time.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </small>
              </div>
            </div>
          </header>
          <main
            id="main-content"
            className={`main-content${page === 'assistant' ? ' main-content-chat' : ''}`}
            ref={mainRef}
            inert={mobileOpen}
            tabIndex={-1}
          >
            {storageError && (
              <div className="storage-warning" role="alert">
                <WifiOff size={16} />
                <span>{storageError}</span>
                <PrtsButton onClick={store.exportDraft}>下载未保存草稿</PrtsButton>
                {!store.conflict && <PrtsButton onClick={store.retry}>重试保存</PrtsButton>}
                <PrtsButton onClick={() => setConfirmReload(true)}>重新载入服务器</PrtsButton>
              </div>
            )}
            <TaskReminders
              sound={workspace.settings.sound}
              revision={store.documents.workspace.revision}
              onTasks={() => navigate('tasks')}
            />
            {store.recoveryAvailable && (
              <div className="storage-warning">
                <span>上次锁定前有尚未保存的草稿，已保留在当前页面内存中。</span>
                <PrtsButton
                  disabled={store.saving || Boolean(store.error)}
                  onClick={store.recoverDraft}
                >
                  恢复上次草稿
                </PrtsButton>
                <PrtsButton onClick={store.exportRecovery}>下载上次草稿</PrtsButton>
              </div>
            )}
            {store.legacyAvailable && (
              <div className="storage-warning">
                <span>检测到此浏览器的旧数据，可迁移到服务器。原数据会保留。</span>
                <PrtsButton onClick={store.showMigration}>迁移浏览器旧数据</PrtsButton>
              </div>
            )}
            <div
              key={page}
              className={`motion-page ${page === 'assistant' ? 'motion-page-chat' : ''}`}
            >
              {page === 'overview' && (
                <Overview
                  portrait={preferences.appearance.portrait}
                  workspace={workspace}
                  timer={timer}
                  onNewTask={() => openNewTask()}
                  onToggleTask={toggleTask}
                  onEditTask={setTaskDialog}
                  onNavigate={navigate}
                  onNote={openNote}
                />
              )}{' '}
              {page === 'tasks' && (
                <TasksView
                  tasks={workspace.tasks}
                  categories={workspace.taskCategories}
                  onNew={openNewTask}
                  onToggle={toggleTask}
                  onEdit={setTaskDialog}
                  onCreateCategory={(name) =>
                    changeTaskCategories(
                      (w) => createTaskCategory(w, name),
                      `已创建分类「${name.trim()}」`,
                    )
                  }
                  onRenameCategory={(id, name) =>
                    changeTaskCategories(
                      (w) => renameTaskCategory(w, id, name),
                      `分类已改名为「${name.trim()}」`,
                    )
                  }
                  onDeleteCategory={(id) =>
                    changeTaskCategories(
                      (w) => deleteTaskCategory(w, id),
                      '分类已删除，任务已移入未分类',
                    )
                  }
                />
              )}{' '}
              {page === 'quadrants' && (
                <TaskQuadrantsView
                  tasks={workspace.tasks}
                  categories={workspace.taskCategories}
                  now={Math.floor(time.getTime() / 60000) * 60000}
                  onNew={() => openNewTask()}
                  onEdit={setTaskDialog}
                  onToggle={toggleTask}
                />
              )}
              {page === 'notes' && (
                <NotesView
                  notes={workspace.notes}
                  onChange={changeNotes}
                  onNotify={notify}
                  selectedNoteId={selectedNoteId}
                  onSelectNote={setSelectedNoteId}
                />
              )}{' '}
              {page === 'places' && (
                <Suspense
                  fallback={
                    <div className="page-content" role="status">
                      正在载入想去…
                    </div>
                  }
                >
                  <PlacesView
                    places={workspace.places}
                    config={preferences.map}
                    onSave={savePlace}
                    onDelete={(place) =>
                      update(
                        (w) => ({
                          ...w,
                          places: w.places.filter((item) => item.id !== place.id),
                          activities: [
                            activity(`删除了地点「${place.name}」`, 'system'),
                            ...w.activities,
                          ].slice(0, 100),
                        }),
                        '地点已永久删除',
                      )
                    }
                    onEvent={(place) =>
                      setEventDialog({
                        event: null,
                        day: dateKey(new Date()),
                        prefill: placeEventDraft(place),
                      })
                    }
                    onNotify={notify}
                  />
                </Suspense>
              )}
              {page === 'bookmarks' && (
                <Suspense
                  fallback={
                    <div className="page-content" role="status">
                      正在载入网站收藏…
                    </div>
                  }
                >
                  <BookmarksView
                    bookmarks={workspace.bookmarks}
                    onSave={saveBookmark}
                    onDelete={(bookmark) =>
                      update((w) => {
                        const current = w.bookmarks.find((item) => item.id === bookmark.id)
                        if (current && JSON.stringify(current) !== JSON.stringify(bookmark))
                          throw new Error('该网站收藏已变化，请重新核对后删除。')
                        if (!current) return w
                        return {
                          ...w,
                          bookmarks: w.bookmarks.filter((item) => item.id !== bookmark.id),
                          activities: [
                            activity(`删除了网站收藏「${bookmark.title}」`, 'system'),
                            ...w.activities,
                          ].slice(0, 100),
                        }
                      }, '网站收藏已删除')
                    }
                  />
                </Suspense>
              )}
              {page === 'calendar' && (
                <CalendarView
                  workspace={workspace}
                  onNew={(day, minute) => {
                    const range = minute === undefined ? undefined : timelineSlotRange(day, minute)
                    if (range === null) {
                      notify('此时刻在当前时区不存在，请选择其他时段。')
                      return
                    }
                    setEventDialog({ event: null, day, range })
                  }}
                  onEdit={(event) => setEventDialog({ event, day: eventStartDate(event) })}
                  onEditTask={setTaskDialog}
                  onToggleTask={toggleTask}
                />
              )}
              {page === 'files' && (
                <FilesView
                  onNotify={notify}
                  onActivity={(text) => log(text, 'file')}
                  onCountChange={refreshFiles}
                />
              )}{' '}
              {page === 'assistant' && (
                <AssistantView
                  workspace={workspace}
                  health={health}
                  onSettings={() => navigate('settings/ai')}
                  onNewTask={createTask}
                  preferences={preferences.assistant}
                  mode={preferences.assistantMode}
                  onPreferencesChange={(assistant) => {
                    void store.save('preferences', { ...preferences, assistant })
                  }}
                  onModeChange={(assistantMode) => {
                    void store.save('preferences', { ...preferences, assistantMode })
                  }}
                />
              )}{' '}
              {page === 'settings' && (
                <SettingsView
                  workspace={workspace}
                  health={health}
                  onSave={saveSettings}
                  onImport={(data) => {
                    void update(() => data, '工作台备份已导入')
                  }}
                  onNotify={notify}
                  onRefresh={refreshHealth}
                  motionEnabled={motionEnabled}
                  onMotionToggle={() => {
                    void store.save('preferences', {
                      ...preferences,
                      motionEnabled: !motionEnabled,
                    })
                  }}
                  onReplay={() => {
                    bootTriggerRef.current =
                      document.activeElement instanceof HTMLElement ? document.activeElement : null
                    setBooting(true)
                  }}
                />
              )}
            </div>
          </main>
          <footer className="statusbar">
            <span>
              <i className={storageError ? 'error-dot' : 'live-dot'} />
              {storageError
                ? '服务器保存未完成'
                : store.saving
                  ? '正在保存到服务器…'
                  : 'SQLite · 已保存到服务器'}
              <span className="status-divider">/</span>
              <span className="footer-device mono">{identity.footer}</span>
            </span>
            <span className="mono">
              {timer.running && (
                <PrtsButton onClick={() => navigate('overview')} className="footer-focus">
                  {timer.mode === 'countup' ? 'COUNT UP' : 'FOCUS'} {timer.display}
                  <span> / </span>
                </PrtsButton>
              )}
              PRTS <span className="muted">//</span> <AppVersion />
            </span>
          </footer>
        </div>
        {toast && (
          <div className="toast" role="status">
            <Check size={17} />
            <span>{toast}</span>
            <PrtsButton className="icon-button" aria-label="关闭提示" onClick={() => setToast('')}>
              <X size={14} />
            </PrtsButton>
          </div>
        )}
        {taskDialog !== undefined && (
          <TaskDialog
            key={taskDialog?.id || `new-${newTaskCategoryId}`}
            task={taskDialog}
            categories={workspace.taskCategories}
            defaultCategoryId={newTaskCategoryId}
            onSave={saveTask}
            onClose={() => setTaskDialog(undefined)}
            onDelete={
              taskDialog
                ? () => {
                    const title = taskDialog.title
                    update(
                      (w) => ({
                        ...w,
                        tasks: w.tasks.filter((t) => t.id !== taskDialog.id),
                        activities: [
                          activity(`删除了任务「${title}」`, 'task'),
                          ...w.activities,
                        ].slice(0, 100),
                      }),
                      '任务已删除',
                    )
                    setTaskDialog(undefined)
                  }
                : undefined
            }
          />
        )}{' '}
        {eventDialog && (
          <CalendarEventDialog
            key={
              eventDialog.event?.id || `new-${eventDialog.day}-${eventDialog.range?.startAt || ''}`
            }
            event={eventDialog.event}
            defaultDate={eventDialog.day}
            defaultRange={eventDialog.range}
            initialValues={eventDialog.prefill}
            onSave={saveEvent}
            onClose={() => setEventDialog(null)}
            onDelete={
              eventDialog.event
                ? async () => {
                    const event = eventDialog.event!
                    const saved = await update(
                      (w) => ({
                        ...w,
                        calendarEvents: w.calendarEvents.filter((item) => item.id !== event.id),
                        activities: [
                          activity(`删除了日程「${event.title}」`, 'system'),
                          ...w.activities,
                        ].slice(0, 100),
                      }),
                      '日程已删除',
                    )
                    if (saved) setEventDialog(null)
                    return saved
                  }
                : undefined
            }
          />
        )}
        {searchOpen && (
          <CommandPalette
            workspace={workspace}
            files={files}
            onClose={() => setSearchOpen(false)}
            onNavigate={navigate}
            onTask={(id) => {
              setTaskDialog(workspace.tasks.find((t) => t.id === id))
              navigate('tasks')
            }}
            onNote={openNote}
            onNewTask={() => openNewTask()}
            onNewNote={newNote}
            onPlace={(id) => navigate(`places?place=${encodeURIComponent(id)}`)}
            onNewPlace={() => navigate('places?new=1')}
            onBookmark={(id) => navigate(`bookmarks?bookmark=${encodeURIComponent(id)}`)}
            onNewBookmark={() => navigate('bookmarks?new=1')}
            onEvent={openEvent}
            onNewEvent={() => {
              navigate('calendar')
              setEventDialog({ event: null, day: dateKey(new Date()) })
            }}
          />
        )}
      </div>
      {confirmReload && (
        <Modal title="重新载入服务器数据" onClose={() => setConfirmReload(false)}>
          <p className="modal-copy">
            重新载入会放弃此页面尚未保存的修改。请先下载草稿保留内容，再继续。
          </p>
          <div className="modal-actions">
            <PrtsButton className="button button-ghost" onClick={store.exportDraft}>
              下载未保存草稿
            </PrtsButton>
            <PrtsButton className="button button-ghost" onClick={() => setConfirmReload(false)}>
              取消
            </PrtsButton>
            <PrtsButton
              className="button button-primary"
              onClick={() => {
                setConfirmReload(false)
                void store.reload()
              }}
            >
              确认重新载入
            </PrtsButton>
          </div>
        </Modal>
      )}
      {booting && <BootSequence onComplete={finishBoot} />}
    </>
  )
}
