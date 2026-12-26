// Scroll Viewport Control
const Box = require('./box')
const { Orientation } = require('../types')
const {
  childNodes,
  measuredContentSize,
  ensureVisibleTarget,
  adjustedScrollOffset,
} = require('../scroll-utils')

const onMeasure = (node, constraints) => {
  const { measureNode } = require('../layout')
  const children = childNodes(node)
  const isHorizontal = Orientation(node.direction || 'vertical') === 'horizontal'
  const contentSize = measuredContentSize(children, isHorizontal, constraints, measureNode)

  node.contentSize = contentSize
  return contentSize
}

const onLayout = (node, innerBox) => {
  const { solveLayout, measureNode } = require('../layout')
  const children = childNodes(node)
  const direction = Orientation(node.direction || 'vertical')
  const isHorizontal = direction === 'horizontal'

  const contentSize = measuredContentSize(
    children,
    isHorizontal,
    { maxWidth: innerBox.width, maxHeight: innerBox.height },
    measureNode,
  )

  const viewportSize = isHorizontal ? innerBox.width : innerBox.height
  const contentLength = isHorizontal ? contentSize.width : contentSize.height
  const maxScroll = Math.max(0, contentLength - viewportSize)

  const fallbackScroll = isHorizontal
    ? (node.scrollX !== undefined ? Number(node.scrollX) : (node._prevScroll || 0))
    : (node.scrollY !== undefined ? Number(node.scrollY) : (node._prevScroll || 0))

  const hasWheelOverride = node._wheelScrollOverride !== undefined && node.scroll !== undefined
  const rawScroll = hasWheelOverride
    ? Number(node._wheelScrollOverride)
    : (node.scroll !== undefined ? Number(node.scroll) : fallbackScroll)
  const initialScroll = Math.min(Math.max(0, rawScroll), maxScroll)

  const layoutChildrenAt = (offset) => {
    const scrollX = isHorizontal ? offset : 0
    const scrollY = !isHorizontal ? offset : 0
    const scrollBox = {
      x: innerBox.x - scrollX,
      y: innerBox.y - scrollY,
      width: isHorizontal ? Math.max(innerBox.width, contentSize.width) : innerBox.width,
      height: !isHorizontal ? Math.max(innerBox.height, contentSize.height) : innerBox.height,
      allocatedWidth: isHorizontal,
      allocatedHeight: !isHorizontal,
    }

    solveLayout(
      {
        inner: children,
        direction,
        width: scrollBox.width,
        height: scrollBox.height,
        control: require('./layout'),
      },
      scrollBox,
    )
  }

  layoutChildrenAt(initialScroll)

  let effectiveScroll = initialScroll
  if (rawScroll !== Infinity) {
    const target = ensureVisibleTarget(children, node.ensureVisible)
    if (target?.box) {
      const nextScroll = adjustedScrollOffset({
        currentScroll: initialScroll,
        maxScroll,
        viewportStart: isHorizontal ? innerBox.x : innerBox.y,
        viewportSize,
        targetStart: isHorizontal ? target.box.x : target.box.y,
        targetSize: isHorizontal ? target.box.width : target.box.height,
        scrollPadding: node.scrollPadding,
      })
      if (nextScroll !== initialScroll) {
        effectiveScroll = nextScroll
        layoutChildrenAt(effectiveScroll)
      }
    }
  }

  if (hasWheelOverride && effectiveScroll >= maxScroll) {
    node._wheelScrollOverride = undefined
  }

  node.contentSize = contentSize
  node.maxScroll = maxScroll
  node.effectiveScroll = effectiveScroll
  node._rawScrollInput = node.scroll
  node._appliedScroll = effectiveScroll

  const clipRect = {
    x: innerBox.x,
    y: innerBox.y,
    width: innerBox.width,
    height: innerBox.height,
  }
  Box.applyClipToTree(node, clipRect)

  if (typeof node.onScroll === 'function' && effectiveScroll !== (node._lastEffectiveScroll ?? 0)) {
    node.onScroll(node._ctx || { element: node }, {
      scroll: node.scroll,
      effectiveScroll,
      maxScroll,
      contentSize,
    })
  }
}

const onRender = (node, grid) => {
  Box.paintBackground(grid, node)
  childNodes(node).forEach((child) => {
    if (child.control && typeof child.control.onRender === 'function' && Box.isVisibleInClip(child)) {
      child.control.onRender(child, grid)
    }
  })
}

module.exports = {
  onMeasure,
  onLayout,
  onRender,
}
