const HOST = /(^|\.)(facebook\.com|fb\.com|fb\.me|m\.me|messenger\.com)$/i

/** Turns a pasted Facebook or Messenger link into a safe https address. Returns null when it is not one. */
export function facebookLink(text: string): string | null {
  const value = text.trim()
  if (!value || /\s/.test(value)) return null
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : 'https://' + value)
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port || !HOST.test(url.hostname)) return null
    if (url.pathname === '/' && !url.search) return null
    url.protocol = 'https:'
    url.hash = ''
    return url.href.length <= 500 ? url.href : null
  } catch {
    return null
  }
}
