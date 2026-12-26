// Core Box helper for background fills, boundary clipping, and viewport culling
const { compileAnsiStyle } = require('../ansi-style')

const childNodes = (node) => (
  node?.inner ? (Array.isArray(node.inner) ? node.inner : [node.inner]) : []
)

const intersectRect = (a, b) => {
  if (!a || typeof a !== 'object') return b
  if (!b || typeof b !== 'object') return a
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  const right = Math.min(a.x + a.width, b.x + b.width)
  const bottom = Math.min(a.y + a.height, b.y + b.height)
  return {
    x,
    y,
    width: Math.max(0, right - x),
    height: Math.max(0, bottom - y),
  }
}

const applyClipToTree = (node, clipRect) => {
  if (!node || typeof node !== 'object') return
  const prevClip = node.clip && typeof node.clip === 'object' ? node.clip : null
  node.clip = prevClip ? intersectRect(prevClip, clipRect) : clipRect
  childNodes(node).forEach((child) => applyClipToTree(child, clipRect))
  if (node._flowItems) {
    node._flowItems.forEach((item) => applyClipToTree(item, clipRect))
  }
}

const applyContainerClip = (node, innerBox) => {
  if (!node || (node.clip !== true && !node._clipEnabled)) return
  node._clipEnabled = true
  delete node.clip
  const ancestorClip = getActiveClip(node.parent)
  const rect = intersectRect(ancestorClip, innerBox)
  childNodes(node).forEach((child) => applyClipToTree(child, rect))
}

const getActiveClip = (node) => {
  let curr = node
  let rect = null
  while (curr) {
    if (curr.clip && typeof curr.clip === 'object') {
      rect = rect ? intersectRect(rect, curr.clip) : curr.clip
    }
    curr = curr.parent
  }
  return rect
}

const isClipped = (node, x, y) => {
  let curr = node
  while (curr) {
    if (curr.clip && typeof curr.clip === 'object') {
      const c = curr.clip
      if (x < c.x || x >= c.x + c.width || y < c.y || y >= c.y + c.height) {
        return true
      }
    }
    curr = curr.parent
  }
  return false
}

const isVisibleInClip = (node) => {
  if (!node || node.isVisible === false) return false
  const box = node.box
  if (!box || box.width <= 0 || box.height <= 0) return false
  const clip = getActiveClip(node)
  if (!clip) return true
  if (clip.width <= 0 || clip.height <= 0) return false
  return !(
    box.x + box.width <= clip.x ||
    box.x >= clip.x + clip.width ||
    box.y + box.height <= clip.y ||
    box.y >= clip.y + clip.height
  )
}

const paintBackground = (grid, node) => {
  const box = node.box
  if (!box || box.width <= 0 || box.height <= 0) return

  if (node.bg && node.bg !== 'transparent') {
    const style = compileAnsiStyle(node)
    for (let y = box.y; y < box.y + box.height; y++) {
      if (y < 0 || y >= grid.length) continue
      const row = grid[y]
      for (let x = box.x; x < box.x + box.width; x++) {
        if (x < 0 || x >= row.length || isClipped(node, x, y)) continue
        row[x] = { char: ' ', style }
      }
    }
  }
}

module.exports = {
  intersectRect,
  applyClipToTree,
  applyContainerClip,
  getActiveClip,
  isClipped,
  isVisibleInClip,
  paintBackground,
}
