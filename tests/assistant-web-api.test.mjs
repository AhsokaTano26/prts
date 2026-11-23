import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createServer as httpServer } from 'node:http'
import { createServer } from '../server/index.mjs'
import { createSettings } from '../server/settings.mjs'
import { createStorage } from '../server/storage.mjs'
import { createInitialWorkspace } from '../src/lib/workspace.ts'

const tool = (name, args) => ({
  id: crypto.randomUUID(),
  type: 'function',
  function: { name, arguments: JSON.stringify(args) },
})
async function listen(t, server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })
  return `http://127.0.0.1:${server.address().port}`
}
async function fixture(t, options = {}) {
  const requests = [],
    webRequests = []
  const upstream = await listen(
    t,
    httpServer(async (req, res) => {
      let raw = ''
      for await (const chunk of req) raw += chunk
      const body = JSON.parse(raw),
        round = requests.length
      requests.push(body)
      const message = options.reply
        ? options.reply(round, body)
        : round === 0
          ? { content: null, tool_calls: [tool('search_web', { query: '示例文档' })] }
          : round === 1
            ? {
                content: null,
                tool_calls: [tool('read_webpage', { url: 'https://example.com/docs' })],
              }
            : { content: '我查阅了[示例文档](https://example.com/docs)。' }
      res.setHeader('content-type', 'application/json')
      res.end(JSON.stringify({ choices: [{ message }] }))
    }),
  )
  const server = createServer({
    env: { PRTS_PASSWORD: 'web-api-test-only' },
    ...(options.timeoutMs ? { upstreamTimeoutMs: options.timeoutMs } : {}),
    webOptions: {
      fetchImpl: async (url, request) => {
        webRequests.push({ url, ...request })
        if (options.fetchImpl) return options.fetchImpl(url, request)
        return new Response(
          JSON.stringify(
            url.endsWith('/search')
              ? {
                  results: [
                    { title: '示例文档', url: 'https://example.com/docs', content: '搜索摘要' },
                  ],
                }
              : {
                  results: [
                    { url: 'https://example.com/docs', raw_content: '网页正文，仅作事实资料。' },
                  ],
                },
          ),
        )
      },
    },
  })
  const storage = createStorage(server.database)
  const workspace = createInitialWorkspace()
  workspace.notes[0].content = 'PRIVATE_WORKSPACE_CONTENT'
  storage.putDocument('workspace', {
    value: workspace,
    expectedRevision: 0,
    mutationId: crypto.randomUUID(),
  })
  storage.putDocument('preferences', {
    value: {
      motionEnabled: false,
      assistant: { persona: 'prts', knowledge: 'none' },
      assistantMode: 'ai',
      assistantAutoConfirm: Boolean(options.automatic),
    },
    expectedRevision: 0,
    mutationId: crypto.randomUUID(),
  })
  const settings = createSettings(server.database)
  settings.update({
    ...settings.read(),
    baseUrl: upstream,
    apiKey: 'model-private-test-key',
    model: 'web-test-model',
    webEnabled: options.enabled ?? true,
    webApiKey: 'web-private-test-key',
  })
  const base = await listen(t, server)
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'web-api-test-only' }),
  })
  const cookie = login.headers.get('set-cookie').split(';')[0]
  const call = (path, body, signal) =>
    fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { cookie, 'content-type': 'application/json' },
      signal,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const chat = (signal) =>
    call(
      '/api/chat',
      { messages: [{ role: 'user', content: '请联网查询并读取示例文档。' }], knowledge: 'none' },
      signal,
    )
  return { requests, webRequests, storage, call, chat }
}

test('real HTTP agent awaits search/read results, cites sources and persists them without leaking keys', async (t) => {
  const client = await fixture(t)
  const response = await client.chat()
  assert.equal(response.status, 200)
  const answer = await response.json()
  assert.equal(client.requests.length, 3)
  assert.equal(client.webRequests.length, 2)
  assert.match(client.requests[1].messages.at(-1).content, /搜索摘要/)
  assert.match(client.requests[2].messages.at(-1).content, /网页正文/)
  assert.deepEqual(answer.toolsUsed, [
    { name: 'search_web', status: 'ok' },
    { name: 'read_webpage', status: 'ok' },
  ])
  assert.equal(answer.webSources.length, 1)
  assert.equal(answer.webSources[0].kind, 'page')
  assert.doesNotMatch(
    JSON.stringify(client.requests),
    /web-private-test-key|model-private-test-key/,
  )
  assert.ok(client.webRequests.every((item) => !item.body.includes('PRIVATE_WORKSPACE_CONTENT')))
  const saved = await client.call('/api/messages', {
    messages: [
      {
        id: crypto.randomUUID(),
        role: 'assistant',
        mode: 'ai',
        content: answer.message,
        webSources: answer.webSources,
        toolsUsed: answer.toolsUsed,
      },
    ],
  })
  assert.equal(saved.status, 200)
  const history = await (await client.call('/api/messages')).json()
  assert.deepEqual(history.messages[0].webSources, answer.webSources)
})

test('disabled web access removes schemas and rejects a model attempting to call them', async (t) => {
  const client = await fixture(t, {
    enabled: false,
    reply: (round) =>
      round === 0
        ? { content: null, tool_calls: [tool('search_web', { query: 'test' })] }
        : { content: '联网已关闭。' },
  })
  const answer = await (await client.chat()).json()
  assert.ok(!client.requests[0].tools.some((item) => item.function.name === 'search_web'))
  assert.match(client.requests[1].messages.at(-1).content, /不可用/)
  assert.equal(client.webRequests.length, 0)
  assert.equal(answer.toolsUsed[0].status, 'error')
})

test('global timeout aborts web transport and never auto-applies previously prepared changes', async (t) => {
  let aborted = false
  const client = await fixture(t, {
    automatic: true,
    timeoutMs: 80,
    fetchImpl: async (_url, { signal }) => {
      signal.addEventListener(
        'abort',
        () => {
          aborted = true
        },
        { once: true },
      )
      return new Promise(() => {})
    },
    reply: () => ({
      content: null,
      tool_calls: [
        tool('propose_workspace_change', {
          operation: 'create_task',
          fields: { title: '超时不能写入' },
        }),
        tool('search_web', { query: 'timeout' }),
      ],
    }),
  })
  const response = await client.chat()
  assert.equal(response.status, 504)
  assert.equal(aborted, true)
  assert.ok(
    !client.storage
      .getDocument('workspace')
      .value.tasks.some((item) => item.title === '超时不能写入'),
  )
})

test('provider rate limit becomes a visible tool error with no invented citation', async (t) => {
  const client = await fixture(t, {
    fetchImpl: async () => new Response('secret-upstream-body', { status: 429 }),
    reply: (round) =>
      round === 0
        ? { content: null, tool_calls: [tool('search_web', { query: 'test' })] }
        : { content: '联网额度不足，暂时无法核实。' },
  })
  const answer = await (await client.chat()).json()
  assert.match(client.requests[1].messages.at(-1).content, /额度/)
  assert.doesNotMatch(JSON.stringify(client.requests), /secret-upstream-body/)
  assert.equal(answer.toolsUsed[0].status, 'error')
  assert.equal(answer.webSources, undefined)
})
