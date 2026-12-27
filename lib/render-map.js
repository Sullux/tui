// Per-frame visual segment map for source-range provenance, unwrapped copy, and off-screen scroll extraction
const { breakAfterChar, visualWidth, sanitizeText } = require('./string-utils')
const { parseAnsiSpans } = require('./ansi-style')
const { Orientation } = require('./types')

const recordSegment = (grid, seg) => {
  if (!grid || !Array.isArray(grid.renderMap)) return
  if (seg.y < 0 || seg.y >= grid.length) return
  if (!grid.renderMap[seg.y]) grid.renderMap[seg.y] = []
  grid.renderMap[seg.y].push(seg)
}

const wrapTextWithMeta = (text = '', maxWidth) => {
  if (maxWidth <= 0) return []
  const rawLines = text.split('\n')
  const wrapped = []

  for (const rawLine of rawLines) {
    if (rawLine === '') {
      wrapped.push({ text: '', hardBreak: true, wrapSpace: false })
      continue
    }
    let current = rawLine
    while (current.length > 0) {
      if (visualWidth(current) <= maxWidth) {
        wrapped.push({ text: current, hardBreak: true, wrapSpace: false })
        break
      }
      const res = breakAfterChar(current, maxWidth)
      if (res.text.length > 0) {
        const hasMore = res.extra.length > 0
        wrapped.push({
          text: res.text,
          hardBreak: !hasMore,
          wrapSpace: !res.isHardBreak && hasMore,
        })
      } else if (res.extra === current) {
        wrapped.push({
          text: current.slice(0, 1),
          hardBreak: current.length === 1,
          wrapSpace: false,
        })
        current = current.slice(1)
        continue
      }
      current = res.extra
    }
  }

  return wrapped
}

const alignOffsets = (node, inner, visibleCount, lineWidth) => {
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

const innerBoxOf = (node) => {
  const box = node.box
  const pad = node.padding || { t: 0, b: 0, l: 0, r: 0 }
  return {
    x: box.x + pad.l,
    y: box.y + pad.t,
    width: Math.max(0, box.width - paddingNum(pad.l) - paddingNum(pad.r)),
    height: Math.max(0, box.height - paddingNum(pad.t) - paddingNum(pad.b)),
  }
}

const paddingNum = (v) => (typeof v === 'number' ? v : 0)

// Builds content-coordinate segment rows for an entire laid-out scroll subtree on demand
const buildScrollContentSegments = (scrollNode) => {
  const map = new Map()
  if (!scrollNode || !scrollNode.box) return map

  const isHorizontal = Orientation(scrollNode.direction || 'vertical') === 'horizontal'
  const effectiveScroll = scrollNode._appliedScroll ?? scrollNode.effectiveScroll ?? 0
  const vpY = scrollNode.box.y
  const vpX = scrollNode.box.x

  const pushSeg = (seg) => {
    const contentY = isHorizontal ? seg.y : (seg.y - vpY + effectiveScroll)
    const contentXStart = isHorizontal ? (seg.xStart - vpX + effectiveScroll) : seg.xStart
    const contentXEnd = isHorizontal ? (seg.xEnd - vpX + effectiveScroll) : seg.xEnd
    const entry = { ...seg, y: contentY, xStart: contentXStart, xEnd: contentXEnd }
    if (!map.has(contentY)) map.set(contentY, [])
    map.get(contentY).push(entry)
  }

  const visit = (node) => {
    if (!node || node.isVisible === false || !node.box) return
    if (node.type === 'rich' && Array.isArray(node._flowItems)) {
      node._flowItems.forEach((item) => {
        if (!item.box || item.box.height <= 0) return
        const text = sanitizeText(String(item.text || ''))
        pushSeg({
          node: item,
          ownerNode: item._ownerNode || node,
          y: item.box.y,
          xStart: item.box.x,
          xEnd: item.box.x + visualWidth(text),
          text,
          hardBreak: item.hardBreak !== false,
          wrapSpace: Boolean(item.wrapSpace),
          sourceRange: item.sourceRange || null,
          mdWrap: item.mdWrap || null,
          spanIndex: item.spanIndex,
          isFlowItem: true,
        })
      })
      return
    }

    if (node.type === 'text' && node.box.width > 0 && node.box.height > 0) {
      if (node.ansi === true && node.wrap && Array.isArray(node._flowItems)) {
        node._flowItems.forEach((item) => {
          if (!item.box || item.box.height <= 0) return
          const text = sanitizeText(String(item.text || ''))
          pushSeg({
            node: item,
            ownerNode: node,
            y: item.box.y,
            xStart: item.box.x,
            xEnd: item.box.x + visualWidth(text),
            text,
            hardBreak: item.hardBreak !== false,
            wrapSpace: Boolean(item.wrapSpace),
            isFlowItem: true,
          })
        })
        return
      }

      const inner = innerBoxOf(node)
      if (node.ansi === true) {
        const spans = parseAnsiSpans(String(node.text || ''))
        const lines = [[]]
        spans.forEach((sp) => {
          sp.text.split('\n').forEach((part, idx) => {
            if (idx > 0) lines.push([])
            if (part.length > 0) lines[lines.length - 1].push({ ...sp, text: part })
          })
        })
        const visible = lines.slice(0, inner.height)
        visible.forEach((lineSpans, i) => {
          const lineW = lineSpans.reduce((w, s) => w + visualWidth(s.text), 0)
          const { xOffset, yOffset } = alignOffsets(node, inner, visible.length, lineW)
          const y = inner.y + yOffset + i
          let col = 0
          lineSpans.forEach((sp, sIdx) => {
            const w = visualWidth(sp.text)
            pushSeg({
              node,
              ownerNode: node,
              y,
              xStart: inner.x + xOffset + col,
              xEnd: inner.x + xOffset + col + w,
              text: sp.text,
              hardBreak: sIdx === lineSpans.length - 1,
              wrapSpace: false,
            })
            col += w
          })
          if (lineSpans.length === 0) {
            pushSeg({ node, ownerNode: node, y, xStart: inner.x, xEnd: inner.x, text: '', hardBreak: true, wrapSpace: false })
          }
        })
        return
      }

      const rawText = sanitizeText(String(node.text || ''))
      const lines = node.wrap
        ? wrapTextWithMeta(rawText, inner.width)
        : rawText.split('\n').map((t) => ({ text: t, hardBreak: true, wrapSpace: false }))
      const visible = lines.slice(0, inner.height)
      visible.forEach((line, i) => {
        const lineW = visualWidth(line.text)
        const { xOffset, yOffset } = alignOffsets(node, inner, visible.length, lineW)
        pushSeg({
          node,
          ownerNode: node,
          y: inner.y + yOffset + i,
          xStart: inner.x + xOffset,
          xEnd: inner.x + xOffset + lineW,
          text: line.text,
          hardBreak: line.hardBreak,
          wrapSpace: line.wrapSpace,
        })
      })
      return
    }

    if (node.inner) {
      const children = Array.isArray(node.inner) ? node.inner : [node.inner]
      children.forEach(visit)
    }
  }

  visit(scrollNode)
  return map
}

module.exports = {
  recordSegment,
  wrapTextWithMeta,
  buildScrollContentSegments,
}
