import { makeId } from './workspace.ts'

export interface Bookmark {
  id: string
  title: string
  url: string
  category: string
  tags: string[]
  note: string
  pinned: boolean
  createdAt: string
  updatedAt: string
}
const normalized = (value: string) =>
  value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase()
function text(value: unknown, label: string, max: number, required = false): string {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    value.includes('\0') ||
    (required && !value.trim())
  )
    throw new Error(`${label}${required ? '不能为空，且' : ''}最多 ${max} 个字符。`)
  return value
}
export function bookmarkUrl(value: unknown): string {
  const input = text(value, '网址', 2048, true).trim()
  try {
    if (/[\u0000-\u0020\u007f]/.test(input)) throw new Error()
    const url = new URL(input)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new Error()
    const result = url.href
    if (result.length > 2048) throw new Error()
    return result
  } catch {
    throw new Error('请输入完整的 HTTP(S) 网址，不能包含账号密码或空白字符。')
  }
}
export function validateBookmark(value: unknown): Bookmark {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('网站收藏格式无效。')
  const item = value as Record<string, unknown>
  if (!Array.isArray(item.tags) || item.tags.length > 10) throw new Error('网站标签最多 10 个。')
  const tags = item.tags.map((tag) => text(tag, '网站标签', 20, true).trim())
  if (typeof item.pinned !== 'boolean') throw new Error('网站置顶状态无效。')
  const stamp = (value: unknown) => {
    const result = text(value, '收藏时间', 40, true)
    if (!/^\d{4}-\d\d-\d\dT/.test(result) || !Number.isFinite(Date.parse(result)))
      throw new Error('收藏时间无效。')
    return result
  }
  return {
    id: text(item.id, '网站收藏 ID', 200, true),
    title: text(item.title, '网站标题', 200, true).trim(),
    url: bookmarkUrl(item.url),
    category: text(item.category, '网站分类', 40).trim(),
    tags: tags.filter(
      (tag, index) => tags.findIndex((other) => normalized(other) === normalized(tag)) === index,
    ),
    note: text(item.note, '网站备注', 5000),
    pinned: item.pinned,
    createdAt: stamp(item.createdAt),
    updatedAt: stamp(item.updatedAt),
  }
}
export function createBookmark(input: Partial<Bookmark> = {}): Bookmark {
  const stamp = new Date().toISOString()
  const url = input.url ? bookmarkUrl(input.url) : ''
  return {
    id: makeId(),
    title: url ? new URL(url).hostname : '',
    category: '',
    tags: [],
    note: '',
    pinned: false,
    createdAt: stamp,
    updatedAt: stamp,
    ...input,
    url,
  }
}
export function bookmarkMatchesQuery(bookmark: Bookmark, query: string): boolean {
  const haystack = normalized(
    [bookmark.title, bookmark.url, bookmark.category, ...bookmark.tags, bookmark.note].join(' '),
  )
  return normalized(query)
    .split(' ')
    .filter(Boolean)
    .every((word) => haystack.includes(word))
}
export function filterBookmarks(
  bookmarks: Bookmark[],
  filters: { q?: string; category?: string; pinned?: boolean },
): Bookmark[] {
  return bookmarks
    .filter(
      (item) =>
        (!filters.q || bookmarkMatchesQuery(item, filters.q)) &&
        (filters.category === undefined || item.category === filters.category) &&
        (!filters.pinned || item.pinned),
    )
    .sort(
      (a, b) =>
        Number(b.pinned) - Number(a.pinned) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
        a.title.localeCompare(b.title, 'zh-CN') ||
        a.id.localeCompare(b.id),
    )
}
export function duplicateBookmarks(bookmarks: Bookmark[], candidate: Bookmark): Bookmark[] {
  return bookmarks.filter(
    (item) => item.id !== candidate.id && bookmarkUrl(item.url) === bookmarkUrl(candidate.url),
  )
}
