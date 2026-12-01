// Pure String, Cursor, and Keyboard Manipulation Utilities for Text Input
const { visualWidth, sanitizeText, breakAfterChar } = require('./string-utils')

const isWhitespace = (ch) => /\s/.test(ch)
const isPunctuation = (ch) => /[^\w\s]/.test(ch)

const getLineSpans = (text = '', maxWidth = Infinity, wrap = false) => {
  const str = String(text || '')
  if (str.length === 0) {
    return [{ start: 0, end: 0, text: '' }]
  }

  const spans = []
  let lineStart = 0
  const rawLines = str.split('\n')

  for (let r = 0; r < rawLines.length; r++) {
    const rawLine = rawLines[r]
    const rawLineEnd = lineStart + rawLine.length

    if (!wrap || maxWidth <= 0 || visualWidth(rawLine) <= maxWidth) {
      spans.push({ start: lineStart, end: rawLineEnd, text: rawLine })
    } else {
      let currentOffset = lineStart
      let remaining = rawLine

      while (remaining.length > 0) {
        if (visualWidth(remaining) <= maxWidth) {
          spans.push({
            start: currentOffset,
            end: currentOffset + remaining.length,
            text: remaining,
          })
          break
        }

        const res = breakAfterChar(remaining, maxWidth)
        if (res.text.length > 0) {
          const consumedLength = remaining.length - res.extra.length
          spans.push({
            start: currentOffset,
            end: currentOffset + res.text.length,
            text: res.text,
          })
          currentOffset += consumedLength
          remaining = res.extra
        } else if (res.extra === remaining) {
          spans.push({
            start: currentOffset,
            end: currentOffset + 1,
            text: remaining.slice(0, 1),
          })
          currentOffset += 1
          remaining = remaining.slice(1)
        } else {
          const consumedLength = remaining.length - res.extra.length
          currentOffset += consumedLength
          remaining = res.extra
        }
      }
    }

    lineStart = rawLineEnd + 1
  }

  return spans.length > 0 ? spans : [{ start: 0, end: 0, text: '' }]
}

const wordBoundaryLeft = (text = '', index = 0) => {
  if (index <= 0) return 0
  let i = Math.min(index, text.length)

  while (i > 0 && isWhitespace(text[i - 1])) i--
  if (i === 0) return 0

  const isPunct = isPunctuation(text[i - 1])
  while (i > 0 && !isWhitespace(text[i - 1]) && (isPunctuation(text[i - 1]) === isPunct)) {
    i--
  }
  return i
}

const wordBoundaryRight = (text = '', index = 0) => {
  const len = text.length
  if (index >= len) return len
  let i = Math.max(0, index)

  const isPunct = isPunctuation(text[i])
  if (isWhitespace(text[i])) {
    while (i < len && isWhitespace(text[i])) i++
  } else {
    while (i < len && !isWhitespace(text[i]) && (isPunctuation(text[i]) === isPunct)) i++
    while (i < len && isWhitespace(text[i])) i++
  }
  return Math.min(len, i)
}

const findLineCol = (linesOrSpans = [], cursorIndex = 0) => {
  if (Array.isArray(linesOrSpans) && linesOrSpans.length > 0 && typeof linesOrSpans[0] === 'object' && 'start' in linesOrSpans[0]) {
    const spans = linesOrSpans
    for (let r = 0; r < spans.length; r++) {
      const span = spans[r]
      if (cursorIndex <= span.end || r === spans.length - 1) {
        const textBeforeCursor = span.text.slice(0, Math.max(0, cursorIndex - span.start))
        return { row: r, col: visualWidth(textBeforeCursor) }
      }
    }
    const lastSpan = spans[spans.length - 1]
    return { row: spans.length - 1, col: visualWidth(lastSpan.text) }
  }

  const lines = linesOrSpans
  let count = 0
  for (let r = 0; r < lines.length; r++) {
    const lineLen = lines[r].length
    if (cursorIndex <= count + lineLen) {
      const colChars = lines[r].slice(0, cursorIndex - count)
      return { row: r, col: visualWidth(colChars) }
    }
    count += lineLen + 1
  }
  const lastRow = Math.max(0, lines.length - 1)
  const lastCol = lines[lastRow] ? visualWidth(lines[lastRow]) : 0
  return { row: lastRow, col: lastCol }
}

const cursorFromLineCol = (linesOrSpans = [], targetRow = 0, targetCol = 0) => {
  if (Array.isArray(linesOrSpans) && linesOrSpans.length > 0 && typeof linesOrSpans[0] === 'object' && 'start' in linesOrSpans[0]) {
    const spans = linesOrSpans
    const r = Math.max(0, Math.min(spans.length - 1, targetRow))
    const span = spans[r]
    let curCol = 0
    let charIdx = 0
    while (charIdx < span.text.length && curCol < targetCol) {
      const charWidth = visualWidth(span.text[charIdx])
      if (curCol + charWidth > targetCol) break
      curCol += charWidth
      charIdx++
    }
    return span.start + charIdx
  }

  const lines = linesOrSpans
  const r = Math.max(0, Math.min(lines.length - 1, targetRow))
  let offset = 0
  for (let i = 0; i < r; i++) {
    offset += lines[i].length + 1
  }
  const line = lines[r] || ''
  let curCol = 0
  let charIdx = 0
  while (charIdx < line.length && curCol < targetCol) {
    curCol += visualWidth(line[charIdx])
    if (curCol <= targetCol) {
      charIdx++
    }
  }
  return offset + charIdx
}

const handleInputKey = (node, event, ctx) => {
  if (node.readOnly || node.disabled || node.enabled === false) return

  let val = node.value !== undefined ? String(node.value) : (node.text !== undefined ? String(node.text) : '')
  const prevVal = val
  let cur = typeof node.cursor === 'number' ? node.cursor : val.length
  cur = Math.max(0, Math.min(val.length, cur))

  const key = event.key
  let handled = true

  const innerWidth = node.box
    ? Math.max(1, node.box.width - (node.padding?.l || 0) - (node.padding?.r || 0))
    : 80
  const isMult = node.multiline || node.wrap || val.includes('\n')
  const spans = getLineSpans(val, innerWidth, !!node.wrap)

  if (event.ctrl && key === 'c') {
    val = ''
    cur = 0
    if (typeof event.stopPropagation === 'function') event.stopPropagation()
  } else if (event.key === 'paste' || event.paste) {
    let pastedText = event.text || event.char || ''
    if (!node.multiline && !node.wrap && node.sanitizePaste !== false) {
      pastedText = pastedText.replace(/[\r\n]+/g, ' ')
    }
    val = val.slice(0, cur) + pastedText + val.slice(cur)
    cur += pastedText.length
  } else if (key === 'up' || key === 'down') {
    if (spans.length > 1) {
      const loc = findLineCol(spans, cur)
      if (key === 'up') {
        if (loc.row > 0) {
          cur = cursorFromLineCol(spans, loc.row - 1, loc.col)
        } else {
          cur = spans[0].start
        }
      } else {
        if (loc.row < spans.length - 1) {
          cur = cursorFromLineCol(spans, loc.row + 1, loc.col)
        } else {
          cur = spans[spans.length - 1].end
        }
      }
    } else {
      handled = false
    }
  } else if (key === 'left') {
    cur = (event.ctrl || event.alt) ? wordBoundaryLeft(val, cur) : Math.max(0, cur - 1)
  } else if (key === 'right') {
    cur = (event.ctrl || event.alt) ? wordBoundaryRight(val, cur) : Math.min(val.length, cur + 1)
  } else if (key === 'home' || (event.ctrl && key === 'a')) {
    if (isMult && spans.length > 0) {
      const loc = findLineCol(spans, cur)
      cur = spans[loc.row]?.start ?? 0
    } else {
      cur = 0
    }
  } else if (key === 'end' || (event.ctrl && key === 'e')) {
    if (isMult && spans.length > 0) {
      const loc = findLineCol(spans, cur)
      cur = spans[loc.row]?.end ?? val.length
    } else {
      cur = val.length
    }
  } else if (key === 'backspace' || (event.ctrl && key === 'w')) {
    if (event.ctrl || event.alt || (event.ctrl && key === 'w')) {
      const prev = wordBoundaryLeft(val, cur)
      val = val.slice(0, prev) + val.slice(cur)
      cur = prev
    } else if (cur > 0) {
      val = val.slice(0, cur - 1) + val.slice(cur)
      cur -= 1
    }
  } else if (key === 'delete' || (event.alt && key === 'd')) {
    if (event.ctrl || event.alt) {
      const next = wordBoundaryRight(val, cur)
      val = val.slice(0, cur) + val.slice(next)
    } else if (cur < val.length) {
      val = val.slice(0, cur) + val.slice(cur + 1)
    }
  } else if (event.ctrl && key === 'u') {
    val = val.slice(cur)
    cur = 0
  } else if (event.ctrl && key === 'k') {
    val = val.slice(0, cur)
  } else if (key === 'enter') {
    const isExplicitNewline = event.shift || event.alt || (event.ctrl && node.submitMode !== 'ctrl+enter')
    if (isExplicitNewline || (node.submitMode === 'ctrl+enter' && !event.ctrl) || (node.multiline && !node.onSubmit && !event.ctrl)) {
      val = val.slice(0, cur) + '\n' + val.slice(cur)
      cur += 1
    } else if (node.onSubmit) {
      const submittedVal = val
      if (node.clearOnSubmit !== false) {
        val = ''
        cur = 0
      }
      node.onSubmit(ctx, { value: submittedVal, node })
    }
  } else if (!event.ctrl && !event.alt && (event.char || (key && key.length === 1 && key !== 'tab' && key !== 'escape'))) {
    const ch = event.char || key
    if (!node.maxLength || val.length < node.maxLength) {
      val = val.slice(0, cur) + ch + val.slice(cur)
      cur += ch.length
    }
  } else {
    handled = false
  }

  if (handled) {
    node.value = val
    node.text = val
    node.cursor = cur
    if (val !== prevVal && node.onChange) {
      node.onChange(ctx, { value: val, cursor: cur, prevValue: prevVal })
    }
    if (ctx && typeof ctx.triggerRedraw === 'function') {
      ctx.triggerRedraw()
    }
  }
}

module.exports = {
  isWhitespace,
  isPunctuation,
  wordBoundaryLeft,
  wordBoundaryRight,
  getLineSpans,
  findLineCol,
  cursorFromLineCol,
  handleInputKey,
}
