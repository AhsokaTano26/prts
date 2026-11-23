import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createWebTools, WEB_TOOLS } from '../server/assistant-web.mjs'
import { parseWebSources } from '../src/lib/webSources.ts'

const stamp = '2026-11-23T10:00:00.000Z'
const json = (data, status = 200) => new Response(JSON.stringify(data), { status })
const run = (agent, name, args, options) => agent.execute(name, JSON.stringify(args), options)

test('search uses the fixed keyless endpoint, returns bounded public sources and validates parameters', async () => {
  const requests = []
  const agent = createWebTools({
    now: () => Date.parse(stamp),
    fetchImpl: async (url, options) => {
      requests.push({ url, ...options })
      return json({
        results: [
          { title: '官方文档', url: 'https://example.com/docs', content: '内容'.repeat(1000) },
          { title: 'duplicate', url: 'https://example.com/docs#part', content: '重复' },
          { title: 'local', url: 'http://127.0.0.1/admin', content: '不应出现' },
          { title: 'script', url: 'javascript:alert(1)' },
        ],
      })
    },
  })
  const result = await run(agent, 'search_web', { query: '官方文档', timeRange: 'month' })
  assert.equal(result.error, undefined)
  assert.equal(requests[0].url, 'https://api.tavily.com/search')
  assert.equal(requests[0].headers['X-Tavily-Access-Mode'], 'keyless')
  assert.equal(requests[0].headers.authorization, undefined)
  assert.equal(JSON.parse(requests[0].body).time_range, 'month')
  assert.equal(result.results.length, 1)
  assert.ok(result.results[0].content.length <= 1200)
  assert.deepEqual(parseWebSources(agent.sources), [
    { title: '官方文档', url: 'https://example.com/docs', fetchedAt: stamp, kind: 'search' },
  ])
  for (const args of [
    { query: '' },
    { query: 'x'.repeat(501) },
    { query: 'q', timeRange: 'forever' },
    { query: 'q', apiKey: 'injected' },
  ])
    assert.ok((await run(agent, 'search_web', args)).error)
  assert.equal(requests.length, 1)
  assert.ok(WEB_TOOLS.some((tool) => tool.function.name === 'read_webpage'))
})

test('page extraction paginates cached text, upgrades citations, and never sends a search key to the target site', async () => {
  const requests = []
  const content = '网页正文'.repeat(3000)
  const agent = createWebTools({
    apiKey: 'private-test-key',
    fetchImpl: async (url, options) => {
      requests.push({ url, ...options })
      return url.endsWith('/search')
        ? json({
            results: [{ title: '原始标题', url: 'https://example.com/page', content: '摘要' }],
          })
        : json({
            results: [{ url: 'https://example.com/page', raw_content: content }],
            failed_results: [],
          })
    },
  })
  await run(agent, 'search_web', { query: '网页' })
  const first = await run(agent, 'read_webpage', { url: 'https://example.com/page', limit: 100 })
  const second = await run(agent, 'read_webpage', {
    url: 'https://example.com/page',
    offset: 100,
    limit: 100,
  })
  assert.equal(first.content, content.slice(0, 100))
  assert.equal(second.content, content.slice(100, 200))
  assert.equal(second.hasMore, true)
  assert.equal(second.totalCharacters, content.length)
  assert.equal(requests.length, 2)
  assert.equal(requests[1].url, 'https://api.tavily.com/extract')
  assert.equal(requests[1].headers.authorization, 'Bearer private-test-key')
  assert.equal(requests[1].headers['X-Tavily-Access-Mode'], undefined)
  assert.equal(agent.sources.length, 1)
  assert.equal(agent.sources[0].kind, 'page')
  assert.equal(agent.sources[0].title, '原始标题')
  assert.ok(!JSON.stringify(first).includes('private-test-key'))
})

test('non-public or credentialed URLs and invalid pagination never reach the provider', async () => {
  const agent = createWebTools({
    fetchImpl: async () => {
      assert.fail('must not fetch')
    },
  })
  for (const url of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'http://user:secret@example.com',
    'http://localhost',
    'http://service.local',
    'http://127.1',
    'http://0x7f000001',
    'http://10.0.0.1',
    'http://192.168.1.2',
    'http://169.254.169.254',
    'http://100.64.0.1',
    'http://[::1]',
    'http://[::ffff:127.0.0.1]',
  ])
    assert.ok((await run(agent, 'read_webpage', { url })).error, url)
  for (const args of [{ offset: -1 }, { limit: 9000 }, { limit: 1.1 }, { headers: {} }])
    assert.ok((await run(agent, 'read_webpage', { url: 'https://example.com', ...args })).error)
})

test('provider failures, oversized responses and unsupported extraction never create false sources', async () => {
  for (const [response, pattern] of [
    [json({ error: { message: 'private-test-key upstream detail' } }, 429), /额度|频率/],
    [json({}, 401), /密钥/],
    [json({}, 500), /不可用/],
    [new Response('not JSON'), /响应/],
    [new Response('x'.repeat(1_048_577)), /过大/],
  ]) {
    const agent = createWebTools({ fetchImpl: async () => response })
    const result = await run(agent, 'search_web', { query: '查询' })
    assert.match(result.error, pattern)
    assert.doesNotMatch(result.error, /private-test-key/)
    assert.equal(agent.sources.length, 0)
  }
  const agent = createWebTools({
    fetchImpl: async () =>
      json({ results: [], failed_results: [{ url: 'https://example.com', error: 'blocked' }] }),
  })
  assert.match((await run(agent, 'read_webpage', { url: 'https://example.com' })).error, /读取/)
  assert.equal(agent.sources.length, 0)
})

test('network timeouts and cancellation settle even if transport ignores the signal', async () => {
  const agent = createWebTools({ timeoutMs: 15, fetchImpl: () => new Promise(() => {}) })
  const timer = setTimeout(() => {}, 1000)
  try {
    assert.match((await run(agent, 'search_web', { query: 'timeout' })).error, /超时/)
    const controller = new AbortController()
    const pending = run(agent, 'search_web', { query: 'cancel' }, { signal: controller.signal })
    controller.abort()
    assert.match((await pending).error, /取消/)
  } finally {
    clearTimeout(timer)
  }
})

test('network request budget is bounded and empty searches remain explicit', async () => {
  let calls = 0
  const agent = createWebTools({
    fetchImpl: async () => {
      calls++
      return json({ results: [] })
    },
  })
  for (let i = 0; i < 8; i++) {
    const result = await run(agent, 'search_web', { query: `查询 ${i}` })
    assert.equal(result.error, undefined)
    assert.deepEqual(result.results, [])
  }
  assert.match((await run(agent, 'search_web', { query: '超量' })).error, /上限/)
  assert.equal(calls, 8)
})

test('stored web citations reject executable links, invalid metadata and oversized lists', () => {
  const valid = { title: '网页', url: 'https://example.com', fetchedAt: stamp, kind: 'page' }
  assert.equal(parseWebSources([valid]).length, 1)
  for (const source of [
    { ...valid, url: 'javascript:alert(1)' },
    { ...valid, kind: 'fake' },
    { ...valid, fetchedAt: 'invalid' },
    { ...valid, title: 'x'.repeat(301) },
  ])
    assert.throws(() => parseWebSources([source]))
  assert.throws(() => parseWebSources(Array(41).fill(valid)))
})

test('later search results and their extracted pages remain in persisted citations beyond twenty sources', async () => {
  let batch = 0
  const agent = createWebTools({
    fetchImpl: async (url) => {
      if (url.endsWith('/extract'))
        return json({
          results: [{ url: 'https://example.com/page-21', raw_content: '第21个来源正文' }],
        })
      const offset = batch++ * 5
      return json({
        results: Array.from({ length: 5 }, (_, i) => ({
          title: `来源${offset + i + 1}`,
          url: `https://example.com/page-${offset + i + 1}`,
          content: '摘要',
        })),
      })
    },
  })
  for (let i = 0; i < 5; i++)
    assert.equal((await run(agent, 'search_web', { query: `搜索 ${i}` })).error, undefined)
  assert.equal(
    (await run(agent, 'read_webpage', { url: 'https://example.com/page-21' })).content,
    '第21个来源正文',
  )
  const stored = parseWebSources(agent.sources)
  assert.equal(stored.length, 25)
  assert.equal(stored.find((item) => item.url === 'https://example.com/page-21').kind, 'page')
})
