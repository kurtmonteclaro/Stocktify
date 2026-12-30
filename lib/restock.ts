export type RestockParseResult = {
  qty: number
  mode: 'none' | 'codes' | 'quantity'
  codes: string[]
  duplicates: number
  summary: string
}

const QTY_PATTERNS = [
  /(?:^|\s)(?:qty|quantity)\s*[:=\-]?\s*(\d{1,4})(?:\s|$)/i,
  /(?:^|\s)[x×]\s*(\d{1,4})(?:\s|$)/i,
  /^(\d{1,4})\s*[x×](?:\s+|$)/i,
  /(?:^|\s)(\d{1,4})\s*(?:pcs?|pieces?|units?|stocks?|items?)(?:\s|$)/i,
]

function extractLineQty(line: string): number | null {
  for (const pattern of QTY_PATTERNS) {
    const match = line.match(pattern)
    if (match) {
      const value = Number(match[1])
      if (Number.isInteger(value) && value >= 1 && value <= 5000) return value
    }
  }
  return null
}

export type StockCodeMode = 'key' | 'credential' | 'auto'

export type CredentialParseResult = {
  entries: string[]
  invalid: string[]
  duplicates: number
  qty: number
  detectedMode?: 'key' | 'credential' | 'mixed'
}

export function detectStockCodeMode(category = '', subtype = ''): StockCodeMode {
  const hay = `${category} ${subtype}`.toLowerCase()
  if (/\b(twitch|drop|drops|account|accounts|acc|login)\b/.test(hay)) return 'credential'
  if (/\b(key|keys|voucher|vouchers|redeem|cdkey|serial)\b/.test(hay)) return 'key'
  return 'auto'
}

function stripPrefixes(rawLine: string): string {
  let line = rawLine.trim()
  // Strip leading bullets or list numbering (e.g. "1. ", "1) ", "#1 ", "- ", "• ")
  line = line.replace(/^(?:#\d+\s*[.)\-:]?\s*|\d+\s*[.)\-:]\s*|[-*•]\s+)/, '').trim()
  // Strip leading parenthesized or bracketed tags like "(CODE)", "[CODE]", "(1)"
  while (/^(?:\([^)]*\)|\[[^\]]*\])\s*/.test(line)) {
    line = line.replace(/^(?:\([^)]*\)|\[[^\]]*\])\s*/, '').trim()
  }
  return line
}

export function cleanKeyLine(rawLine: string): string | null {
  if (!rawLine.trim() || /^[-=_*#|]+$/.test(rawLine.trim())) return null
  let line = stripPrefixes(rawLine)
  line = line.replace(/^(?:key|code|serial|voucher|redeem)(?:\s*[:\-]\s*|\s+)/i, '').trim()

  // Match hyphenated alphanumeric keys like XXXX-XXXX-XXXX-XXXX (16 chars) or XXXX-XXXX-XXXX-XXXX-XXXX (20 chars)
  const hyphenated = line.match(/\b([A-Z0-9]{4,5}(?:-[A-Z0-9]{4,5}){3,5})\b/i)
  if (hyphenated) {
    const candidate = hyphenated[1].toUpperCase()
    const alnumLen = candidate.replaceAll('-', '').length
    if (alnumLen >= 16 && alnumLen <= 25) return candidate
  }

  // Match contiguous 16/20/24-char alphanumeric keys and auto-format into 4-char hyphenated blocks
  const compact = line.replace(/[\s\-]+/g, '')
  if (/^[A-Z0-9]{16,24}$/i.test(compact) && compact.length % 4 === 0) {
    return compact
      .toUpperCase()
      .match(/.{1,4}/g)!
      .join('-')
  }

  return null
}

const INLINE_CRED_RE =
  /(?:user(?:name)?|login|id|email|acc(?:ount)?)\s*[:=\-]\s*([^\s|,;/]+)\s*(?:[|,;/]\s*|\s+)(?:pass(?:word)?|pw|pwd)\s*[:=\-]\s*(\S+)/i
const USER_ONLY_RE = /^(?:user(?:name)?|login|id|email|acc(?:ount)?)\s*[:=\-]\s*([^\s|,;/]+)$/i
const PASS_ONLY_RE = /^(?:pass(?:word)?|pw|pwd)\s*[:=\-]\s*(\S+(?:\s+\S+)*)$/i

const LOGIN_LABEL = /логин\s*(?:\(\s*login\s*\))?|login\s*\(\s*логин\s*\)/giu
const PASSWORD_LABEL = /пароль\s*(?:\(\s*password\s*\))?|password\s*\(\s*пароль\s*\)/giu

/** Reads supplier text such as "Twitch☑️Логин(login): user☑️ Пароль(password): pass☑️". */
export function parseSupplierAccount(raw: string): { username: string; password: string } | null {
  // More than one login or password (for example a separate email password): leave it alone.
  if (raw.match(LOGIN_LABEL)?.length !== 1 || raw.match(PASSWORD_LABEL)?.length !== 1) return null
  const text = raw
    .replace(LOGIN_LABEL, ' <login> ')
    .replace(PASSWORD_LABEL, ' <password> ')
    .replace(/[\p{Extended_Pictographic}\u2713\u2714\uFE0F\u200D]/gu, ' ')
  const match = text.match(/<login>\s*[:=\-]\s*(\S+)[\s|,;/]+<password>\s*[:=\-]\s*(\S+)/)
  return match ? { username: match[1], password: match[2] } : null
}

function cleanCredentialLine(rawLine: string): string | null {
  if (!rawLine.trim() || /^[-=_*#|]+$/.test(rawLine.trim())) return null
  const supplier = parseSupplierAccount(rawLine)
  if (supplier) return `${supplier.username} : ${supplier.password}`
  let line = stripPrefixes(rawLine)

  // Match inline labeled credentials like "Username: foo Password: bar" or "User: foo | Pass: bar"
  const inlineMatch = line.match(INLINE_CRED_RE)
  if (inlineMatch) {
    return `${inlineMatch[1].trim()} : ${inlineMatch[2].trim()}`
  }

  // Strip optional text labels like "CODE:", "ACC:", "ACCOUNT:", "LOGIN:", "USER/PASS:" if a delimiter still remains
  const strippedLabel = line
    .replace(/^(?:code|acc|account|login|cred|credentials?|user\s*\/\s*pass)(?:\s*[:\-]\s*|\s+)/i, '')
    .trim()
  if (strippedLabel.includes(':') || strippedLabel.includes('|') || strippedLabel.includes(';') || strippedLabel.includes('\t')) {
    line = strippedLabel
  }

  // 1. Colon-separated: user:pass or user : pass (preserves colons in password)
  const colonIndex = line.indexOf(':')
  if (colonIndex > 0) {
    const username = line.slice(0, colonIndex).trim()
    const password = line.slice(colonIndex + 1).trim()
    if (username && password) {
      const cleanUser = username.includes(' ') ? username.split(/\s+/).pop()!.trim() : username
      if (cleanUser) return `${cleanUser} : ${password}`
    }
  }

  // 2. Tab, pipe, or semicolon separated (common from spreadsheets / raw dumps)
  const delimMatch = line.match(/^([^\t|;]+?)\s*[\t|;]\s*([^\t|;]+)$/)
  if (delimMatch) {
    const u = delimMatch[1].trim()
    const p = delimMatch[2].trim()
    if (u && p && !u.includes(' ')) return `${u} : ${p}`
  }

  // 3. Two whitespace-separated tokens (e.g. "player01 SecretPass123")
  const tokens = line.split(/\s+/).filter(Boolean)
  if (tokens.length === 2 && !/^[-=_*#|]+$/.test(tokens[0]) && !/^[-=_*#|]+$/.test(tokens[1])) {
    return `${tokens[0]} : ${tokens[1]}`
  }

  return null
}

export function parseStockCodes(raw: string, mode: StockCodeMode = 'auto'): CredentialParseResult {
  const lines = raw.split(/\r?\n/)
  const entries: string[] = []
  const invalid: string[] = []
  let keyCount = 0
  let credCount = 0

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (!trimmed || /^[-=_*#|]+$/.test(trimmed)) continue

    // Support supplier text whose login and password are on separate lines
    if (mode !== 'key' && !parseSupplierAccount(trimmed) && /логин/iu.test(trimmed)) {
      let nextIdx = i + 1
      while (nextIdx < lines.length && !lines[nextIdx].trim()) nextIdx++
      const supplier = nextIdx < lines.length ? parseSupplierAccount(`${trimmed}\n${lines[nextIdx]}`) : null
      if (supplier) {
        entries.push(`${supplier.username} : ${supplier.password}`)
        credCount++
        i = nextIdx
        continue
      }
    }

    // Support two-line "Username: foo" + "Password: bar" pairs in credential or auto mode
    if (mode !== 'key') {
      const userOnly = stripPrefixes(trimmed).match(USER_ONLY_RE)
      if (userOnly) {
        let nextIdx = i + 1
        while (nextIdx < lines.length && (!lines[nextIdx].trim() || /^[-=_*#|]+$/.test(lines[nextIdx].trim()))) {
          nextIdx++
        }
        if (nextIdx < lines.length) {
          const passOnly = stripPrefixes(lines[nextIdx].trim()).match(PASS_ONLY_RE)
          if (passOnly) {
            entries.push(`${userOnly[1].trim()} : ${passOnly[1].trim()}`)
            credCount++
            i = nextIdx
            continue
          }
        }
      }
    }

    if (mode === 'key') {
      const key = cleanKeyLine(trimmed)
      if (key) {
        entries.push(key)
        keyCount++
      } else {
        invalid.push(trimmed)
      }
    } else if (mode === 'credential') {
      const cred = cleanCredentialLine(trimmed)
      if (cred) {
        entries.push(cred)
        credCount++
      } else {
        invalid.push(trimmed)
      }
    } else {
      // Auto mode: prefer key if line is a valid 16-25 char alphanumeric key, else try credential
      const key = cleanKeyLine(trimmed)
      if (key) {
        entries.push(key)
        keyCount++
      } else {
        const cred = cleanCredentialLine(trimmed)
        if (cred) {
          entries.push(cred)
          credCount++
        } else {
          invalid.push(trimmed)
        }
      }
    }
  }

  const uniqueCount = new Set(entries).size
  const duplicates = entries.length - uniqueCount
  const detectedMode: 'key' | 'credential' | 'mixed' | undefined =
    keyCount > 0 && credCount > 0 ? 'mixed' : keyCount > 0 ? 'key' : credCount > 0 ? 'credential' : undefined

  return {
    entries,
    invalid,
    duplicates,
    qty: Math.min(5000, entries.length),
    detectedMode,
  }
}

export function parseCredentialCodes(raw: string): CredentialParseResult {
  return parseStockCodes(raw, 'credential')
}

export function parseRestockInput(raw: string): RestockParseResult {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  if (!lines.length) {
    return { qty: 0, mode: 'none', codes: [], duplicates: 0, summary: '' }
  }

  const extracted = lines.map(extractLineQty)
  if (extracted.every((value) => value !== null)) {
    const total = Math.min(
      5000,
      extracted.reduce((sum, value) => sum + (value || 0), 0),
    )
    return {
      qty: total,
      mode: 'quantity',
      codes: [],
      duplicates: 0,
      summary: `Auto-detected ${total} ${total === 1 ? 'unit' : 'units'} from pasted quantity text (quantity-based stock).`,
    }
  }

  let codes = lines
  if (lines.length === 1 && lines[0].includes(',')) {
    const parts = lines[0]
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    if (parts.length >= 2) {
      codes = parts
    }
  }

  const uniqueCount = new Set(codes).size
  const duplicates = codes.length - uniqueCount
  const qty = Math.min(5000, codes.length)
  const summary =
    duplicates > 0
      ? `Detected ${qty} pasted ${qty === 1 ? 'item' : 'items'} (${duplicates} duplicate ${duplicates === 1 ? 'code' : 'codes'} found).`
      : `Auto-detected ${qty} stock ${qty === 1 ? 'code' : 'codes'} from pasted input.`

  return {
    qty,
    mode: 'codes',
    codes,
    duplicates,
    summary,
  }
}
