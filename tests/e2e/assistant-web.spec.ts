import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { test, expect, waitSaved } from './fixture'

test.use({ serviceWorkers: 'block' })
test('AI searches and reads a webpage, shows real tool sources and retains them after reload', async ({
  page,
}) => {
  let round = 0
  const requests: { messages: { role: string; content: string }[] }[] = []
  const tool = (name: string, args: unknown) => ({
    id: randomUUID(),
    type: 'function',
    function: { name, arguments: JSON.stringify(args) },
  })
  const upstream = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    requests.push(JSON.parse(raw))
    const message =
      round++ === 0
        ? { content: null, tool_calls: [tool('search_web', { query: '联网测试文档' })] }
        : round === 2
          ? {
              content: null,
              tool_calls: [tool('read_webpage', { url: 'https://example.com/docs' })],
            }
          : { content: '已查阅[联网测试文档](https://example.com/docs)，这是公开网页的正文。' }
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message }] }))
  })
  await new Promise<void>((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  try {
    const address = upstream.address()
    if (!address || typeof address === 'string') throw new Error('No mock upstream port')
    await page.request.post('/api/auth/login', {
      data: { password: 'prts-e2e-test-password-only' },
    })
    const settings = await (await page.request.get('/api/settings/ai')).json()
    expect(
      (
        await page.request.put('/api/settings/ai', {
          data: {
            ...settings,
            baseUrl: `http://127.0.0.1:${address.port}`,
            model: 'web-e2e',
            apiKey: 'fake-model-key-only',
          },
        })
      ).ok(),
    ).toBe(true)
    await page.addInitScript(() => sessionStorage.setItem('prts-boot-seen', '1'))
    await page.goto('/#assistant')
    await page.getByRole('button', { name: 'AI 对话', exact: true }).click()
    await waitSaved(page)
    await page.getByLabel('发送给 PRTS 的消息').fill('请联网搜索并读取测试文档')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    const sources = page.locator('.message-sources').filter({ hasText: '联网来源' })
    await expect(sources).toContainText('联网来源 · 1 条')
    await sources.getByText('联网来源 · 1 条', { exact: true }).click()
    await expect(sources.getByRole('link', { name: '联网测试文档', exact: true })).toHaveAttribute(
      'href',
      'https://example.com/docs',
    )
    await expect(sources).toContainText('已读取网页')
    await expect(page.locator('.assistant-tool-usage')).toContainText('联网搜索')
    await expect(page.locator('.assistant-tool-usage')).toContainText('读取网页')
    expect(requests[1].messages.at(-1)?.content).toContain('公开搜索摘要')
    expect(requests[2].messages.at(-1)?.content).toContain('公开网页的正文')
    await waitSaved(page)
    await page.reload()
    await sources.getByText('联网来源 · 1 条', { exact: true }).click()
    await expect(sources).toContainText('已读取网页')
    await page.setViewportSize({ width: 320, height: 844 })
    await expect(page.locator('.sidebar')).toHaveCSS('visibility', 'hidden')
    await sources.scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false)
    await page.screenshot({ path: '/tmp/prts-ai-web-sources-320.png' })
  } finally {
    upstream.closeAllConnections()
    await new Promise<void>((resolve) => upstream.close(() => resolve()))
  }
})
