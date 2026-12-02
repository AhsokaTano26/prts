import { PrtsButton, PrtsInput } from './PrtsFormControls'
import { useEffect, useRef, useState } from 'react'
import {
  Search,
  CornerDownLeft,
  Plus,
  FileText,
  ListTodo,
  LayoutDashboard,
  FolderOpen,
  Settings2,
  Sparkles,
  CalendarDays,
  Grid2X2,
  MapPin,
  Bookmark as BookmarkIcon,
} from 'lucide-react'
import { Modal } from './UI'
import type { Workspace } from '../lib/workspace'
import type { WorkspaceFile } from '../lib/files'
import { placeMatchesQuery, placeStatus, PLACE_TYPES } from '../lib/places'
import { bookmarkMatchesQuery } from '../lib/bookmarks'
export default function CommandPalette({
  workspace,
  files,
  onClose,
  onNavigate,
  onTask,
  onNote,
  onNewTask,
  onNewNote,
  onEvent,
  onNewEvent,
  onPlace,
  onNewPlace,
  onBookmark,
  onNewBookmark,
}: {
  workspace: Workspace
  files: WorkspaceFile[]
  onClose: () => void
  onNavigate: (page: string) => void
  onTask: (id: string) => void
  onNote: (id: string) => void
  onNewTask: () => void
  onNewNote: () => void
  onEvent: (id: string) => void
  onNewEvent: () => void
  onPlace: (id: string) => void
  onNewPlace: () => void
  onBookmark: (id: string) => void
  onNewBookmark: () => void
}) {
  const [query, setQuery] = useState(''),
    [selected, setSelected] = useState(0),
    input = useRef<HTMLInputElement>(null)
  const actions = [
    {
      id: 'new-bookmark',
      title: '添加网站收藏',
      hint: '快捷操作',
      icon: BookmarkIcon,
      action: onNewBookmark,
    },
    { id: 'new-task', title: '新建任务', hint: '快捷操作', icon: Plus, action: onNewTask },
    { id: 'new-note', title: '新建笔记', hint: '快捷操作', icon: Plus, action: onNewNote },
    { id: 'new-event', title: '新建日程', hint: '快捷操作', icon: Plus, action: onNewEvent },
    {
      id: 'new-place',
      title: '添加想去的地点',
      hint: '快捷操作',
      icon: MapPin,
      action: onNewPlace,
    },
    ...[
      { id: 'overview', title: '总览', icon: LayoutDashboard },
      { id: 'tasks', title: '任务中枢', icon: ListTodo },
      { id: 'quadrants', title: '四象限法', icon: Grid2X2 },
      { id: 'calendar', title: '日历日程', icon: CalendarDays },
      { id: 'places', title: '想去', icon: MapPin },
      { id: 'bookmarks', title: '网站收藏', icon: BookmarkIcon },
      { id: 'notes', title: '个人思考', icon: FileText },
      { id: 'files', title: '文件资料库', icon: FolderOpen },
      { id: 'assistant', title: 'PRTS 助手', icon: Sparkles },
      { id: 'settings', title: '系统设置', icon: Settings2 },
    ].map((x) => ({ ...x, hint: '前往模块', action: () => onNavigate(x.id) })),
  ]
  const q = query.trim().toLowerCase()
  const results = [
    ...actions.filter((a) => !q || a.title.toLowerCase().includes(q)),
    ...(q
      ? workspace.bookmarks
          .filter((item) => bookmarkMatchesQuery(item, q))
          .map((item) => ({
            id: `bookmark-${item.id}`,
            title: item.title,
            hint: `网站收藏 · ${new URL(item.url).hostname}`,
            icon: BookmarkIcon,
            action: () => onBookmark(item.id),
          }))
      : []),
    ...(q
      ? workspace.places
          .filter((place) => placeMatchesQuery(place, q))
          .sort((a, b) => Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt)))
          .map((place) => ({
            id: `place-${place.id}`,
            title: place.name,
            hint: `${placeStatus(place)} · ${PLACE_TYPES[place.type]}${place.city ? ` · ${place.city}` : ''}`,
            icon: MapPin,
            action: () => onPlace(place.id),
          }))
      : []),
    ...(q
      ? workspace.calendarEvents
          .filter((event) =>
            `${event.title} ${event.description} ${event.location}`.toLowerCase().includes(q),
          )
          .map((event) => ({
            id: `event-${event.id}`,
            title: event.title,
            hint: event.allDay ? '全天日程' : '日程安排',
            icon: CalendarDays,
            action: () => onEvent(event.id),
          }))
      : []),
    ...(q
      ? workspace.tasks
          .filter((t) => `${t.title}\n${t.description || ''}`.toLowerCase().includes(q))
          .map((t) => ({
            id: t.id,
            title: t.title,
            hint: t.done ? '已完成任务' : '待办任务',
            icon: ListTodo,
            action: () => onTask(t.id),
          }))
      : []),
    ...(q
      ? workspace.notes
          .filter((n) => (n.title + ' ' + n.content).toLowerCase().includes(q))
          .map((n) => ({
            id: n.id,
            title: n.title,
            hint: '个人笔记',
            icon: FileText,
            action: () => onNote(n.id),
          }))
      : []),
    ...(q
      ? files
          .filter((f) => f.name.toLowerCase().includes(q))
          .map((f) => ({
            id: f.id,
            title: f.name,
            hint: '本地文件',
            icon: FolderOpen,
            action: () => onNavigate('files'),
          }))
      : []),
  ].slice(0, 16)
  useEffect(() => {
    setSelected(0)
  }, [query])
  useEffect(() => {
    document.getElementById(`command-${selected}`)?.scrollIntoView({ block: 'nearest' })
  }, [selected])
  function run(index: number) {
    const r = results[index]
    if (r) {
      onClose()
      r.action()
    }
  }
  return (
    <Modal title="终端快速检索" className="command-modal" onClose={onClose}>
      <div className="command-search">
        <Search size={20} />
        <PrtsInput
          ref={input}
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="command-results"
          aria-autocomplete="list"
          aria-activedescendant={results[selected] ? `command-${selected}` : undefined}
          aria-label="搜索任务、日程、地点、笔记、文件或模块"
          placeholder="搜索任务、日程、地点、笔记、文件或模块…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setSelected((i) => Math.min(i + 1, results.length - 1))
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault()
              setSelected((i) => Math.max(0, i - 1))
            }
            if (e.key === 'Enter') {
              e.preventDefault()
              run(selected)
            }
          }}
        />
        <kbd>ESC</kbd>
      </div>
      <div className="command-results" id="command-results" role="listbox">
        {results.map((r, i) => (
          <PrtsButton
            id={`command-${i}`}
            role="option"
            aria-selected={i === selected}
            tabIndex={-1}
            className={i === selected ? 'selected' : ''}
            key={r.id}
            onMouseMove={() => setSelected(i)}
            onClick={() => run(i)}
          >
            <r.icon size={17} />
            <span>{r.title}</span>
            <small>{r.hint}</small>
            <CornerDownLeft size={13} />
          </PrtsButton>
        ))}
        {!results.length && (
          <div className="empty-state">
            <Search size={28} />
            <p>没有找到「{query}」</p>
            <span>换个关键词，或新建一条记录。</span>
          </div>
        )}
      </div>
      <div className="command-footer mono">
        <span>↑ ↓ 选择</span>
        <span>↵ 打开</span>
        <span>PRTS SEARCH SYSTEM</span>
      </div>
    </Modal>
  )
}
