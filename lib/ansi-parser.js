const { sanitizeText } = require('./string-utils')

const STD_COLORS = [
  'black',
  'red',
  'green',
  'yellow',
  'blue',
  'magenta',
  'cyan',
  'white',
]

const BRIGHT_COLORS = [
  'brightBlack',
  'brightRed',
  'brightGreen',
  'brightYellow',
  'brightBlue',
  'brightMagenta',
  'brightCyan',
  'brightWhite',
]

const STYLE_KEYS = ['fg', 'bg', 'bold', 'dim', 'italic', 'underline', 'invert']

const toHexByte = (n) => Math.max(0, Math.min(255, Number(n) || 0)).toString(16).padStart(2, '0')

const cleanStyle = (style = {}) => {
  const out = {}
  for (const key of STYLE_KEYS) {
    if (style[key] !== undefined && style[key] !== null) {
      out[key] = style[key]
    }
  }
  return out
}

const sameStyle = (a, b) => STYLE_KEYS.every((k) => a[k] === b[k])

const resetAttr = (state, base, attr) => {
  if (base[attr] !== undefined && base[attr] !== null && base[attr] !== false) {
    state[attr] = attr === 'fg' || attr === 'bg' ? 'default' : false
  } else {
    delete state[attr]
  }
}

const applySgrCodes = (state, base, rawParams) => {
  if (!rawParams || rawParams.trim() === '') {
    return cleanStyle(base)
  }

  const tokens = rawParams.split(';')
  let next = { ...state }

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.includes(':')) {
      const sub = token.split(':').map((n) => parseInt(n || '0', 10))
      const channel = sub[0] === 38 ? 'fg' : sub[0] === 48 ? 'bg' : null
      if (channel && sub[1] === 5 && sub[2] >= 0 && sub[2] <= 255) {
        next[channel] = `color${sub[2]}`
      } else if (channel && sub[1] === 2) {
        const offset = sub.length >= 6 ? 3 : 2
        next[channel] = `#${toHexByte(sub[offset])}${toHexByte(sub[offset + 1])}${toHexByte(sub[offset + 2])}`
      }
      continue
    }

    const code = token === '' ? 0 : parseInt(token, 10)
    if (Number.isNaN(code)) continue

    if (code === 0) {
      next = cleanStyle(base)
    } else if (code === 1) {
      next.bold = true
    } else if (code === 2) {
      next.dim = true
    } else if (code === 3) {
      next.italic = true
    } else if (code === 4) {
      next.underline = true
    } else if (code === 7) {
      next.invert = true
    } else if (code === 22) {
      resetAttr(next, base, 'bold')
      resetAttr(next, base, 'dim')
    } else if (code === 23) {
      resetAttr(next, base, 'italic')
    } else if (code === 24) {
      resetAttr(next, base, 'underline')
    } else if (code === 27) {
      resetAttr(next, base, 'invert')
    } else if (code >= 30 && code <= 37) {
      next.fg = STD_COLORS[code - 30]
    } else if (code === 39) {
      resetAttr(next, base, 'fg')
    } else if (code >= 90 && code <= 97) {
      next.fg = BRIGHT_COLORS[code - 90]
    } else if (code >= 40 && code <= 47) {
      next.bg = STD_COLORS[code - 40]
    } else if (code === 49) {
      resetAttr(next, base, 'bg')
    } else if (code >= 100 && code <= 107) {
      next.bg = BRIGHT_COLORS[code - 100]
    } else if (code === 38 || code === 48) {
      const channel = code === 38 ? 'fg' : 'bg'
      const mode = parseInt(tokens[i + 1], 10)
      if (mode === 5 && tokens[i + 2] !== undefined) {
        const n = parseInt(tokens[i + 2], 10)
        if (!Number.isNaN(n) && n >= 0 && n <= 255) {
          next[channel] = `color${n}`
        }
        i += 2
      } else if (mode === 2 && tokens[i + 4] !== undefined) {
        const r = parseInt(tokens[i + 2], 10)
        const g = parseInt(tokens[i + 3], 10)
        const b = parseInt(tokens[i + 4], 10)
        next[channel] = `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`
        i += 4
      }
    }
  }

  return next
}

const stripNonSgrEscapes = (str) => str
  .replace(/\r\n/g, '\n')
  .replace(/\r/g, '')
  .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?/g, '')
  .replace(/\x1b[P_^X][^\x07\x1b]*(?:\x07|\x1b\\)?/g, '')
  .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, (seq) => (/^\x1b\[[0-9;:]*m$/.test(seq) ? seq : ''))
  .replace(/\x1b[@-Z\\-_]/g, '')

const parseAnsiSpans = (input, baseStyle = {}) => {
  const raw = typeof input === 'string' ? input : String(input || '')
  if (!raw) return []

  const cleaned = stripNonSgrEscapes(raw)
  const base = cleanStyle(baseStyle)
  let state = { ...base }
  const spans = []

  const pushText = (chunk) => {
    const safe = sanitizeText(chunk)
    if (!safe) return
    const prev = spans[spans.length - 1]
    if (prev && sameStyle(prev, state)) {
      prev.text += safe
    } else {
      spans.push({ text: safe, ...state })
    }
  }

  const sgrRe = /\x1b\[([0-9;:]*)m/g
  let lastIdx = 0
  let match = sgrRe.exec(cleaned)

  while (match !== null) {
    if (match.index > lastIdx) {
      pushText(cleaned.slice(lastIdx, match.index))
    }
    state = applySgrCodes(state, base, match[1])
    lastIdx = match.index + match[0].length
    match = sgrRe.exec(cleaned)
  }

  if (lastIdx < cleaned.length) {
    pushText(cleaned.slice(lastIdx))
  }

  return spans
}

module.exports = {
  parseAnsiSpans,
}
