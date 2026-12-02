import { useRef, useState, type FormEvent } from 'react'
import { PrtsButton, PrtsForm, PrtsInput, PrtsTextarea } from './PrtsFormControls'
import {
  createBookmark,
  validateBookmark,
  bookmarkUrl,
  duplicateBookmarks,
  type Bookmark,
} from '../lib/bookmarks'
import PlaceDraftModal, { PlaceCancelButton } from './PlaceDraftModal'
import '../styles/places.css'

export default function BookmarkDialog({
  bookmark,
  bookmarks,
  onSave,
  onClose,
}: {
  bookmark: Bookmark | null
  bookmarks: Bookmark[]
  onSave: (value: Bookmark, original: Bookmark | null) => Promise<boolean>
  onClose: () => void
}) {
  const [initial] = useState(() => bookmark ?? createBookmark())
  const expected = useRef(bookmark)
  const [draft, setDraft] = useState(initial)
  const [tags, setTags] = useState(initial.tags.join('，'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [duplicate, setDuplicate] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(initial) || tags !== initial.tags.join('，')
  const change = <K extends keyof Bookmark>(key: K, value: Bookmark[K]) => {
    setDraft((old) => ({ ...old, [key]: value }))
    setError('')
    setConfirmed(false)
    setDuplicate('')
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    try {
      const url = bookmarkUrl(draft.url)
      const value = validateBookmark({
        ...draft,
        url,
        title: draft.title.trim() || new URL(url).hostname,
        tags: tags
          .split(/[,，\n]/)
          .map((tag) => tag.trim())
          .filter(Boolean),
        updatedAt: new Date().toISOString(),
      })
      const matches = duplicateBookmarks(bookmarks, value)
      if (!confirmed && matches.length) {
        setDuplicate(matches.map((item) => item.title).join('、'))
        return
      }
      setBusy(true)
      setError('')
      const saved = await onSave(value, expected.current)
      // A failed server save remains in the store's optimistic draft queue.
      // Compare subsequent edits against our own last submitted snapshot.
      expected.current = value
      if (saved) onClose()
      else setError('保存未完成，输入已保留。请检查页面的服务器保存状态。')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败，输入已保留。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <PlaceDraftModal
      title={bookmark ? '编辑网站收藏' : '添加网站收藏'}
      dirty={dirty}
      busy={busy}
      onClose={onClose}
    >
      <PrtsForm onSubmit={submit}>
        <fieldset disabled={busy} className="place-fieldset">
          <p className="form-intro mono">BOOKMARK / {bookmark ? 'UPDATE' : 'REGISTRATION'}</p>
          <label className="form-label" htmlFor="bookmark-url">
            网站网址
          </label>
          <PrtsInput
            id="bookmark-url"
            className="field"
            type="url"
            autoFocus
            required
            maxLength={2048}
            value={draft.url}
            onChange={(event) => change('url', event.target.value)}
            placeholder="https://…"
          />
          <label className="form-label" htmlFor="bookmark-title">
            网站标题
          </label>
          <PrtsInput
            id="bookmark-title"
            className="field"
            maxLength={200}
            value={draft.title}
            onChange={(event) => change('title', event.target.value)}
            placeholder="留空使用网站域名"
          />
          <div className="form-row">
            <div>
              <label className="form-label" htmlFor="bookmark-category">
                网站分类
              </label>
              <PrtsInput
                id="bookmark-category"
                className="field"
                maxLength={40}
                value={draft.category}
                onChange={(event) => change('category', event.target.value)}
                placeholder="例如：工具、阅读、开发"
                list="bookmark-categories"
              />
              <datalist id="bookmark-categories">
                {[...new Set(bookmarks.map((item) => item.category).filter(Boolean))]
                  .sort()
                  .map((category) => (
                    <option key={category} value={category} />
                  ))}
              </datalist>
            </div>
            <div>
              <label className="form-label" htmlFor="bookmark-tags">
                网站标签
              </label>
              <PrtsInput
                id="bookmark-tags"
                className="field"
                value={tags}
                onChange={(event) => {
                  setTags(event.target.value)
                  setError('')
                  setConfirmed(false)
                }}
                placeholder="用逗号分隔"
              />
            </div>
          </div>
          <p className="field-hint">最多 10 个标签，每个最多 20 字符。</p>
          <label className="form-label" htmlFor="bookmark-note">
            收藏备注
          </label>
          <PrtsTextarea
            id="bookmark-note"
            className="field"
            rows={4}
            maxLength={5000}
            value={draft.note}
            onChange={(event) => change('note', event.target.value)}
            placeholder="值得留下的原因，或下次要看的内容…"
          />
          <label className="bookmark-pin-field">
            <PrtsInput
              type="checkbox"
              checked={draft.pinned}
              onChange={(event) => change('pinned', event.target.checked)}
            />
            置顶收藏
          </label>
        </fieldset>
        {duplicate && !confirmed && (
          <div className="place-duplicate" role="status">
            <p>这个网址已收藏：{duplicate}</p>
            <PrtsButton
              type="button"
              className="button button-ghost"
              onClick={() => setConfirmed(true)}
            >
              仍然保存
            </PrtsButton>
          </div>
        )}
        {error && (
          <p className="place-form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <PlaceCancelButton disabled={busy} />
          <PrtsButton className="button button-primary" disabled={busy || !draft.url.trim()}>
            {busy ? '正在保存…' : '保存网站'}
          </PrtsButton>
        </div>
      </PrtsForm>
    </PlaceDraftModal>
  )
}
