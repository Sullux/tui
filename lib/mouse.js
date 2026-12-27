// SGR Mouse Parsing, Hit-Testing, and Event Dispatch
const { Orientation } = require('./types')
const { getLineSpans, cursorFromLineCol } = require('./input-utils')
const { intersectRect } = require('./controls/box')
const { computeBorderPart } = require('./controls/border')

const MOUSE_BUTTONS = ['left', 'middle', 'right', null]

const parseSgrMouse = (str) => {
  const match = str.match(/^\x1b\[<(\d+);(\d+);(\d+)([Mm])/)
  if (!match) return null

  const cb = parseInt(match[1], 10)
  const cx = parseInt(match[2], 10)
  const cy = parseInt(match[3], 10)
  const terminator = match[4]

  const x = Math.max(0, cx - 1)
  const y = Math.max(0, cy - 1)
  const shift = Boolean(cb & 4)
  const alt = Boolean(cb & 8)
  const ctrl = Boolean(cb & 16)
  const isMotion = Boolean(cb & 32)
  const isWheel = Boolean(cb & 64)
  const lowBits = cb & 3

  if (isWheel) {
    const delta = (lowBits === 0 || lowBits === 2) ? -1 : 1
    const axis = (lowBits === 2 || lowBits === 3) ? 'horizontal' : 'vertical'
    return {
      length: match[0].length,
      event: {
        kind: 'mouse',
        type: 'wheel',
        x,
        y,
        button: null,
        delta,
        axis,
        shift,
        alt,
        ctrl,
        sequence: match[0],
      },
    }
  }

  return {
    length: match[0].length,
    event: {
      kind: 'mouse',
      type: isMotion ? 'mousemove' : (terminator === 'M' ? 'mousedown' : 'mouseup'),
      x,
      y,
      button: MOUSE_BUTTONS[lowBits] ?? null,
      delta: 0,
      shift,
      alt,
      ctrl,
      sequence: match[0],
    },
  }
}

const isNodeEnabled = (node) => {
  let curr = node
  while (curr) {
    if (curr.enabled === false || curr.isEnabled === false || curr.disabled === true) {
      return false
    }
    curr = curr.parent
  }
  return true
}

const isNodeFocusable = (node) => (
  Boolean(node) &&
  Boolean(node.focusable || node.canFocus) &&
  node.focusable !== false &&
  isNodeEnabled(node)
)

const pointInRect = (x, y, rect) => (
  Boolean(rect) &&
  rect.width > 0 &&
  rect.height > 0 &&
  x >= rect.x &&
  x < rect.x + rect.width &&
  y >= rect.y &&
  y < rect.y + rect.height
)

const hitTest = (root, x, y, parentClip = null, path = [], indexPath = []) => {
  if (!root || root.isVisible === false || !isNodeEnabled(root)) return null
  const box = root.box
  if (!box || box.width <= 0 || box.height <= 0) return null

  const ownClip = root.clip && typeof root.clip === 'object' ? root.clip : null
  const activeClip = ownClip ? intersectRect(parentClip, ownClip) : parentClip
  const hitRect = activeClip ? intersectRect(box, activeClip) : box

  if (!pointInRect(x, y, hitRect)) return null

  const nextPath = [...path, root]
  const children = root.inner ? (Array.isArray(root.inner) ? root.inner : [root.inner]) : []

  for (let i = children.length - 1; i >= 0; i--) {
    const found = hitTest(children[i], x, y, activeClip, nextPath, [...indexPath, i])
    if (found) return found
  }

  const pathKey = root.id ? `id:${root.id}` : `path:${indexPath.join('.')}`
  const borderMeta = root.type === 'border' ? computeBorderPart(root, x, y) : null
  return {
    node: root,
    path: nextPath,
    pathKey,
    borderPart: borderMeta ? borderMeta.borderPart : null,
    borderOffset: borderMeta ? borderMeta.borderOffset : null,
  }
}

const positionInputCursor = (node, x, y) => {
  const box = node.box
  if (!box) return node.cursor || 0
  const pad = node.padding || { t: 0, b: 0, l: 0, r: 0 }
  const inner = {
    x: box.x + pad.l,
    y: box.y + pad.t,
    width: Math.max(1, box.width - pad.l - pad.r),
    height: Math.max(1, box.height - pad.t - pad.b),
  }

  const rawVal = node.value !== undefined ? String(node.value) : (node.text !== undefined ? String(node.text) : '')
  const isMult = node.multiline || node.wrap || rawVal.includes('\n') || inner.height > 1

  if (!isMult) {
    const col = Math.max(0, (x - inner.x) + (node.scrollX || 0))
    return cursorFromLineCol([rawVal], 0, col)
  }

  const spans = getLineSpans(rawVal, inner.width, !!node.wrap)
  const row = Math.max(0, Math.min(spans.length - 1, (y - inner.y) + (node.scrollY || 0)))
  const col = Math.max(0, x - inner.x)
  return cursorFromLineCol(spans, row, col)
}

const findScrollTarget = (path, axis = 'vertical') => {
  let fallback = null
  for (let i = path.length - 1; i >= 0; i--) {
    const node = path[i]
    if (node.type === 'scroll') {
      const dir = Orientation(node.direction || 'vertical')
      if (dir === axis) return node
      if (!fallback && axis === 'vertical') fallback = node
    }
  }
  return fallback
}

const createMouseEvent = (payload, targetNode) => {
  let propagationStopped = false
  let defaultPrevented = false
  return {
    ...payload,
    target: targetNode,
    targetId: targetNode?.id || null,
    stopPropagation: () => { propagationStopped = true },
    preventDefault: () => { defaultPrevented = true },
    get isPropagationStopped() { return propagationStopped },
    get isDefaultPrevented() { return defaultPrevented },
  }
}

const bubbleHandler = (path, propName, ctx, event) => {
  for (let i = path.length - 1; i >= 0; i--) {
    const node = path[i]
    if (typeof node[propName] === 'function') {
      node[propName](ctx, event)
      if (event.isPropagationStopped) break
    }
  }
}

const dispatchMouse = (ctx, state, mousePayload, triggerRedraw) => {
  if (state.pointer && typeof state.pointer.handleMousePayload === 'function') {
    return state.pointer.handleMousePayload(mousePayload)
  }
  const root = state.vdomRoot
  if (!root) return null

  const hit = hitTest(root, mousePayload.x, mousePayload.y)
  if (!hit) {
    if (mousePayload.type === 'mouseup') state.mouseDownTarget = null
    return null
  }

  const event = createMouseEvent({
    ...mousePayload,
    borderPart: hit.borderPart,
    borderOffset: hit.borderOffset,
  }, hit.node)
  const handlerMap = {
    mousedown: 'onMouseDown',
    mouseup: 'onMouseUp',
    wheel: 'onWheel',
    mousemove: 'onMouseMove',
  }

  const handlerProp = handlerMap[mousePayload.type]
  if (handlerProp) {
    bubbleHandler(hit.path, handlerProp, ctx, event)
  }

  if (mousePayload.type === 'mousedown') {
    state.mouseDownTarget = { key: hit.pathKey, button: mousePayload.button }
    if (mousePayload.button === 'left' && !event.isDefaultPrevented) {
      let focusTarget = null
      let inputTarget = null
      for (let i = hit.path.length - 1; i >= 0; i--) {
        const candidate = hit.path[i]
        if (!inputTarget && candidate.type === 'input' && !candidate.readOnly && isNodeEnabled(candidate)) {
          inputTarget = candidate
        }
        if (!focusTarget && isNodeFocusable(candidate)) {
          focusTarget = candidate
        }
        if (focusTarget && inputTarget) break
      }

      let needsRedraw = false
      if (inputTarget) {
        const nextCursor = positionInputCursor(inputTarget, mousePayload.x, mousePayload.y)
        if (nextCursor !== inputTarget.cursor) {
          inputTarget.cursor = nextCursor
          needsRedraw = true
        }
      }

      if (focusTarget && focusTarget.id) {
        const prevFocus = state.focusedId
        ctx.setFocus(focusTarget.id)
        if (needsRedraw && prevFocus === focusTarget.id) triggerRedraw()
      } else if (needsRedraw) {
        triggerRedraw()
      }
    }
  } else if (mousePayload.type === 'mouseup') {
    const down = state.mouseDownTarget
    state.mouseDownTarget = null
    if (down && down.button === mousePayload.button && down.key === hit.pathKey && !event.isDefaultPrevented) {
      const clickEvent = createMouseEvent({ ...mousePayload, type: 'click' }, hit.node)
      bubbleHandler(hit.path, 'onClick', ctx, clickEvent)
    }
  } else if (mousePayload.type === 'wheel' && !event.isDefaultPrevented) {
    const scrollNode = findScrollTarget(hit.path, mousePayload.axis || 'vertical')
    if (scrollNode) {
      const step = scrollNode.wheelStep !== undefined ? Number(scrollNode.wheelStep) : 3
      const maxScroll = scrollNode.maxScroll ?? 0
      const current = scrollNode.effectiveScroll ?? 0
      const nextScroll = Math.min(Math.max(0, current + (mousePayload.delta * step)), maxScroll)

      if (nextScroll !== current) {
        if (scrollNode.scroll === Infinity) {
          scrollNode._wheelScrollOverride = nextScroll >= maxScroll ? undefined : nextScroll
        } else if (scrollNode.scroll !== undefined) {
          scrollNode._wheelScrollOverride = nextScroll
        } else {
          scrollNode._prevScroll = nextScroll
        }
        scrollNode.effectiveScroll = nextScroll
        if (typeof scrollNode.onScroll === 'function') {
          scrollNode.onScroll(ctx, {
            scroll: scrollNode.scroll,
            effectiveScroll: nextScroll,
            maxScroll,
            contentSize: scrollNode.contentSize,
            source: 'wheel',
          })
        }
        triggerRedraw()
      }
    }
  }

  return event
}

module.exports = {
  parseSgrMouse,
  hitTest,
  positionInputCursor,
  findScrollTarget,
  createMouseEvent,
  bubbleHandler,
  isNodeEnabled,
  isNodeFocusable,
  dispatchMouse,
}
