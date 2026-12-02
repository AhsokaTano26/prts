import { HttpError } from './errors.mjs'
import { createBookmark, validateBookmark } from '../src/lib/bookmarks.ts'

const allowed = ['title', 'url', 'category', 'tags', 'note', 'pinned']
export function changeBookmark(items, change, now) {
  const { operation, id, fields = {} } = change
  if (
    Object.keys(fields).some(
      (key) => !(operation === 'delete_bookmark' ? [] : allowed).includes(key),
    )
  )
    throw new HttpError(400, '不支持的网站收藏字段；不能指定 ID、时间戳或其他配置。')
  const original = operation === 'create_bookmark' ? null : items.find((item) => item.id === id)
  if (operation !== 'create_bookmark' && !original)
    throw new HttpError(404, '该网站收藏不存在，请重新检索。')
  if (operation === 'delete_bookmark')
    return {
      items: items.filter((item) => item.id !== id),
      before: original,
      after: null,
      summary: `删除网站收藏：${original.title}`,
    }
  if (operation === 'update_bookmark' && !Object.keys(fields).length)
    throw new HttpError(400, '请提供需要修改的网站收藏字段。')
  const stamp = new Date(now).toISOString()
  let value
  try {
    value = validateBookmark(
      original
        ? { ...original, ...fields, updatedAt: stamp }
        : createBookmark({ ...fields, id, createdAt: stamp, updatedAt: stamp }),
    )
  } catch (error) {
    throw new HttpError(400, error.message)
  }
  return {
    items: original ? items.map((item) => (item.id === id ? value : item)) : [value, ...items],
    before: original,
    after: value,
    summary: `${original ? '更新网站收藏' : '收藏网站'}：${value.title}`,
  }
}
export function bookmarkMetadata({ note, ...metadata }) {
  return metadata
}
export function readBookmark(bookmark, offset, limit) {
  return {
    ...bookmarkMetadata(bookmark),
    note: bookmark.note.slice(offset, offset + limit),
    offset,
    totalCharacters: bookmark.note.length,
    hasMore: offset + limit < bookmark.note.length,
  }
}
