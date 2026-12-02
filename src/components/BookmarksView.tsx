import { useEffect, useMemo, useState } from 'react'
import {
  Bookmark as BookmarkIcon,
  Plus,
  Search,
  ExternalLink,
  Pin,
  Pencil,
  Trash2,
  Globe,
} from 'lucide-react'
import { PrtsButton, PrtsInput } from './PrtsFormControls'
import PrtsSelect from './PrtsSelect'
import { Modal } from './UI'
import BookmarkDialog from './BookmarkDialog'
import { filterBookmarks, type Bookmark } from '../lib/bookmarks'
import '../styles/bookmarks.css'

const PAGE_SIZE = 24
export default function BookmarksView({
  bookmarks,
  onSave,
  onDelete,
}: {
  bookmarks: Bookmark[]
  onSave: (value: Bookmark, original: Bookmark | null) => Promise<boolean>
  onDelete: (value: Bookmark) => Promise<boolean>
}) {
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState('all'),
    [pinned, setPinned] = useState(false)
  const [page, setPage] = useState(1),
    [editor, setEditor] = useState<Bookmark | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<Bookmark | null>(null),
    [busyId, setBusyId] = useState(''),
    [error, setError] = useState('')
  const categories = useMemo(
    () =>
      [...new Set(bookmarks.map((item) => item.category).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, 'zh-CN'),
      ),
    [bookmarks],
  )
  const filtered = useMemo(
    () =>
      filterBookmarks(bookmarks, {
        q: query,
        pinned,
        ...(category !== 'all' ? { category: category === 'none' ? '' : category.slice(2) } : {}),
      }),
    [bookmarks, query, category, pinned],
  )
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE)),
    currentPage = Math.min(page, pages)
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  useEffect(() => {
    const handler = () => {
      const params = new URLSearchParams(location.hash.split('?')[1] || '')
      const id = params.get('bookmark')
      if (params.get('new') === '1') setEditor(null)
      else if (id) {
        const item = bookmarks.find((item) => item.id === id)
        if (item) setEditor(item)
        else setError('该网站收藏已不存在。')
      } else return
      history.replaceState(null, '', '#bookmarks')
    }
    handler()
    window.addEventListener('hashchange', handler)
    return () => window.removeEventListener('hashchange', handler)
  }, [bookmarks])
  async function remove() {
    if (!deleting || busyId) return
    setBusyId(deleting.id)
    setError('')
    try {
      if (await onDelete(deleting)) setDeleting(null)
      else setError('删除尚未保存。请取消弹窗，按页面提示重试保存或保留草稿。')
    } catch {
      setError('删除失败，收藏已保留。')
    } finally {
      setBusyId('')
    }
  }
  async function pin(item: Bookmark) {
    if (busyId) return
    setBusyId(item.id)
    setError('')
    try {
      if (
        !(await onSave(
          { ...item, pinned: !item.pinned, updatedAt: new Date().toISOString() },
          item,
        ))
      )
        setError('置顶状态未能保存，请重试。')
    } catch {
      setError('置顶状态未能保存，请重试。')
    } finally {
      setBusyId('')
    }
  }
  return (
    <div className="page-content bookmarks-page">
      <div className="view-heading">
        <div>
          <div className="page-index mono">BOOKMARKS / COLLECTION</div>
          <h1>
            网站收藏
            <span aria-hidden="true" className="heading-dot">
              .
            </span>
          </h1>
          <p>把值得再访的网站，留在这里。</p>
        </div>
        <PrtsButton className="button button-primary" onClick={() => setEditor(null)}>
          <Plus size={17} />
          添加网站
        </PrtsButton>
      </div>
      <div className="bookmark-toolbar">
        <div className="bookmark-tabs" role="group" aria-label="网站收藏范围">
          <PrtsButton
            aria-pressed={!pinned}
            onClick={() => {
              setPinned(false)
              setPage(1)
            }}
          >
            全部<span className="mono">{bookmarks.length}</span>
          </PrtsButton>
          <PrtsButton
            aria-pressed={pinned}
            onClick={() => {
              setPinned(true)
              setPage(1)
            }}
          >
            <Pin size={14} />
            置顶<span className="mono">{bookmarks.filter((item) => item.pinned).length}</span>
          </PrtsButton>
        </div>
        <label className="workspace-search bookmark-search">
          <Search size={17} />
          <PrtsInput
            type="search"
            aria-label="搜索网站收藏"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(1)
            }}
            placeholder="搜索标题、网址、标签或备注"
          />
        </label>
        <PrtsSelect
          aria-label="筛选网站分类"
          value={category}
          onValueChange={(value) => {
            setCategory(value)
            setPage(1)
          }}
          options={[
            { value: 'all', label: '全部分类' },
            { value: 'none', label: '未分类' },
            ...categories.map((item) => ({ value: `c:${item}`, label: item })),
          ]}
        />
      </div>
      {error && (
        <p className="bookmark-error" role="alert">
          {error}
        </p>
      )}
      <div className="bookmark-list-heading mono">
        <span>收藏清单</span>
        <span>{String(filtered.length).padStart(2, '0')} LINKS</span>
      </div>
      {visible.length ? (
        <div className="bookmark-grid">
          {visible.map((item) => (
            <article className={`bookmark-card${item.pinned ? ' is-pinned' : ''}`} key={item.id}>
              <div className="bookmark-card-top">
                <span className="bookmark-site-icon" aria-hidden="true">
                  {new URL(item.url).hostname
                    .replace(/^www\./, '')
                    .slice(0, 1)
                    .toUpperCase()}
                </span>
                <span className="mono">{new URL(item.url).hostname}</span>
                <PrtsButton
                  className="icon-button"
                  aria-label={`${item.pinned ? '取消置顶' : '置顶'}：${item.title}`}
                  aria-pressed={item.pinned}
                  disabled={Boolean(busyId)}
                  onClick={() => void pin(item)}
                >
                  <Pin size={15} />
                </PrtsButton>
              </div>
              <h2>
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  {item.title}
                  <ExternalLink size={15} />
                </a>
              </h2>
              <p className="bookmark-url" title={item.url}>
                {item.url}
              </p>
              <p className={`bookmark-note${item.note ? '' : ' empty'}`}>
                {item.note || '留下一句备注，让下次更容易找到它。'}
              </p>
              <div className="bookmark-tags">
                <span className="bookmark-category">{item.category || '未分类'}</span>
                {item.tags.map((tag) => (
                  <PrtsButton
                    key={tag}
                    onClick={() => {
                      setQuery(tag)
                      setPage(1)
                    }}
                    aria-label={`搜索标签：${tag}`}
                  >
                    #{tag}
                  </PrtsButton>
                ))}
              </div>
              <div className="bookmark-card-bottom">
                <time dateTime={item.createdAt} className="mono">
                  {new Date(item.createdAt).toLocaleDateString()}
                </time>
                <div>
                  <PrtsButton
                    className="icon-button"
                    aria-label={`编辑网站：${item.title}`}
                    onClick={() => setEditor(item)}
                  >
                    <Pencil size={15} />
                  </PrtsButton>
                  <PrtsButton
                    className="icon-button"
                    aria-label={`删除网站：${item.title}`}
                    onClick={() => {
                      setDeleting(item)
                      setError('')
                    }}
                  >
                    <Trash2 size={15} />
                  </PrtsButton>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="bookmark-empty">
          <Globe size={38} />
          <h2>{bookmarks.length ? '没有匹配的网站' : '为常用的网站，留一个位置'}</h2>
          <p>
            {bookmarks.length
              ? '试试其他关键词，或清除筛选条件。'
              : '收藏工具、文章和灵感，下次从这里出发。'}
          </p>
          <PrtsButton
            className="button button-ghost"
            onClick={() =>
              bookmarks.length
                ? (setQuery(''), setCategory('all'), setPinned(false))
                : setEditor(null)
            }
          >
            <BookmarkIcon size={16} />
            {bookmarks.length ? '清除筛选' : '添加第一个网站'}
          </PrtsButton>
        </div>
      )}
      {filtered.length > PAGE_SIZE && (
        <div className="bookmark-pagination">
          <PrtsButton
            className="button button-ghost"
            disabled={currentPage === 1}
            onClick={() => setPage(currentPage - 1)}
          >
            上一页
          </PrtsButton>
          <span className="mono">
            {currentPage} / {pages}
          </span>
          <PrtsButton
            className="button button-ghost"
            disabled={currentPage === pages}
            onClick={() => setPage(currentPage + 1)}
          >
            下一页
          </PrtsButton>
        </div>
      )}
      {editor !== undefined && (
        <BookmarkDialog
          key={editor?.id ?? 'new'}
          bookmark={editor}
          bookmarks={bookmarks}
          onSave={onSave}
          onClose={() => setEditor(undefined)}
        />
      )}
      {deleting && (
        <Modal title="删除网站收藏" onClose={() => !busyId && setDeleting(null)}>
          <p className="modal-copy">确定删除「{deleting.title}」？网址、备注和标签将一起移除。</p>
          <p className="bookmark-delete-url">{deleting.url}</p>
          {error && (
            <p role="alert" className="bookmark-error">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <PrtsButton
              className="button button-ghost"
              disabled={Boolean(busyId)}
              onClick={() => setDeleting(null)}
            >
              取消
            </PrtsButton>
            <PrtsButton
              className="button danger"
              disabled={Boolean(busyId)}
              onClick={() => void remove()}
            >
              {busyId ? '正在删除…' : '确认删除'}
            </PrtsButton>
          </div>
        </Modal>
      )}
    </div>
  )
}
