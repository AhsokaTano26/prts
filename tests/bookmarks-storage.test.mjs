import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDatabase } from '../server/database.mjs'
import { createStorage } from '../server/storage.mjs'
import { createInitialWorkspace } from '../src/lib/workspace.ts'
import { createBookmark } from '../src/lib/bookmarks.ts'
const write = (value, expectedRevision) => ({
  value,
  expectedRevision,
  mutationId: crypto.randomUUID(),
})

test('older tabs preserve bookmarks, explicit empty clears, stale and malformed writes cannot erase data', (t) => {
  const database = createDatabase()
  t.after(() => database.close())
  const store = createStorage(database)
  const original = {
    ...createInitialWorkspace(),
    bookmarks: [createBookmark({ url: 'https://example.com', note: '收藏备注' })],
  }
  store.putDocument('workspace', write(original, 0))
  const { bookmarks, ...older } = original
  assert.deepEqual(store.putDocument('workspace', write(older, 1)).value.bookmarks, bookmarks)
  assert.throws(() => store.putDocument('workspace', write({ ...original, bookmarks: [] }, 1)), {
    status: 409,
  })
  assert.throws(
    () =>
      store.putDocument(
        'workspace',
        write({ ...original, bookmarks: [{ ...bookmarks[0], url: 'javascript:alert(1)' }] }, 2),
      ),
    { status: 400 },
  )
  assert.deepEqual(store.getDocument('workspace').value.bookmarks, bookmarks)
  assert.deepEqual(
    store.putDocument('workspace', write({ ...original, bookmarks: [] }, 2)).value.bookmarks,
    [],
  )
})

test('authoritative backup import explicitly clears bookmarks missing in a legacy backup', (t) => {
  const database = createDatabase()
  t.after(() => database.close())
  const store = createStorage(database)
  const original = {
    ...createInitialWorkspace(),
    bookmarks: [createBookmark({ url: 'https://example.com' })],
  }
  store.putDocument('workspace', write(original, 0))
  const { bookmarks, ...older } = original
  const restored = store.importDocuments({
    documents: {
      workspace: older,
      preferences: {
        motionEnabled: true,
        assistant: { persona: 'prts', knowledge: 'none' },
        assistantMode: 'local',
      },
    },
    expectedRevisions: { workspace: 1, preferences: 0, focus: 0 },
    mutationId: crypto.randomUUID(),
  })
  assert.deepEqual(restored.documents.workspace.value.bookmarks, [])
})
