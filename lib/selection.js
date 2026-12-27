// Panel-aware selection boundaries, mode normalization, word/line detection, extraction, and overlay rendering
const { compileAnsiStyle } = require('./ansi-style')
const { Orientation } = require('./types')
const { intersectRect, getActiveClip } = require('./controls/box')
const { buildScrollContentSegments } = require('./render-map')

const clamp = (val, min, max) => Math.max(min, Math.min(max, val))

const clampToRect = (x, y, rect) => {
  if (!rect || rect.width <= 0 || rect.height <= 0) return { x, y }
  return {
    x: clamp(x, rect.x, rect.x + rect.width - 1),
    y: clamp(y, rect.y, rect.y + rect.height - 1),
  }
}

const findScrollContext = (path, boundaryIdx) => {
  for (let i = path.length - 1; i >= 0; i--) {
    const node = path[i]
    if (node.type === 'scroll' && i <= boundaryIdx) {
      const viewport = getActiveClip(node) || node.box
      return {
        node,
        viewport,
        isHorizontal: Orientation(node.direction || 'vertical') === 'horizontal',
      }
    }
  }
  // Also allow a scroll node strictly inside boundary if it wraps the leaf
  for (let i = path.length - 1; i > boundaryIdx; i--) {
    const node = path[i]
    if (node.type === 'scroll') {
      const viewport = getActiveClip(node) || node.box
      return {
        node,
        viewport,
        isHorizontal: Orientation(node.direction || 'vertical') === 'horizontal',
      }
    }
  }
  return null
}

const findNodePathIndices = (root, target) => {
  if (!root || !target) return null
  if (root === target) return []
  const children = root.inner ? (Array.isArray(root.inner) ? root.inner : [root.inner]) : []
  for (let i = 0; i < children.length; i++) {
    const sub = findNodePathIndices(children[i], target)
    if (sub) return [i, ...sub]
  }
  return null
}

const getNodeAtPathIndices = (root, indices) => {
  let curr = root
  for (const idx of (indices || [])) {
    if (!curr || !curr.inner) return null
    const children = Array.isArray(curr.inner) ? curr.inner : [curr.inner]
    curr = children[idx]
  }
  return curr || null
}

const resolveLiveNode = (root, savedNode, pathIndices) => {
  if (!root) return savedNode
  if (savedNode?.id) {
    const stack = [root]
    while (stack.length > 0) {
      const n = stack.pop()
      if (n.id === savedNode.id) return n
      if (n.inner) {
        const children = Array.isArray(n.inner) ? n.inner : [n.inner]
        for (const c of children) stack.push(c)
      }
    }
  }
  if (Array.isArray(pathIndices)) {
    const byPath = getNodeAtPathIndices(root, pathIndices)
    if (byPath) return byPath
  }
  return savedNode
}

const refreshSelectionNodes = (selection, root) => {
  if (!selection || !root) return
  if (selection.boundaryNode) {
    const liveBoundary = resolveLiveNode(root, selection.boundaryNode, selection.boundaryPathIndices)
    if (liveBoundary && liveBoundary.box) {
      selection.boundaryNode = liveBoundary
      const baseRect = liveBoundary.type === 'border'
        ? {
          x: liveBoundary.box.x + 1,
          y: liveBoundary.box.y + 1,
          width: Math.max(0, liveBoundary.box.width - 2),
          height: Math.max(0, liveBoundary.box.height - 2),
        }
        : { x: liveBoundary.box.x, y: liveBoundary.box.y, width: liveBoundary.box.width, height: liveBoundary.box.height }
      const clip = getActiveClip(liveBoundary)
      selection.boundaryRect = clip ? intersectRect(baseRect, clip) : baseRect
    }
  }
  if (selection.scrollCtx && selection.scrollCtx.node) {
    const liveScroll = resolveLiveNode(root, selection.scrollCtx.node, selection.scrollPathIndices)
    if (liveScroll && liveScroll.box) {
      selection.scrollCtx.node = liveScroll
      selection.scrollCtx.viewport = getActiveClip(liveScroll) || liveScroll.box
    }
  }
}

const resolveBoundary = (path = []) => {
  if (!path || path.length === 0) return null

  let boundaryIdx = 0
  for (let i = path.length - 1; i >= 0; i--) {
    const node = path[i]
    if (node.selectionBoundary === false) continue
    if (node.selectionBoundary === true || node.type === 'border' || node.type === 'scroll') {
      boundaryIdx = i
      break
    }
  }

  const root = path[0]
  const boundaryNode = path[boundaryIdx]
  const box = boundaryNode.box
  if (!box) return null

  const baseRect = boundaryNode.type === 'border'
    ? {
      x: box.x + 1,
      y: box.y + 1,
      width: Math.max(0, box.width - 2),
      height: Math.max(0, box.height - 2),
    }
    : { x: box.x, y: box.y, width: box.width, height: box.height }

  const clip = getActiveClip(boundaryNode)
  const boundaryRect = clip ? intersectRect(baseRect, clip) : baseRect
  const scrollCtx = findScrollContext(path, boundaryIdx)

  return {
    boundaryNode,
    boundaryPathIndices: findNodePathIndices(root, boundaryNode),
    boundaryRect,
    scrollCtx,
    scrollPathIndices: scrollCtx ? findNodePathIndices(root, scrollCtx.node) : null,
  }
}

const currentScrollOffset = (scrollCtx) => (scrollCtx?.node ? (scrollCtx.node.effectiveScroll ?? 0) : 0)

const toContentPoint = (screenX, screenY, scrollCtx) => {
  if (!scrollCtx || !scrollCtx.viewport) return { x: screenX, y: screenY }
  const eff = currentScrollOffset(scrollCtx)
  if (scrollCtx.isHorizontal) {
    return { x: screenX - scrollCtx.viewport.x + eff, y: screenY }
  }
  return { x: screenX, y: screenY - scrollCtx.viewport.y + eff }
}

const toScreenY = (contentY, scrollCtx) => {
  if (!scrollCtx || !scrollCtx.viewport || scrollCtx.isHorizontal) return contentY
  return contentY - currentScrollOffset(scrollCtx) + scrollCtx.viewport.y
}

const toContentY = (screenY, scrollCtx) => {
  if (!scrollCtx || !scrollCtx.viewport || scrollCtx.isHorizontal) return screenY
  return screenY - scrollCtx.viewport.y + currentScrollOffset(scrollCtx)
}

const normalizeEndpoints = (start, end, mode) => {
  if (mode === 'rect') {
    return {
      minPt: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) },
      maxPt: { x: Math.max(start.x, end.x), y: Math.max(start.y, end.y) },
    }
  }
  const startBefore = start.y < end.y || (start.y === end.y && start.x <= end.x)
  return startBefore ? { minPt: start, maxPt: end } : { minPt: end, maxPt: start }
}

const getSelectedSpanForScreenRow = (selection, screenY) => {
  if (!selection || !selection.active || !selection.boundaryRect) return null
  const rect = selection.boundaryRect
  if (screenY < rect.y || screenY >= rect.y + rect.height || rect.width <= 0) return null

  const cy = toContentY(screenY, selection.scrollCtx)
  const { minPt, maxPt } = normalizeEndpoints(selection.start, selection.end, selection.mode)
  if (cy < minPt.y || cy > maxPt.y) return null

  const minXBound = rect.x
  const maxXBound = rect.x + rect.width - 1

  if (selection.mode === 'rect') {
    const startX = clamp(minPt.x, minXBound, maxXBound)
    const endX = clamp(maxPt.x, minXBound, maxXBound)
    return startX <= endX ? { startX, endX } : null
  }

  const startX = cy === minPt.y ? clamp(minPt.x, minXBound, maxXBound) : minXBound
  const endX = cy === maxPt.y ? clamp(maxPt.x, minXBound, maxXBound) : maxXBound
  return startX <= endX ? { startX, endX } : null
}

const charCategory = (ch) => {
  if (!ch || /\s/.test(ch)) return 'space'
  if (/[\p{L}\p{N}_]/u.test(ch)) return 'word'
  return 'punct'
}

const findWordBoundsAt = (grid, boundaryRect, screenX, screenY, scrollCtx) => {
  const clamped = clampToRect(screenX, screenY, boundaryRect)
  const contentY = toContentY(clamped.y, scrollCtx)
  const row = grid?.[clamped.y]
  if (!row) {
    return { start: { x: clamped.x, y: contentY }, end: { x: clamped.x, y: contentY } }
  }

  const minX = boundaryRect.x
  const maxX = boundaryRect.x + boundaryRect.width - 1
  const cat = charCategory(row[clamped.x]?.char || ' ')

  let left = clamped.x
  while (left > minX && charCategory(row[left - 1]?.char || ' ') === cat) left--

  let right = clamped.x
  while (right < maxX && charCategory(row[right + 1]?.char || ' ') === cat) right++

  return {
    start: { x: left, y: contentY },
    end: { x: right, y: contentY },
  }
}

const findLogicalLineBoundsAt = (renderMap, boundaryRect, screenX, screenY, scrollCtx) => {
  const clamped = clampToRect(screenX, screenY, boundaryRect)
  const contentY = toContentY(clamped.y, scrollCtx)
  const rowSegs = (renderMap?.[clamped.y] || []).filter(
    (s) => s.xEnd > boundaryRect.x && s.xStart < boundaryRect.x + boundaryRect.width
  )

  const hitSeg = rowSegs.find((s) => clamped.x >= s.xStart && clamped.x < s.xEnd) || rowSegs[0]
  if (!hitSeg || !hitSeg.ownerNode) {
    return {
      start: { x: boundaryRect.x, y: contentY },
      end: { x: boundaryRect.x + boundaryRect.width - 1, y: contentY },
    }
  }

  const owner = hitSeg.ownerNode
  const isScroll = Boolean(scrollCtx?.node)
  const segSource = isScroll ? buildScrollContentSegments(scrollCtx.node) : null
  const getSegsForContentY = (cy) => {
    const raw = isScroll ? (segSource.get(cy) || []) : (renderMap?.[cy] || [])
    return raw.filter((s) => s.ownerNode === owner)
  }

  let firstY = contentY
  while (true) {
    const prevSegs = getSegsForContentY(firstY - 1)
    if (prevSegs.length === 0) break
    const lastPrev = prevSegs[prevSegs.length - 1]
    if (lastPrev.hardBreak) break
    firstY--
  }

  let lastY = contentY
  while (true) {
    const curSegs = getSegsForContentY(lastY)
    if (curSegs.length === 0) break
    const lastCur = curSegs[curSegs.length - 1]
    if (lastCur.hardBreak) break
    const nextSegs = getSegsForContentY(lastY + 1)
    if (nextSegs.length === 0) break
    lastY++
  }

  const firstSegs = getSegsForContentY(firstY)
  const lastSegs = getSegsForContentY(lastY)
  const minBound = boundaryRect.x
  const maxBound = boundaryRect.x + boundaryRect.width - 1

  const startX = clamp(firstSegs[0]?.xStart ?? minBound, minBound, maxBound)
  const rawEndX = lastSegs.length > 0 ? Math.max(...lastSegs.map((s) => s.xEnd - 1)) : maxBound
  const endX = clamp(Math.max(startX, rawEndX), minBound, maxBound)

  return {
    start: { x: startX, y: firstY },
    end: { x: endX, y: lastY },
  }
}

const sliceByCols = (str, relStart, relEnd) => Array.from(str).slice(relStart, relEnd).join('')

const extractRectText = ({ minPt, maxPt, boundaryRect, scrollCtx, grid, scrollContentMap }) => {
  const minX = clamp(minPt.x, boundaryRect.x, boundaryRect.x + boundaryRect.width - 1)
  const maxX = clamp(maxPt.x, boundaryRect.x, boundaryRect.x + boundaryRect.width - 1)
  const rows = []

  for (let cy = minPt.y; cy <= maxPt.y; cy++) {
    const sy = toScreenY(cy, scrollCtx)
    if (sy >= 0 && grid && sy < grid.length && (!scrollCtx || (sy >= boundaryRect.y && sy < boundaryRect.y + boundaryRect.height))) {
      let line = ''
      for (let x = minX; x <= maxX; x++) {
        const ch = grid[sy][x]?.char
        if (ch !== undefined && ch !== '') line += ch
      }
      rows.push(line.replace(/[ \t]+$/, ''))
    } else if (scrollContentMap) {
      const segs = scrollContentMap.get(cy) || []
      const buf = Array(Math.max(0, maxX - minX + 1)).fill(' ')
      segs.forEach((seg) => {
        const iStart = Math.max(minX, seg.xStart)
        const iEnd = Math.min(maxX + 1, seg.xEnd)
        if (iEnd > iStart) {
          const slice = sliceByCols(seg.text, iStart - seg.xStart, iEnd - seg.xStart)
          Array.from(slice).forEach((ch, idx) => {
            buf[iStart - minX + idx] = ch
          })
        }
      })
      rows.push(buf.join('').replace(/[ \t]+$/, ''))
    }
  }

  return rows.join('\n')
}

const buildRowInterval = (cy, minPt, maxPt, rect) => {
  const minBound = rect.x
  const maxBound = rect.x + rect.width - 1
  const startX = cy === minPt.y ? clamp(minPt.x, minBound, maxBound) : minBound
  const endX = cy === maxPt.y ? clamp(maxPt.x, minBound, maxBound) : maxBound
  return { startX, endXExclusive: endX + 1 }
}

const extractFlowSegments = ({ minPt, maxPt, boundaryRect, scrollCtx, grid, renderMap, scrollContentMap }) => {
  const getSegsForContentY = (cy) => {
    const sy = toScreenY(cy, scrollCtx)
    if (!scrollCtx && renderMap?.[sy]) return renderMap[sy]
    if (scrollCtx && sy >= boundaryRect.y && sy < boundaryRect.y + boundaryRect.height && renderMap?.[sy]) {
      return renderMap[sy]
    }
    if (scrollContentMap) return scrollContentMap.get(cy) || []
    return renderMap?.[sy] || []
  }

  // First pass: measure selected length vs total length per (ownerNode, spanIndex)
  const spanTotals = new Map()
  const spanSelected = new Map()
  const spanKeyOf = (seg) => {
    if (!seg.ownerNode || seg.spanIndex === undefined || seg.spanIndex === null) return null
    const idKey = seg.ownerNode._spanUid || (seg.ownerNode._spanUid = Symbol('owner'))
    return { key: `${String(idKey.toString())}:${seg.spanIndex}`, owner: seg.ownerNode, spanIndex: seg.spanIndex }
  }

  const ownerSpanTotals = new WeakMap()
  const ensureOwnerTotals = (owner, cyStart, cyEnd) => {
    if (ownerSpanTotals.has(owner)) return ownerSpanTotals.get(owner)
    const totals = new Map()
    if (Array.isArray(owner._flowItems)) {
      owner._flowItems.forEach((it) => {
        if (it.spanIndex !== undefined && it.spanIndex !== null) {
          const len = Array.from(it.text || '').length
          totals.set(it.spanIndex, (totals.get(it.spanIndex) || 0) + len)
        }
      })
    } else {
      for (let cy = cyStart; cy <= cyEnd; cy++) {
        getSegsForContentY(cy).forEach((s) => {
          if (s.ownerNode === owner && s.spanIndex !== undefined) {
            totals.set(s.spanIndex, (totals.get(s.spanIndex) || 0) + Array.from(s.text).length)
          }
        })
      }
    }
    ownerSpanTotals.set(owner, totals)
    return totals
  }

  for (let cy = minPt.y; cy <= maxPt.y; cy++) {
    const { startX, endXExclusive } = buildRowInterval(cy, minPt, maxPt, boundaryRect)
    const segs = getSegsForContentY(cy)
    segs.forEach((seg) => {
      if (!seg.ownerNode || seg.spanIndex === undefined || seg.spanIndex === null) return
      const sStart = Math.max(startX, seg.xStart)
      const sEnd = Math.min(endXExclusive, seg.xEnd)
      if (sEnd <= sStart) return
      const totals = ensureOwnerTotals(seg.ownerNode, minPt.y, maxPt.y)
      if (!spanTotals.has(seg.ownerNode)) spanTotals.set(seg.ownerNode, totals)
      if (!spanSelected.has(seg.ownerNode)) spanSelected.set(seg.ownerNode, new Map())
      const map = spanSelected.get(seg.ownerNode)
      map.set(seg.spanIndex, (map.get(seg.spanIndex) || 0) + (sEnd - sStart))
    })
  }

  const isFullSpanSelected = (seg) => {
    if (!seg.ownerNode || seg.spanIndex === undefined || seg.spanIndex === null) return false
    const tot = spanTotals.get(seg.ownerNode)?.get(seg.spanIndex)
    const sel = spanSelected.get(seg.ownerNode)?.get(seg.spanIndex)
    return Boolean(tot && sel && sel >= tot)
  }

  const emittedFullSpans = new WeakMap()
  const markEmitted = (owner, spanIndex) => {
    if (!emittedFullSpans.has(owner)) emittedFullSpans.set(owner, new Set())
    emittedFullSpans.get(owner).add(spanIndex)
  }
  const wasEmitted = (owner, spanIndex) => Boolean(emittedFullSpans.get(owner)?.has(spanIndex))

  let outText = ''
  let outMd = ''
  let prevRowOwner = null
  let prevRowLastSeg = null
  let pendingBlankFallbackRows = 0

  const flushBlankFallbackRows = () => {
    if (pendingBlankFallbackRows > 0) {
      const nl = '\n'.repeat(pendingBlankFallbackRows)
      outText += nl
      outMd += nl
      pendingBlankFallbackRows = 0
    }
  }

  const appendRowBoundary = (owner, firstSeg) => {
    if (prevRowLastSeg === null) {
      pendingBlankFallbackRows = 0
      return
    }
    if (pendingBlankFallbackRows > 0) {
      flushBlankFallbackRows()
      outText += '\n'
      outMd += '\n'
      return
    }
    if (owner && prevRowOwner === owner && prevRowLastSeg.hardBreak === false) {
      if (prevRowLastSeg.wrapSpace && !/[ \t\n]$/.test(outText) && firstSeg && !/^[ \t]/.test(firstSeg.text)) {
        outText += ' '
      }
      if (prevRowLastSeg.wrapSpace && !/[ \t\n]$/.test(outMd) && firstSeg && !/^[ \t]/.test(firstSeg.text)) {
        outMd += ' '
      }
    } else {
      outText += '\n'
      outMd += '\n'
    }
  }

  for (let cy = minPt.y; cy <= maxPt.y; cy++) {
    const { startX, endXExclusive } = buildRowInterval(cy, minPt, maxPt, boundaryRect)
    const segs = getSegsForContentY(cy)
      .filter((s) => (s.xEnd > startX && s.xStart < endXExclusive) || (s.xStart === s.xEnd && s.xStart >= startX && s.xStart < endXExclusive))
      .sort((a, b) => a.xStart - b.xStart)

    if (segs.length === 0) {
      const sy = toScreenY(cy, scrollCtx)
      let raw = ''
      if (sy >= 0 && grid && sy < grid.length && sy >= boundaryRect.y && sy < boundaryRect.y + boundaryRect.height) {
        for (let x = startX; x < endXExclusive; x++) {
          const ch = grid[sy][x]?.char
          if (ch !== undefined && ch !== '') raw += ch
        }
        raw = raw.replace(/[ \t]+$/, '')
      }
      if (raw === '') {
        if (prevRowLastSeg !== null) pendingBlankFallbackRows++
        continue
      }
      if (prevRowLastSeg !== null) {
        flushBlankFallbackRows()
        outText += '\n'
        outMd += '\n'
      } else {
        pendingBlankFallbackRows = 0
      }
      outText += raw
      outMd += raw
      prevRowOwner = null
      prevRowLastSeg = { hardBreak: true, wrapSpace: false }
      continue
    }

    const rowOwner = segs[0].ownerNode || null
    const firstActiveSeg = segs.find((seg) => !(
      seg.ownerNode &&
      typeof seg.ownerNode.sourceText === 'string' &&
      Array.isArray(seg.sourceRange) &&
      isFullSpanSelected(seg) &&
      wasEmitted(seg.ownerNode, seg.spanIndex)
    )) || null
    appendRowBoundary(rowOwner, firstActiveSeg)

    for (const seg of segs) {
      const sStart = Math.max(startX, seg.xStart)
      const sEnd = Math.min(endXExclusive, seg.xEnd)
      if (seg.xEnd > seg.xStart && sEnd <= sStart) continue

      const relStart = Math.max(0, sStart - seg.xStart)
      const relEnd = Math.max(relStart, sEnd - seg.xStart)
      const slice = sliceByCols(seg.text, relStart, relEnd)
      const owner = seg.ownerNode
      const hasSource = Boolean(owner && typeof owner.sourceText === 'string' && Array.isArray(seg.sourceRange))

      if (hasSource) {
        if (isFullSpanSelected(seg)) {
          if (!wasEmitted(owner, seg.spanIndex)) {
            markEmitted(owner, seg.spanIndex)
            const [r1, r2] = seg.sourceRange
            const srcSlice = owner.sourceText.slice(r1, r2)
            outText += srcSlice
            outMd += srcSlice
          }
        } else {
          const balanced = (seg.mdWrap && slice.trim().length > 0)
            ? `${seg.mdWrap[0]}${slice}${seg.mdWrap[1]}`
            : slice
          outText += balanced
          outMd += balanced
        }
      } else {
        const mdPiece = (seg.mdWrap && slice.trim().length > 0)
          ? `${seg.mdWrap[0]}${slice}${seg.mdWrap[1]}`
          : slice
        outText += owner?.copyMarkdown === true ? mdPiece : slice
        outMd += mdPiece
      }
    }

    prevRowOwner = rowOwner
    prevRowLastSeg = segs[segs.length - 1]
  }

  const cleanLines = (str) => str.split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n')
  return {
    text: cleanLines(outText),
    markdown: cleanLines(outMd),
  }
}

const extractSelectionContent = ({ selection, grid, renderMap }) => {
  if (!selection || !selection.boundaryRect) {
    return { text: '', markdown: '', lines: 0, chars: 0 }
  }
  const { start, end, mode, boundaryRect, scrollCtx } = selection
  const { minPt, maxPt } = normalizeEndpoints(start, end, mode)
  const scrollContentMap = scrollCtx?.node ? buildScrollContentSegments(scrollCtx.node) : null

  let text
  let markdown
  if (mode === 'rect') {
    text = extractRectText({ minPt, maxPt, boundaryRect, scrollCtx, grid, scrollContentMap })
    markdown = text
  } else {
    const res = extractFlowSegments({ minPt, maxPt, boundaryRect, scrollCtx, grid, renderMap, scrollContentMap })
    text = res.text
    markdown = res.markdown
  }

  return {
    text,
    markdown,
    chars: text.length,
    lines: text.length === 0 ? 0 : text.split('\n').length,
  }
}

const applySelectionOverlay = (grid, selection, virtualCursor, selectionStyle) => {
  if (!Array.isArray(grid) || grid.length === 0) return
  const cols = grid[0]?.length || 0

  if (selection && selection.active && selection.boundaryRect) {
    const rect = selection.boundaryRect
    const customAnsi = selectionStyle ? compileAnsiStyle(selectionStyle) : null
    const minY = clamp(rect.y, 0, grid.length - 1)
    const maxY = clamp(rect.y + rect.height - 1, 0, grid.length - 1)

    for (let y = minY; y <= maxY; y++) {
      const span = getSelectedSpanForScreenRow(selection, y)
      if (!span) continue
      const row = grid[y]
      const minX = clamp(span.startX, 0, cols - 1)
      const maxX = clamp(span.endX, 0, cols - 1)
      for (let x = minX; x <= maxX; x++) {
        const cell = row[x]
        if (!cell) continue
        row[x] = {
          char: cell.char,
          style: customAnsi || `${cell.style || '\x1b[0m'}\x1b[7m`,
        }
      }
    }
  }

  if (virtualCursor && virtualCursor.visible) {
    const vy = clamp(virtualCursor.y, 0, grid.length - 1)
    const vx = clamp(virtualCursor.x, 0, Math.max(0, cols - 1))
    const cell = grid[vy]?.[vx]
    if (cell) {
      const cursorAnsi = virtualCursor.style
        ? compileAnsiStyle(virtualCursor.style)
        : `${cell.style || '\x1b[0m'}\x1b[7m`
      grid[vy][vx] = { char: cell.char, style: cursorAnsi }
    }
  }
}

module.exports = {
  clamp,
  clampToRect,
  resolveBoundary,
  refreshSelectionNodes,
  toContentPoint,
  toScreenY,
  toContentY,
  normalizeEndpoints,
  getSelectedSpanForScreenRow,
  findWordBoundsAt,
  findLogicalLineBoundsAt,
  extractSelectionContent,
  applySelectionOverlay,
}
