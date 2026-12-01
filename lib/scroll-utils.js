// Pure Viewport Measurement, Target Resolution, and Scroll Offset Utilities

const childNodes = (node) => (
  node?.inner ? (Array.isArray(node.inner) ? node.inner : [node.inner]) : []
)

const measuredContentSize = (children, isHorizontal, constraints, measureNode) => {
  const innerConstraints = {
    maxWidth: isHorizontal ? Infinity : constraints.maxWidth,
    maxHeight: !isHorizontal ? Infinity : constraints.maxHeight,
  }

  return children.reduce(
    (acc, child) => {
      const size = measureNode(child, innerConstraints)
      return isHorizontal
        ? { width: acc.width + size.width, height: Math.max(acc.height, size.height) }
        : { width: Math.max(acc.width, size.width), height: acc.height + size.height }
    },
    { width: 0, height: 0 },
  )
}

const matchedDescendant = (nodes, predicate) => {
  for (const node of nodes) {
    if (!node || node.isVisible === false) continue
    if (predicate(node)) return node
    if (node.type !== 'scroll') {
      const found = matchedDescendant(childNodes(node), predicate)
      if (found) return found
    }
  }
  return undefined
}

const ensureVisibleTarget = (children, ensureVisible) => {
  if (ensureVisible === false) return undefined
  if (typeof ensureVisible === 'number') {
    const item = children[ensureVisible]
    return item && item.isVisible !== false ? item : undefined
  }
  if (typeof ensureVisible === 'string') {
    return matchedDescendant(children, (n) => n.id === ensureVisible)
  }
  if (typeof ensureVisible === 'function') {
    return matchedDescendant(children, ensureVisible)
  }
  if (ensureVisible && typeof ensureVisible === 'object') {
    if (ensureVisible.box) {
      return ensureVisible.isVisible !== false ? ensureVisible : undefined
    }
    if (ensureVisible.id) {
      return matchedDescendant(children, (n) => n.id === ensureVisible.id)
    }
    if (ensureVisible.tag) {
      return matchedDescendant(children, (n) => n.tags?.includes(ensureVisible.tag))
    }
    if (typeof ensureVisible.match === 'function') {
      return matchedDescendant(children, ensureVisible.match)
    }
  }
  return matchedDescendant(
    children,
    (n) => n.ensureVisible === true || n.scrollIntoView === true,
  )
}

const adjustedScrollOffset = ({
  currentScroll = 0,
  maxScroll = 0,
  viewportStart = 0,
  viewportSize = 0,
  targetStart = 0,
  targetSize = 0,
  scrollPadding = 0,
}) => {
  if (viewportSize <= 0) return currentScroll

  const maxPad = Math.max(0, Math.floor((viewportSize - 1) / 2))
  const pad = Math.max(0, Math.min(Number(scrollPadding || 0), maxPad))
  const viewStart = viewportStart + pad
  const viewEnd = viewportStart + viewportSize - pad
  const viewSpan = viewEnd - viewStart
  const targetEnd = targetStart + targetSize

  const delta = targetSize >= viewSpan || targetStart < viewStart
    ? targetStart - viewStart
    : targetEnd > viewEnd
      ? targetEnd - viewEnd
      : 0

  return Math.min(Math.max(0, currentScroll + delta), maxScroll)
}

module.exports = {
  childNodes,
  measuredContentSize,
  matchedDescendant,
  ensureVisibleTarget,
  adjustedScrollOffset,
}
