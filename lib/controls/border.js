// Border Control with transparent slots, per-part styles, and hit-part metadata
const { compileAnsiStyle } = require('../ansi-style')
const Box = require('./box')

const DEFAULTS = {
  tl: '╭', tr: '╮', bl: '╰', br: '╯',
  tc: '─', bc: '─', lc: '│', rc: '│',
}

const resolveBorderChar = (val, fallback) => {
  if (val === '' || val === null) return null
  if (val === undefined) return fallback
  return String(val)
}

const resolvePartStyle = (node, baseStyle, styleProp) => {
  const override = node[styleProp]
  if (!override || typeof override !== 'object') return baseStyle
  return compileAnsiStyle({ ...node, ...override })
}

const computeBorderPart = (node, x, y) => {
  const box = node?.box
  if (!box || box.width <= 0 || box.height <= 0) return null
  const rightX = box.x + box.width - 1
  const bottomY = box.y + box.height - 1

  if (x === box.x && y === box.y) return { borderPart: 'tl', borderOffset: 0 }
  if (x === rightX && y === box.y) return { borderPart: 'tr', borderOffset: 0 }
  if (x === box.x && y === bottomY) return { borderPart: 'bl', borderOffset: 0 }
  if (x === rightX && y === bottomY) return { borderPart: 'br', borderOffset: 0 }
  if (y === box.y && x > box.x && x < rightX) return { borderPart: 'top', borderOffset: x - box.x - 1 }
  if (y === bottomY && x > box.x && x < rightX) return { borderPart: 'bottom', borderOffset: x - box.x - 1 }
  if (x === box.x && y > box.y && y < bottomY) return { borderPart: 'left', borderOffset: y - box.y - 1 }
  if (x === rightX && y > box.y && y < bottomY) return { borderPart: 'right', borderOffset: y - box.y - 1 }
  return null
}

const onMeasure = (node, constraints) => {
  const { measureNode } = require('../layout')
  const children = node.inner ? (Array.isArray(node.inner) ? node.inner : [node.inner]) : []

  const innerConstraints = {
    maxWidth: Math.max(0, constraints.maxWidth - 2),
    maxHeight: Math.max(0, constraints.maxHeight - 2),
  }

  let maxWidth = 0
  let totalHeight = 0

  children.forEach((child) => {
    const size = measureNode(child, innerConstraints)
    if (node.direction === 'horizontal') {
      maxWidth += size.width
      totalHeight = Math.max(totalHeight, size.height)
    } else {
      maxWidth = Math.max(maxWidth, size.width)
      totalHeight += size.height
    }
  })

  return {
    width: maxWidth + 2,
    height: totalHeight + 2,
  }
}

const onLayout = (node, innerBox) => {
  const { solveLayout } = require('../layout')
  const children = node.inner ? (Array.isArray(node.inner) ? node.inner : [node.inner]) : []

  const borderInnerBox = {
    x: innerBox.x + 1,
    y: innerBox.y + 1,
    width: Math.max(0, innerBox.width - 2),
    height: Math.max(0, innerBox.height - 2),
  }
  children.forEach((child) => solveLayout(child, borderInnerBox))
  Box.applyContainerClip(node, borderInnerBox)
}

const paintCell = (grid, node, x, y, char, style) => {
  if (char === null || y < 0 || y >= grid.length) return
  const row = grid[y]
  if (x < 0 || x >= row.length || Box.isClipped(node, x, y)) return
  row[x] = { char, style }
}

const onRender = (node, grid) => {
  const box = node.box
  if (!box || box.width <= 0 || box.height <= 0) return

  Box.paintBackground(grid, node)

  const baseStyle = compileAnsiStyle(node)
  const tl = resolveBorderChar(node.tl, DEFAULTS.tl)
  const tr = resolveBorderChar(node.tr, DEFAULTS.tr)
  const bl = resolveBorderChar(node.bl, DEFAULTS.bl)
  const br = resolveBorderChar(node.br, DEFAULTS.br)
  const tc = resolveBorderChar(node.tc, DEFAULTS.tc)
  const bc = resolveBorderChar(node.bc, DEFAULTS.bc)
  const lc = resolveBorderChar(node.lc, DEFAULTS.lc)
  const rc = resolveBorderChar(node.rc, DEFAULTS.rc)

  const tlStyle = resolvePartStyle(node, baseStyle, 'tlStyle')
  const trStyle = resolvePartStyle(node, baseStyle, 'trStyle')
  const blStyle = resolvePartStyle(node, baseStyle, 'blStyle')
  const brStyle = resolvePartStyle(node, baseStyle, 'brStyle')
  const tcStyle = resolvePartStyle(node, baseStyle, 'tcStyle')
  const bcStyle = resolvePartStyle(node, baseStyle, 'bcStyle')
  const lcStyle = resolvePartStyle(node, baseStyle, 'lcStyle')
  const rcStyle = resolvePartStyle(node, baseStyle, 'rcStyle')

  const rightX = box.x + box.width - 1
  const bottomY = box.y + box.height - 1

  paintCell(grid, node, box.x, box.y, tl, tlStyle)
  paintCell(grid, node, rightX, box.y, tr, trStyle)
  paintCell(grid, node, box.x, bottomY, bl, blStyle)
  paintCell(grid, node, rightX, bottomY, br, brStyle)

  for (let x = box.x + 1; x < rightX; x++) {
    paintCell(grid, node, x, box.y, tc, tcStyle)
    paintCell(grid, node, x, bottomY, bc, bcStyle)
  }

  for (let y = box.y + 1; y < bottomY; y++) {
    paintCell(grid, node, box.x, y, lc, lcStyle)
    paintCell(grid, node, rightX, y, rc, rcStyle)
  }

  if (node.inner) {
    const children = Array.isArray(node.inner) ? node.inner : [node.inner]
    children.forEach((child) => {
      if (child.control && typeof child.control.onRender === 'function' && Box.isVisibleInClip(child)) {
        child.control.onRender(child, grid)
      }
    })
  }
}

module.exports = {
  computeBorderPart,
  onMeasure,
  onLayout,
  onRender,
}
