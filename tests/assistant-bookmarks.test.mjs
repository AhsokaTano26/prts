import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDatabase } from '../server/database.mjs'
import { createStorage } from '../server/storage.mjs'
import { createWorkspaceTools } from '../server/assistant-tools.mjs'
import { createInitialWorkspace } from '../src/lib/workspace.ts'
import { createBookmark } from '../src/lib/bookmarks.ts'
import { parseAssistantActions } from '../src/lib/assistantTools.ts'
const stamp = '2026-12-02T03:00:00.000Z'
function setup(t, bookmarks = [], automatic = false) {
  const db = createDatabase()
  t.after(() => db.close())
  const store = createStorage(db)
  const save = (value) =>
    store.putDocument('workspace', {
      value,
      expectedRevision: store.getDocument('workspace')?.revision ?? 0,
      mutationId: crypto.randomUUID(),
    })
  save({ ...createInitialWorkspace(), bookmarks })
  if (automatic)
    store.putDocument('preferences', {
      value: {
        motionEnabled: true,
        assistantMode: 'ai',
        assistant: { persona: 'prts', knowledge: 'none' },
        assistantAutoConfirm: true,
      },
      expectedRevision: 0,
      mutationId: crypto.randomUUID(),
    })
  const tools = createWorkspaceTools(db, store, { now: () => Date.parse(stamp) }),
    agent = tools.session()
  const call = (name, args) => agent.execute(name, JSON.stringify(args))
  const apply = (actions) =>
    tools.decideBatch(
      actions.map((item) => item.id),
      'apply',
    )
  return {
    db,
    store,
    tools,
    agent,
    call,
    apply,
    save,
    state: () => store.getDocument('workspace').value,
  }
}
test('AI website capture uses URL-only defaults, previews changes, confirms once and deduplicates canonical URLs', (t) => {
  const c = setup(t)
  const result = c.call('propose_workspace_change', {
    operation: 'create_bookmark',
    fields: { url: 'https://EXAMPLE.com', note: '稍后阅读', tags: ['文档'] },
  })
  assert.equal(result.error, undefined)
  assert.equal(result.requiresConfirmation, true)
  assert.equal(parseAssistantActions([result.action])[0].operation, 'create_bookmark')
  assert.match(result.action.preview, /https:\/\/example.com\//)
  assert.match(result.action.preview, /稍后阅读/)
  assert.equal(c.state().bookmarks.length, 0)
  c.apply([result.action])
  c.apply([result.action])
  assert.equal(c.state().bookmarks[0].title, 'example.com')
  assert.equal(c.state().bookmarks[0].createdAt, stamp)
  const duplicate = c.call('propose_workspace_change', {
    operation: 'create_bookmark',
    fields: { url: 'https://example.com/' },
  })
  assert.equal(duplicate.skipped.length, 1)
  assert.equal(c.state().bookmarks.length, 1)
})
test('AI website update/delete preserve identities, show URL and edited values and reject stale writes atomically', (t) => {
  const bookmark = createBookmark({
    title: '文档',
    url: 'https://example.com/#/old',
    note: '旧备注',
  })
  const c = setup(t, [bookmark])
  const result = c.call('propose_workspace_changes', {
    changes: [
      {
        operation: 'update_bookmark',
        id: bookmark.id,
        fields: { note: '新备注', category: '开发', pinned: true },
      },
      { operation: 'create_task', fields: { title: '不能部分写入' } },
    ],
  })
  assert.equal(result.error, undefined)
  assert.match(result.actions[0].preview, /https:\/\/example.com\/#\/old/)
  assert.match(result.actions[0].preview, /旧备注/)
  assert.match(result.actions[0].preview, /新备注/)
  c.save({ ...c.state(), bookmarks: [{ ...bookmark, note: '其他页面刚改过' }] })
  assert.throws(() => c.apply(result.actions), /数据已变化/)
  assert.ok(!c.state().tasks.some((item) => item.title === '不能部分写入'))
  const fresh = c.tools
    .session()
    .execute(
      'propose_workspace_change',
      JSON.stringify({ operation: 'delete_bookmark', id: bookmark.id }),
    )
  assert.equal(fresh.error, undefined)
  assert.match(fresh.action.preview, /https:\/\/example.com\/#\/old/)
  c.apply([fresh.action])
  assert.equal(c.state().bookmarks.length, 0)
})
test('AI bookmark summaries are bounded, searches include note/tags, explicit reads paginate and mixed edits auto-confirm', (t) => {
  const bookmarks = Array.from({ length: 12 }, (_, i) =>
    createBookmark({
      id: `bookmark-${i}`,
      title: `文档${i}`,
      url: `https://example.com/${i}`,
      tags: ['工具'],
      note: '私人备注'.repeat(1200),
    }),
  )
  const c = setup(t, bookmarks, true)
  assert.equal(c.tools.overview().counts.bookmarks, 12)
  assert.equal(c.tools.overview().bookmarks.length, 10)
  assert.ok(!JSON.stringify(c.tools.overview()).includes('私人备注'))
  const search = c.call('search_workspace', {
    kind: 'bookmarks',
    query: '工具 私人',
    offset: 10,
    limit: 1,
  })
  assert.equal(search.total, 12)
  assert.equal(search.results.length, 1)
  const read = c.call('read_workspace_item', {
    kind: 'bookmark',
    id: 'bookmark-0',
    offset: 30,
    limit: 50,
  })
  assert.equal(read.note.length, 50)
  assert.equal(read.hasMore, true)
  const result = c.call('propose_workspace_changes', {
    changes: [
      { operation: 'update_bookmark', id: 'bookmark-0', fields: { title: '更新的网站', note: '' } },
      { operation: 'delete_bookmark', id: 'bookmark-1' },
      { operation: 'create_bookmark', fields: { title: '新网站', url: 'https://example.com/new' } },
    ],
  })
  assert.equal(result.error, undefined)
  assert.equal(result.requiresConfirmation, false)
  assert.ok(c.agent.finalize().actions.every((item) => item.status === 'applied'))
  assert.equal(c.state().bookmarks.length, 12)
  assert.equal(c.state().bookmarks.find((item) => item.id === 'bookmark-0').note, '')
  assert.equal(
    c.state().bookmarks.find((item) => item.id === 'bookmark-0').createdAt,
    bookmarks[0].createdAt,
  )
})
test('protected bookmark fields and unsafe URLs never produce partial action batches', (t) => {
  const original = createBookmark({ url: 'https://example.com' }),
    c = setup(t, [original])
  for (const fields of [
    { url: 'javascript:alert(1)' },
    { url: 'https://user:secret@example.com' },
    { id: 'chosen', url: original.url },
    { createdAt: stamp, url: original.url },
    { tags: ['x'.repeat(21)], url: original.url },
  ])
    assert.ok(
      c.call('propose_workspace_changes', {
        changes: [
          { operation: 'create_task', fields: { title: '不能部分准备' } },
          { operation: 'create_bookmark', fields },
        ],
      }).error,
    )
  assert.ok(
    c.call('propose_workspace_change', {
      operation: 'update_bookmark',
      id: original.id,
      fields: {},
    }).error,
  )
  assert.ok(
    c.call('propose_workspace_change', {
      operation: 'update_bookmark',
      id: 'missing',
      fields: { title: 'x' },
    }).error,
  )
  assert.ok(
    c.call('propose_workspace_change', {
      operation: 'delete_bookmark',
      id: original.id,
      fields: { title: 'x' },
    }).error,
  )
  assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM prts_assistant_actions').get().n, 0)
})
