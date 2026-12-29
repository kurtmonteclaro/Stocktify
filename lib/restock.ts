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

export type CredentialParseResult = {
  entries: string[]
  invalid: string[]
  duplicates: number
  qty: number
}

function cleanCredentialLine(rawLine: string): string | null {
  let line = rawLine.trim()
  if (!line || /^[-=_*#|]+$/.test(line)) return null

  // Strip leading bullets or list numbering (e.g. "1. ", "1) ", "#1 ", "- ", "• ")
  line = line.replace(/^(?:#\d+\s*[.)\-:]?\s*|\d+\s*[.)\-:]\s*|[-*•]\s+)/, '').trim()

  // Strip leading parenthesized or bracketed tags like "(CODE)", "[CODE]", "(1)"
  while (/^(?:\([^)]*\)|\[[^\]]*\])\s*/.test(line)) {
    line = line.replace(/^(?:\([^)]*\)|\[[^\]]*\])\s*/, '').trim()
  }

  // Strip optional text labels like "CODE:", "ACC:", "ACCOUNT:", "LOGIN:", "USER/PASS:" if a colon still remains
  const strippedLabel = line.replace(/^(?:code|acc|account|login|cred|credentials?|user\s*\/\s*pass)(?:\s*[:\-]\s*|\s+)/i, '').trim()
  if (strippedLabel.includes(':')) {
    line = strippedLabel
  }

  const colonIndex = line.indexOf(':')
  if (colonIndex <= 0) return null

  const username = line.slice(0, colonIndex).trim()
  const password = line.slice(colonIndex + 1).trim()
  if (!username || !password) return null

  // If username still has whitespace-separated prefix tokens like "CODE user123", keep only the final token as username
  const cleanUser = username.includes(' ') ? username.split(/\s+/).pop()!.trim() : username
  if (!cleanUser) return null

  return `${cleanUser} : ${password}`
}

export function parseCredentialCodes(raw: string): CredentialParseResult {
  const lines = raw.split(/\r?\n/)
  const entries: string[] = []
  const invalid: string[] = []

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed || /^[-=_*#|]+$/.test(trimmed)) continue
    const cleaned = cleanCredentialLine(trimmed)
    if (cleaned) {
      entries.push(cleaned)
    } else {
      invalid.push(trimmed)
    }
  }

  const uniqueCount = new Set(entries).size
  const duplicates = entries.length - uniqueCount

  return {
    entries,
    invalid,
    duplicates,
    qty: Math.min(5000, entries.length),
  }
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
