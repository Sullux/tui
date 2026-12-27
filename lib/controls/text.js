// Text Control with ANSI SGR support and renderMap provenance recording
const { compileAnsiStyle, parseAnsiSpans } = require('../ansi-style')
const { visualWidth, isWideChar, sanitizeText } = require('../string-utils')
const { textCacheKey } = require('../measure-cache')
const { recordSegment, wrapTextWithMeta } = require('../render-map')
const Box = require('./box')
const Rich = require('./rich')

const wrapText = (text = '', maxWidth) => wrapTextWithMeta(text, maxWidth).map((l) => l.text)

const splitAnsiLines = (rawText, baseStyle = {}) => {
  const spans = parseAnsiSpans(rawText, baseStyle)
  if (spans.length === 0) return [[]]
  const lines = [[]]
  for (const span of spans) {
    const parts = span.text.split('\n')
    parts.forEach((part, idx) => {
      if (idx > 0) lines.push([])
      if (part.length > 0) {
        lines[lines.length - 1].push({ ...span, text: part })
      }
    })
  }
  return lines
}

const nodeBaseStyle = (node) => ({
  fg: node.fg,
  bg: node.bg,
  bold: node.bold,
  dim: node.dim,
  italic: node.italic,
  underline: node.underline,
  invert: node.invert,
})

const ansiRichProxy = (node) => ({
  ...node,
  type: 'rich',
  ansi: false,
  _ownerNode: node,
  inner: parseAnsiSpans(String(node.text || ''), nodeBaseStyle(node)),
})

const onMeasure = (node, constraints) => {
  const cache = node._measureCache
  const key = cache ? textCacheKey(node, constraints.maxWidth) : null
  const cached = key ? cache.get(key) : undefined
  if (cached) return cached

  let result
  if (node.ansi === true) {
    if (node.wrap) {
      const proxy = ansiRichProxy(node)
      result = Rich.onMeasure(proxy, constraints)
      node._ansiProxy = proxy
      node._flowItems = proxy._flowItems
      node._flowWidth = proxy._flowWidth
    } else {
      const lines = splitAnsiLines(String(node.text || ''))
      const width = lines.reduce(
        (max, lineSpans) => Math.max(max, lineSpans.reduce((w, s) => w + visualWidth(s.text), 0)),
        0,
      )
      result = { width, height: lines.length }
    }
  } else {
    const rawText = sanitizeText(String(node.text || ''))
    const lines = node.wrap ? wrapText(rawText, constraints.maxWidth) : rawText.split('\n')
    const width = lines.reduce((max, line) => Math.max(max, visualWidth(line)), 0)
    result = { width, height: lines.length }
  }

  if (key && cache) cache.set(key, result)
  return result
}

const onLayout = (node, innerBox) => {
  if (node.ansi === true && node.wrap) {
    const proxy = node._ansiProxy && node._ansiProxy._flowWidth === innerBox.width
      ? node._ansiProxy
      : ansiRichProxy(node)
    proxy.clip = node.clip
    proxy.parent = node.parent
    proxy._ownerNode = node
    Rich.onLayout(proxy, innerBox)
    node._ansiProxy = proxy
    node._flowItems = proxy._flowItems
    node._flowWidth = proxy._flowWidth
  }
}

const paintLineChars = (row, targetY, startX, innerWidth, line, style, node) => {
  const chars = Array.from(line)
  let colOffset = 0
  for (let charIdx = 0; charIdx < chars.length; charIdx++) {
    const char = chars[charIdx]
    const charW = isWideChar(char) ? 2 : 1
    if (colOffset + charW > innerWidth) break
    const targetX = startX + colOffset
    if (targetX >= 0 && targetX < row.length && !Box.isClipped(node, targetX, targetY)) {
      row[targetX] = { char, style }
    }
    if (charW === 2) {
      colOffset++
      const nextX = startX + colOffset
      if (nextX >= 0 && nextX < row.length && !Box.isClipped(node, nextX, targetY)) {
        row[nextX] = { char: '', style }
      }
    }
    colOffset++
  }
  return colOffset
}

const computeAlignOffsets = (node, inner, visibleCount, lineWidth) => {
  let yOffset = 0
  const valign = node.valign || 'top'
  if (valign === 'bottom' || valign === 'b') {
    yOffset = Math.max(0, inner.height - visibleCount)
  } else if (valign === 'center' || valign === 'c' || valign === 'middle' || valign === 'm') {
    yOffset = Math.max(0, Math.floor((inner.height - visibleCount) / 2))
  }

  let xOffset = 0
  const halign = node.halign || 'left'
  if (halign === 'right' || halign === 'r') {
    xOffset = Math.max(0, inner.width - lineWidth)
  } else if (halign === 'center' || halign === 'c') {
    xOffset = Math.max(0, Math.floor((inner.width - lineWidth) / 2))
  }

  return { xOffset, yOffset }
}

const onRender = (node, grid) => {
  const box = node.box
  if (!box || box.width <= 0 || box.height <= 0) return

  Box.paintBackground(grid, node)

  const padding = node.padding || { t: 0, b: 0, l: 0, r: 0 }
  const inner = {
    x: box.x + padding.l,
    y: box.y + padding.t,
    width: Math.max(0, box.width - padding.l - padding.r),
    height: Math.max(0, box.height - padding.t - padding.b),
  }

  if (inner.width <= 0 || inner.height <= 0) return

  // Empty line spacer emitted by rich for double newlines
  if (!node.text) {
    if (node.isFlowItem && box.height === 1 && !Box.isClipped(node, inner.x, inner.y)) {
      recordSegment(grid, {
        node,
        ownerNode: node._ownerNode || node,
        y: inner.y,
        xStart: inner.x,
        xEnd: inner.x,
        text: '',
        hardBreak: node.hardBreak !== false,
        wrapSpace: false,
        isFlowItem: true,
      })
    }
    return
  }

  if (node.ansi === true) {
    if (node.wrap) {
      if (!node._flowItems) {
        onLayout(node, inner)
      }
      const children = node._flowItems || []
      children.forEach((child) => {
        if (child.control && typeof child.control.onRender === 'function' && Box.isVisibleInClip(child)) {
          child.control.onRender(child, grid)
        }
      })
      return
    }

    const lines = splitAnsiLines(String(node.text), nodeBaseStyle(node))
    const visibleLines = lines.slice(0, inner.height)
    visibleLines.forEach((lineSpans, i) => {
      const lineWidth = lineSpans.reduce((w, s) => w + visualWidth(s.text), 0)
      const { xOffset, yOffset } = computeAlignOffsets(node, inner, visibleLines.length, lineWidth)
      const targetY = inner.y + yOffset + i
      if (targetY < 0 || targetY >= grid.length) return
      const row = grid[targetY]
      let col = 0
      lineSpans.forEach((span, sIdx) => {
        if (col >= inner.width) return
        const spanStyle = compileAnsiStyle({ ...node, ...span })
        const paintedW = paintLineChars(row, targetY, inner.x + xOffset + col, inner.width - col, span.text, spanStyle, node)
        recordSegment(grid, {
          node,
          ownerNode: node,
          y: targetY,
          xStart: inner.x + xOffset + col,
          xEnd: inner.x + xOffset + col + paintedW,
          text: span.text.slice(0, paintedW),
          hardBreak: sIdx === lineSpans.length - 1,
          wrapSpace: false,
        })
        col += paintedW
      })
      if (lineSpans.length === 0) {
        recordSegment(grid, {
          node,
          ownerNode: node,
          y: targetY,
          xStart: inner.x,
          xEnd: inner.x,
          text: '',
          hardBreak: true,
          wrapSpace: false,
        })
      }
    })
    return
  }

  const style = compileAnsiStyle(node)
  const rawText = sanitizeText(String(node.text))
  const lines = node.wrap
    ? wrapTextWithMeta(rawText, inner.width)
    : rawText.split('\n').map((t) => ({ text: t, hardBreak: true, wrapSpace: false }))
  const visibleLines = lines.slice(0, inner.height)

  visibleLines.forEach((lineObj, i) => {
    const lineWidth = visualWidth(lineObj.text)
    const { xOffset, yOffset } = computeAlignOffsets(node, inner, visibleLines.length, lineWidth)
    const targetY = inner.y + yOffset + i
    if (targetY < 0 || targetY >= grid.length) return
    const paintedW = paintLineChars(grid[targetY], targetY, inner.x + xOffset, inner.width, lineObj.text, style, node)
    const owner = node._ownerNode || node
    recordSegment(grid, {
      node,
      ownerNode: owner,
      y: targetY,
      xStart: inner.x + xOffset,
      xEnd: inner.x + xOffset + paintedW,
      text: paintedW >= lineWidth ? lineObj.text : lineObj.text.slice(0, paintedW),
      hardBreak: node.isFlowItem ? (node.hardBreak !== false) : lineObj.hardBreak,
      wrapSpace: node.isFlowItem ? Boolean(node.wrapSpace) : lineObj.wrapSpace,
      sourceRange: node.sourceRange || null,
      mdWrap: node.mdWrap || null,
      spanIndex: node.spanIndex,
      isFlowItem: Boolean(node.isFlowItem),
    })
  })
}

module.exports = {
  wrapText,
  onMeasure,
  onLayout,
  onRender,
}
