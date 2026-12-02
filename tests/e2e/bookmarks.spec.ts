import { test, expect, waitSaved, type Page } from './fixture'
import { createBookmark } from '../../src/lib/bookmarks'

test.use({ serviceWorkers: 'block' })
async function open(page: Page) {
  await page.request.post('/api/auth/login', { data: { password: 'prts-e2e-test-password-only' } })
  await page.addInitScript(() => sessionStorage.setItem('prts-boot-seen', '1'))
  await page.goto('/#bookmarks')
  await expect(page.getByRole('heading', { name: '网站收藏', exact: false })).toBeVisible()
}
const state = async (page: Page) =>
  (await (await page.request.get('/api/state')).json()).documents.workspace.value

test('website bookmarks create, edit, pin, filter, search globally, back up and delete with confirmation', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await open(page)
  await page.getByRole('button', { name: '添加网站', exact: true }).click()
  await page.getByLabel('网站网址', { exact: true }).fill('https://example.com/docs#/react?lang=zh')
  await page.getByLabel('网站标题', { exact: true }).fill('前端工具箱')
  await page.getByLabel('网站分类', { exact: true }).fill('开发')
  await page.getByLabel('网站标签', { exact: true }).fill('React，文档')
  await page.getByLabel('收藏备注', { exact: true }).fill('状态管理参考\n下次继续阅读')
  await page.getByRole('button', { name: '保存网站', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('link', { name: '前端工具箱', exact: true })).toHaveAttribute(
    'href',
    'https://example.com/docs#/react?lang=zh',
  )
  await expect(page.getByRole('link', { name: '前端工具箱', exact: true })).toHaveAttribute(
    'target',
    '_blank',
  )
  await page.reload()
  await expect(page.getByRole('link', { name: '前端工具箱', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '置顶：前端工具箱', exact: true }).click()
  await expect(
    page.getByRole('button', { name: '取消置顶：前端工具箱', exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: '编辑网站：前端工具箱', exact: true }).click()
  await page.getByLabel('网站标题', { exact: true }).fill('我的前端工具箱')
  await page.getByLabel('收藏备注', { exact: true }).fill('更新后的参考资料')
  await page.getByRole('button', { name: '保存网站', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByLabel('搜索网站收藏', { exact: true }).fill('参考资料')
  await expect(page.getByRole('link', { name: '我的前端工具箱', exact: true })).toBeVisible()
  await page.getByLabel('搜索网站收藏', { exact: true }).fill('找不到的内容')
  await expect(page.getByText('没有匹配的网站', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '清除筛选', exact: true }).click()
  await page.keyboard.press('Meta+k')
  const palette = page.getByRole('dialog', { name: '终端快速检索' })
  await palette.getByRole('combobox').fill('工具箱')
  await palette.getByRole('option').filter({ hasText: '我的前端工具箱' }).click()
  await expect(page.getByRole('dialog', { name: '编辑网站收藏', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('combobox', { name: '筛选网站分类', exact: true }).click()
  await page.getByRole('option', { name: '未分类', exact: true }).click()
  await expect(page.getByText('没有匹配的网站', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '清除筛选', exact: true }).click()
  await page.goto('/#settings/data')
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出备份', exact: true }).click()
  const exported = await download
  const stream = await exported.createReadStream()
  const chunks: Buffer[] = []
  for await (const chunk of stream!) chunks.push(chunk)
  expect(JSON.parse(Buffer.concat(chunks).toString()).bookmarks[0].note).toBe('更新后的参考资料')
  await page.goto('/#bookmarks')
  await page.getByRole('button', { name: '删除网站：我的前端工具箱', exact: true }).click()
  expect((await state(page)).bookmarks).toHaveLength(1)
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.getByRole('button', { name: '删除网站：我的前端工具箱', exact: true }).click()
  await page.getByRole('button', { name: '确认删除', exact: true }).click()
  await expect(page.getByText('为常用的网站，留一个位置', { exact: true })).toBeVisible()
  expect((await state(page)).bookmarks).toEqual([])
  expect(errors).toEqual([])
})

test('bookmark duplicate warning, draft protection, unsafe URLs and failed saves retain user input', async ({
  page,
}) => {
  await open(page)
  for (let index = 0; index < 2; index++) {
    await page.getByRole('button', { name: '添加网站', exact: true }).click()
    await page.getByLabel('网站网址', { exact: true }).fill('https://example.com')
    await page.getByRole('button', { name: '保存网站', exact: true }).click()
    if (index === 1) {
      await expect(page.getByRole('dialog').getByRole('status')).toContainText('这个网址已收藏')
      expect((await state(page)).bookmarks).toHaveLength(1)
      await page.getByRole('button', { name: '仍然保存', exact: true }).click()
      await page.getByRole('button', { name: '保存网站', exact: true }).click()
    }
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await page.getByRole('button', { name: '添加网站', exact: true }).click()
  await page.getByLabel('网站网址', { exact: true }).fill('javascript:alert(1)')
  await page.getByRole('button', { name: '保存网站', exact: true }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('还有未保存的修改，是否放弃？', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '继续编辑', exact: true }).click()
  await page.getByLabel('网站网址', { exact: true }).fill('https://other.example')
  await page.getByLabel('收藏备注', { exact: true }).fill('保存失败也不能丢的输入')
  await page.route('**/api/state/workspace', (route) =>
    route.fulfill({
      status: 409,
      contentType: 'application/json',
      body: JSON.stringify({ error: '服务器数据已被其他页面修改。' }),
    }),
  )
  await page.getByRole('button', { name: '保存网站', exact: true }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('输入已保留')
  await expect(page.getByLabel('收藏备注', { exact: true })).toHaveValue('保存失败也不能丢的输入')
  expect((await state(page)).bookmarks).toHaveLength(2)
  await page.screenshot({ path: '/tmp/prts-bookmarks-save-conflict.png' })
})

test('switching a bookmark deep link loads the new target in the editor', async ({ page }) => {
  await open(page)
  const current = await (await page.request.get('/api/state')).json()
  await page.request.put('/api/state/workspace', {
    data: {
      value: {
        ...current.documents.workspace.value,
        bookmarks: [
          createBookmark({ id: 'a', title: '网站A', url: 'https://example.com/a', note: '备注A' }),
          createBookmark({ id: 'b', title: '网站B', url: 'https://example.com/b', note: '备注B' }),
        ],
      },
      expectedRevision: current.documents.workspace.revision,
      mutationId: crypto.randomUUID(),
    },
  })
  await page.reload()
  await page.goto('/#bookmarks?bookmark=a')
  await expect(page.getByLabel('收藏备注', { exact: true })).toHaveValue('备注A')
  await page.evaluate(() => {
    location.hash = 'bookmarks?bookmark=b'
  })
  await expect(page.getByLabel('网站标题', { exact: true })).toHaveValue('网站B')
  await expect(page.getByLabel('收藏备注', { exact: true })).toHaveValue('备注B')
})

for (const editing of [false, true]) {
  test(`a failed ${editing ? 'edit' : 'creation'} can accept newer notes and recover them through retry`, async ({
    page,
  }) => {
    await open(page)
    if (editing) {
      const current = await (await page.request.get('/api/state')).json()
      await page.request.put('/api/state/workspace', {
        data: {
          value: {
            ...current.documents.workspace.value,
            bookmarks: [
              createBookmark({ id: 'retry', title: '重试测试', url: 'https://example.com/retry' }),
            ],
          },
          expectedRevision: current.documents.workspace.revision,
          mutationId: crypto.randomUUID(),
        },
      })
      await page.reload()
      await page.getByRole('button', { name: '编辑网站：重试测试', exact: true }).click()
    } else {
      await page.getByRole('button', { name: '添加网站', exact: true }).click()
      await page.getByLabel('网站网址', { exact: true }).fill('https://example.com/retry')
    }
    await page.getByLabel('收藏备注', { exact: true }).fill('首次尝试')
    await page.route('**/api/state/workspace', (route) =>
      route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: '{"error":"临时保存失败"}',
      }),
    )
    await page.getByRole('button', { name: '保存网站', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('保存未完成')
    await page.getByLabel('收藏备注', { exact: true }).fill('失败后继续编辑的最新备注')
    await page.getByRole('button', { name: '保存网站', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('保存未完成')
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await page.getByRole('button', { name: '放弃修改', exact: true }).click()
    await page.unroute('**/api/state/workspace')
    await page.getByRole('button', { name: '重试保存', exact: true }).click()
    await waitSaved(page)
    expect((await state(page)).bookmarks[0].note).toBe('失败后继续编辑的最新备注')
  })
}

test('a failed deletion can be reconfirmed and recovered through the global retry', async ({
  page,
}) => {
  await open(page)
  const current = await (await page.request.get('/api/state')).json()
  await page.request.put('/api/state/workspace', {
    data: {
      value: {
        ...current.documents.workspace.value,
        bookmarks: [createBookmark({ title: '待删除', url: 'https://example.com/delete' })],
      },
      expectedRevision: current.documents.workspace.revision,
      mutationId: crypto.randomUUID(),
    },
  })
  await page.reload()
  await page.getByRole('button', { name: '删除网站：待删除', exact: true }).click()
  await page.route('**/api/state/workspace', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: '{"error":"临时保存失败"}',
    }),
  )
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: '确认删除', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('删除尚未保存')
    expect((await state(page)).bookmarks).toHaveLength(1)
  }
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.unroute('**/api/state/workspace')
  await page.getByRole('button', { name: '重试保存', exact: true }).click()
  await waitSaved(page)
  expect((await state(page)).bookmarks).toEqual([])
  await expect(page.getByText('为常用的网站，留一个位置', { exact: true })).toBeVisible()
})

test('bookmarks render on desktop and mobile across themes without external favicon requests', async ({
  page,
}) => {
  await open(page)
  const initial = await (await page.request.get('/api/state')).json()
  const bookmarks = [
    createBookmark({
      title: 'React · 构建用户界面',
      url: 'https://react.dev/learn',
      category: '开发',
      tags: ['React', '官方文档'],
      note: '从组件到交互，一份常用的开发参考。',
      pinned: true,
    }),
    createBookmark({
      title: '设计灵感与阅读',
      url: 'https://example.com/reading',
      category: '阅读',
      tags: ['设计'],
      note: '给日常留一点新的视角。',
    }),
    createBookmark({
      title: '非常长的网站标题'.repeat(12),
      url: 'https://example.com/' + 'longpath'.repeat(120),
      tags: ['这是一个很长的标签'],
      note: '长备注'.repeat(400),
    }),
  ]
  await page.request.put('/api/state/workspace', {
    data: {
      value: { ...initial.documents.workspace.value, bookmarks },
      expectedRevision: initial.documents.workspace.revision,
      mutationId: crypto.randomUUID(),
    },
  })
  const external: string[] = []
  page.on('request', (request) => {
    if (
      !request.url().startsWith('http://127.0.0.1:8791') &&
      !request.url().startsWith('data:') &&
      !request.url().startsWith('blob:')
    )
      external.push(request.url())
  })
  for (const theme of ['rhodes', 'rhine', 'endfield']) {
    const current = await (await page.request.get('/api/state')).json()
    await page.request.put('/api/state/preferences', {
      data: {
        value: {
          ...current.documents.preferences.value,
          motionEnabled: false,
          appearance: { theme, portrait: 'amiya' },
        },
        expectedRevision: current.documents.preferences.revision,
        mutationId: crypto.randomUUID(),
      },
    })
    await page.reload()
    await expect(
      page.getByRole('link', { name: 'React · 构建用户界面', exact: true }),
    ).toBeVisible()
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 1000 })
      if (width === 320) await expect(page.locator('.sidebar')).toHaveCSS('visibility', 'hidden')
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(
        false,
      )
      await page.screenshot({ path: `/tmp/prts-bookmarks-${theme}-${width}.png`, fullPage: true })
    }
  }
  expect(external).toEqual([])
  await waitSaved(page)
})
