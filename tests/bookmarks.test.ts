import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  createBookmark,
  validateBookmark,
  bookmarkUrl,
  filterBookmarks,
  duplicateBookmarks,
} from '../src/lib/bookmarks.ts'
import { createInitialWorkspace, validateWorkspace } from '../src/lib/workspace.ts'

test('URL-only bookmarks use a host title and preserve query strings, hash routes and internal sites', () => {
  const saved = validateBookmark(createBookmark({ url: ' https://EXAMPLE.com/docs?q=a#/guide ' }))
  assert.equal(saved.url, 'https://example.com/docs?q=a#/guide')
  assert.equal(saved.title, 'example.com')
  assert.deepEqual(saved.tags, [])
  assert.equal(saved.pinned, false)
  assert.equal(bookmarkUrl('http://192.168.1.10:8080'), 'http://192.168.1.10:8080/')
  for (const url of [
    '',
    'example.com',
    'javascript:alert(1)',
    'data:text/html,hello',
    'file:///etc/passwd',
    'https://user:pass@example.com',
    'https://example.com/\npath',
  ])
    assert.throws(() => bookmarkUrl(url), url)
})

test('bookmark validation bounds every field and deduplicates normalized tags', () => {
  const base = createBookmark({
    url: 'https://example.com',
    tags: [' 学习 ', '学习', 'ＣＯＤＥ', 'code'],
  })
  assert.deepEqual(validateBookmark(base).tags, ['学习', 'ＣＯＤＥ'])
  for (const patch of [
    { id: '' },
    { title: '' },
    { title: 'x'.repeat(201) },
    { category: 'x'.repeat(41) },
    { note: 'x'.repeat(5001) },
    { tags: Array(11).fill('tag') },
    { tags: ['x'.repeat(21)] },
    { pinned: 'true' },
    { createdAt: 'bad' },
    { updatedAt: 'bad' },
  ])
    assert.throws(() => validateBookmark({ ...base, ...patch }), JSON.stringify(patch))
})

test('bookmark search intersects tokens across metadata, filters category/pinned and sorts deterministically', () => {
  const older = createBookmark({
    id: 'a',
    title: '学习笔记',
    url: 'https://example.com/docs',
    category: '开发',
    tags: ['React'],
    note: '状态管理',
    createdAt: '2026-01-01T00:00:00Z',
  })
  const newer = createBookmark({
    ...older,
    id: 'b',
    title: '新笔记',
    createdAt: '2026-02-01T00:00:00Z',
  })
  const pinned = createBookmark({
    id: 'c',
    title: '常用',
    url: 'https://other.example',
    pinned: true,
    category: '工具',
    createdAt: '2025-01-01T00:00:00Z',
  })
  assert.deepEqual(
    filterBookmarks([older, newer, pinned], {}).map((item) => item.id),
    ['c', 'b', 'a'],
  )
  assert.deepEqual(
    filterBookmarks([older, newer, pinned], { q: 'Ｒｅａｃｔ 状态', category: '开发' }).map(
      (item) => item.id,
    ),
    ['b', 'a'],
  )
  assert.deepEqual(
    filterBookmarks([older, newer, pinned], { pinned: true }).map((item) => item.id),
    ['c'],
  )
  assert.deepEqual(
    duplicateBookmarks([older], { ...older, id: 'new', url: 'https://EXAMPLE.com/docs' }).map(
      (item) => item.id,
    ),
    ['a'],
  )
  assert.deepEqual(
    duplicateBookmarks([older], { ...older, id: 'new', url: 'https://example.com/docs#other' }),
    [],
  )
})

test('workspace JSON includes bookmarks, old backups migrate empty and malformed imports fail', () => {
  const base = createInitialWorkspace()
  assert.deepEqual(base.bookmarks, [])
  const saved = {
    ...base,
    bookmarks: [createBookmark({ url: 'https://example.com', note: '备份备注' })],
  }
  assert.deepEqual(validateWorkspace(JSON.parse(JSON.stringify(saved))), saved)
  const { bookmarks, ...legacy } = saved
  assert.deepEqual(validateWorkspace(legacy).bookmarks, [])
  assert.throws(() => validateWorkspace({ ...saved, bookmarks: null }))
  assert.throws(() => validateWorkspace({ ...saved, bookmarks: [bookmarks[0], bookmarks[0]] }))
})
