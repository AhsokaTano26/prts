export type WebSource = {
  title: string
  url: string
  fetchedAt: string
  kind: 'search' | 'page'
}
export const MAX_WEB_SOURCES = 40

/** Public web addresses only; shared by tool input, stored citations and UI parsing. */
export function publicWebUrl(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value))
    throw new Error('请提供有效的公开网页 URL。')
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('请提供有效的公开网页 URL。')
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '')
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    /(^|\.)(localhost|local|internal|test|invalid)$/.test(host) ||
    (!host.includes('.') && !host.startsWith('['))
  )
    throw new Error('只允许读取不含账号密码的公开 HTTP(S) 网页。')
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b, c] = host.split('.').map(Number)
    if (
      [0, 10, 127].includes(a) ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && [18, 19].includes(b)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    )
      throw new Error('不能读取本机、内网或保留地址。')
  }
  if (host.startsWith('[') && (!/^\[[23][\da-f]{3}:/.test(host) || host.startsWith('[2001:db8:')))
    throw new Error('不能读取本机、内网或保留地址。')
  url.hash = ''
  return url.href
}

export function parseWebSources(value: unknown): WebSource[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_WEB_SOURCES) throw new Error('联网来源格式无效。')
  return value.map((item) => {
    if (
      !item ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      item.title.length > 300 ||
      !['search', 'page'].includes(item.kind) ||
      typeof item.fetchedAt !== 'string' ||
      item.fetchedAt.length > 40 ||
      !Number.isFinite(Date.parse(item.fetchedAt))
    )
      throw new Error('联网来源格式无效。')
    return {
      title: item.title,
      url: publicWebUrl(item.url),
      fetchedAt: item.fetchedAt,
      kind: item.kind,
    }
  })
}
