import {cleanKeyLine,parseSupplierAccount} from './restock'

// Display only: the saved stock text is never changed. Anything that cannot be split with
// confidence is shown exactly as saved, so a password is never cut short.
export type Account = { username: string; password: string }

const EMOJI = /[\p{Extended_Pictographic}\u2713\u2714\uFE0F\u200D]/gu
const LEAD_JUNK = /^(?:[\p{Extended_Pictographic}\u2713\u2714\uFE0F\u200D•*>:|;\-–—\s]+|\(?#?\d{1,3}[.)]\s+|#\d+\s+|\([^)]*\)\s*|\[[^\]]*\]\s*)/u
// Words that describe the item rather than being someone's username.
const TAG = /^(?:twitch|drops?|poe\s?2?|aion\s?2?|full|pack|items?|codes?|keys?|accounts?|acc|logins?|credentials?|creds?|details?|info|notes?|link|discord|status|game|verified|linked|user\/pass|\d{1,2})$/i
const USER_LABELS = ['user\\s?name', 'user', 'login', 'id', 'e-?mail', 'account', 'acc']
const PASS_LABEL = '(?<![\\p{L}\\p{N}_])(?:password|pass|pwd|pw)(?:\\s*[:=]\\s*|\\s+-\\s+)'
const EXTRA = /^(?:[|,;/•(\[–—-]|[\p{Extended_Pictographic}\u2713\u2714]|(?:\d+\s+)?(?:items?|twitch|drops?|poe\s?2?|full pack|linked|verified)\b)/iu

const validUser = (u: string) => u.length > 1 && (/\p{L}/u.test(u) || u.length >= 5)

function labelled(text: string): Account | null {
  const passwords = [...text.matchAll(new RegExp(PASS_LABEL + '(\\S+)', 'giu'))]
  // Two passwords (for example a separate email password) are both needed, so leave the text alone.
  if (passwords.length !== 1) return null
  const pass = passwords[0]
  const rest = text.slice(pass.index + pass[0].length).split(/\r?\n/)[0].trim()
  if (rest && !EXTRA.test(rest) && !/^[\p{L} ]{2,20}[:=]/u.test(rest)) return null
  for (const label of USER_LABELS) {
    const user = text.match(new RegExp(`(?<![\\p{L}\\p{N}_])${label}(?:\\s*[:=]\\s*|\\s+-\\s+)([^\\s|,;]+)`, 'iu'))
    if (user && user.index! !== pass.index && validUser(user[1])) return { username: user[1], password: pass[1].replace(EMOJI, '') }
  }
  return null
}

function unlabelled(raw: string): Account | null {
  let text = raw.replace(/(?:^|\s)https?:\/\/\S+/gi, ' ').replace(/user(?:name)?\s*[:/]\s*pass(?:word)?\b\s*[:\-]?\s+/i, '').trim()
  for (let i = 0; i < 12; i++) {
    const before = text
    text = text.replace(LEAD_JUNK, '').trim()
    const first = text.match(/^([^\s:|;\t]+)\s*[:|;]?\s*/)
    if (first && TAG.test(first[1].replace(EMOJI, ''))) text = text.slice(first[0].length).trim()
    if (text === before) break
  }
  const pair = text.match(/^([^:|;\t]*?)([^\s:|;\t]+)\s*[:|;\t]\s*(\S+)([\s\S]*)$/)
  if (pair) {
    const username = pair[2].replace(EMOJI, '')
    const rest = pair[4].trim()
    if (!validUser(username) || TAG.test(username)) return null
    const password = !rest || EXTRA.test(rest) ? pair[3] : `${pair[3]}${pair[4]}`.trim()
    const clean = password.replace(EMOJI, '').trim()
    return clean ? { username, password: clean } : null
  }
  const tokens = text.replace(EMOJI, ' ').split(/\s+/).filter(Boolean)
  if (tokens.length === 2 && tokens[0].length > 2 && /\p{L}/u.test(tokens[0]) && tokens[1].length > 5) {
    return { username: tokens[0], password: tokens[1] }
  }
  return null
}

// "✅Twitch : account✅name✅Password✅secret": the check marks are the separators.
const MARK = '[\\s\\u2705\\u2611\\u2713\\u2714\\uFE0F]'
const MARKED = new RegExp(`^${MARK}*(?:twitch\\s*:\\s*)?account${MARK}+([^\\s\\u2705\\u2611\\u2713\\u2714\\uFE0F]+)${MARK}+password${MARK}+([^\\s\\u2705\\u2611\\u2713\\u2714\\uFE0F]+)${MARK}*$`, 'iu')

export function parseAccount(secret: unknown): Account | null {
  const text = String(secret || '').trim()
  const marked = text.match(MARKED)
  if (marked && /[\u2705\u2611\u2713\u2714]/.test(text)) return { username: marked[1], password: marked[2] }
  const supplier = parseSupplierAccount(text)
  if (supplier) return supplier
  if (/логин|пароль/iu.test(text)) return null
  if (!text || /^TEST-/i.test(text) || cleanKeyLine(text)) return null
  if (new RegExp(PASS_LABEL, 'iu').test(text) && !/^\S+\s*:\s*\S+$/.test(text)) return labelled(text)
  return text.includes('\n') ? null : unlabelled(text)
}

/** One code, or several joined by new lines, ready to show or copy. COTA boxes are numbered: Account #1, #2… */
export function formatCodes(value: unknown, productName = ''): string {
  const items = Array.isArray(value) ? value.map(String) : splitCodes(String(value || ''))
  const accounts = items.map(parseAccount)
  if (/\bcota\b/i.test(productName)) {
    return items.map((item, i) => `Account #${i + 1}\n${accounts[i] ? `username: ${accounts[i]!.username}\npassword: ${accounts[i]!.password}` : item}`).join('\n\n')
  }
  return items
    .map((item, i) => (accounts[i] ? `Username: ${accounts[i]!.username}\nPassword: ${accounts[i]!.password}` : item))
    .join(accounts.some(Boolean) ? '\n\n' : '\n')
}

function splitCodes(text: string): string[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim())
  if (lines.length > 1 && !lines.some(parseAccount) && parseAccount(text)) return [text]
  return lines
}
