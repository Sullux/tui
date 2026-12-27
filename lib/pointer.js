// Unified Pointer, Drag-and-Drop, Multi-Click, Virtual Cursor & Selection Controller
const {
  hitTest,
  positionInputCursor,
  findScrollTarget,
  createMouseEvent,
  bubbleHandler,
  isNodeEnabled,
  isNodeFocusable,
} = require('./mouse')
const { getActiveClip, intersectRect } = require('./controls/box')
const { copyTextToClipboard } = require('./clipboard')
const {
  clamp,
  clampToRect,
  resolveBoundary,
  toContentPoint,
  toContentY,
  findWordBoundsAt,
  findLogicalLineBoundsAt,
  extractSelectionContent,
} = require('./selection')

const pointerFactory = (now = Date.now) => (ctx, state, triggerRedraw) => {
  let downState = null
  let lastClick = null
  let selection = null
  let selectionModeOverride = null
  const virtualCursor = {
    visible: false,
    x: 0,
    y: 0,
    style: null,
    clampToFocus: false,
    initialized: false,
  }

  const options = () => state.options || {}
  const isSelectable = () => options().selectable !== false
  const screenBounds = () => ({
    x: 0,
    y: 0,
    width: state.stdout?.columns || state.lastGrid?.[0]?.length || 80,
    height: state.stdout?.rows || state.lastGrid?.length || 24,
  })

  const stepScroll = (scrollNode, deltaLines, source = 'wheel') => {
    if (!scrollNode || deltaLines === 0) return false
    const maxScroll = scrollNode.maxScroll ?? 0
    const current = scrollNode.effectiveScroll ?? 0
    const nextScroll = Math.min(Math.max(0, current + deltaLines), maxScroll)
    if (nextScroll === current) return false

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
        source,
      })
    }
    triggerRedraw()
    return true
  }

  const buildDragPayload = (type, down, x, y, shift, alt, ctrl, extra = {}) => ({
    kind: 'drag',
    type,
    startX: down.startX,
    startY: down.startY,
    x,
    y,
    dx: x - down.startX,
    dy: y - down.startY,
    button: down.button,
    shift: shift ?? down.shift,
    alt: alt ?? down.alt,
    ctrl: ctrl ?? down.ctrl,
    borderPart: down.hit.borderPart,
    borderOffset: down.hit.borderOffset,
    dragData: down.dragData,
    ...extra,
  })

  const copySelection = (opts = {}) => {
    state.pointerApiUsedInKey = true
    if (!selection || !selection.active) return null
    const extracted = extractSelectionContent({
      selection,
      grid: state.lastGrid,
      renderMap: state.lastRenderMap,
    })
    const meta = {
      text: extracted.text,
      chars: extracted.chars,
      lines: extracted.lines,
      mode: opts.modeOverride || selection.mode,
      rect: { ...selection.boundaryRect },
      source: opts.source || selection.source || 'programmatic',
    }
    copyTextToClipboard({
      text: extracted.text,
      meta,
      stdout: state.stdout,
      options: options(),
      ctx,
      root: state.vdomRoot,
    })
    return meta
  }

  const clearSelection = () => {
    state.pointerApiUsedInKey = true
    if (!selection) return false
    selection = null
    triggerRedraw()
    return true
  }

  const clearCompletedSelectionOnKey = () => {
    if (!selection || !selection.completed) return false
    selection = null
    triggerRedraw()
    return true
  }

  const getSelection = () => {
    if (!selection || !selection.active) return null
    const extracted = extractSelectionContent({
      selection,
      grid: state.lastGrid,
      renderMap: state.lastRenderMap,
    })
    return {
      active: true,
      completed: Boolean(selection.completed),
      mode: selection.mode,
      boundaryRect: { ...selection.boundaryRect },
      start: { ...selection.start },
      end: { ...selection.end },
      text: extracted.text,
      markdown: extracted.markdown,
    }
  }

  const pointerDown = ({
    x = 0,
    y = 0,
    button = 'left',
    shift = false,
    alt = false,
    ctrl = false,
    source = 'keyboard',
  } = {}) => {
    state.pointerApiUsedInKey = true
    const root = state.vdomRoot
    if (!root) return null

    let hadSelection = false
    if (selection) {
      selection = null
      hadSelection = true
    }

    const hit = hitTest(root, x, y)
    if (!hit) {
      downState = null
      if (hadSelection) triggerRedraw()
      return null
    }

    const timestamp = now()
    const multiClickMs = options().multiClickMs ?? 400
    let clickCount = 1
    if (
      button === 'left' &&
      lastClick &&
      (timestamp - lastClick.time) <= multiClickMs &&
      (Math.abs(x - lastClick.x) + Math.abs(y - lastClick.y)) <= 1
    ) {
      clickCount = (lastClick.count % 3) + 1
    }
    if (button === 'left') {
      lastClick = { x, y, time: timestamp, count: clickCount }
    }

    downState = {
      startX: x,
      startY: y,
      button,
      shift: Boolean(shift),
      alt: Boolean(alt),
      ctrl: Boolean(ctrl),
      downTime: timestamp,
      hit,
      clickCount,
      dragging: false,
      customDnd: false,
      dragData: null,
      source,
    }

    const downEvent = createMouseEvent({
      kind: 'mouse',
      type: 'mousedown',
      x,
      y,
      button,
      delta: 0,
      shift: Boolean(shift),
      alt: Boolean(alt),
      ctrl: Boolean(ctrl),
      borderPart: hit.borderPart,
      borderOffset: hit.borderOffset,
    }, hit.node)

    bubbleHandler(hit.path, 'onMouseDown', ctx, downEvent)

    if (button === 'left' && !downEvent.isDefaultPrevented) {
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

      let needsRedraw = hadSelection
      if (inputTarget) {
        const nextCursor = positionInputCursor(inputTarget, x, y)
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
    } else if (hadSelection) {
      triggerRedraw()
    }

    return downEvent
  }

  const pointerMove = ({ x = 0, y = 0, shift, alt, ctrl } = {}) => {
    state.pointerApiUsedInKey = true
    const root = state.vdomRoot
    if (!root) return null

    if (!downState) {
      const hit = hitTest(root, x, y)
      if (!hit) return null
      const moveEv = createMouseEvent({
        kind: 'mouse',
        type: 'mousemove',
        x,
        y,
        button: null,
        delta: 0,
        shift: Boolean(shift),
        alt: Boolean(alt),
        ctrl: Boolean(ctrl),
        borderPart: hit.borderPart,
        borderOffset: hit.borderOffset,
      }, hit.node)
      bubbleHandler(hit.path, 'onMouseMove', ctx, moveEv)
      return moveEv
    }

    const curShift = shift ?? downState.shift
    const curAlt = alt ?? downState.alt
    const curCtrl = ctrl ?? downState.ctrl

    if (!downState.dragging) {
      const moved = x !== downState.startX || y !== downState.startY
      if (!moved && downState.hit.node.draggable !== true) return null

      downState.dragging = true
      lastClick = null
      const setDragData = (d) => { downState.dragData = d }
      const dragStartEv = createMouseEvent(
        buildDragPayload('dragstart', downState, x, y, curShift, curAlt, curCtrl, { setDragData }),
        downState.hit.node
      )
      bubbleHandler(downState.hit.path, 'onDragStart', ctx, dragStartEv)

      if (dragStartEv.isDefaultPrevented || downState.hit.node.draggable === true) {
        downState.customDnd = true
      } else if (isSelectable() && downState.button === 'left') {
        const boundary = resolveBoundary(downState.hit.path)
        if (boundary && boundary.boundaryRect.width > 0 && boundary.boundaryRect.height > 0) {
          const mode = selectionModeOverride || (downState.alt ? 'rect' : 'flow')
          const startClamped = clampToRect(downState.startX, downState.startY, boundary.boundaryRect)
          const startPt = toContentPoint(startClamped.x, startClamped.y, boundary.scrollCtx)
          selection = {
            active: true,
            completed: false,
            mode,
            ...boundary,
            start: startPt,
            end: startPt,
            source: downState.source,
          }
        }
      }
    }

    if (downState.customDnd) {
      const hoverHit = hitTest(root, x, y)
      const moveEv = createMouseEvent(
        buildDragPayload('dragmove', downState, x, y, curShift, curAlt, curCtrl, {
          sourceNode: downState.hit.node,
          hoverNode: hoverHit?.node || null,
          hoverTargetId: hoverHit?.node?.id || null,
        }),
        downState.hit.node
      )
      bubbleHandler(downState.hit.path, 'onDragMove', ctx, moveEv)

      if (hoverHit) {
        const overEv = createMouseEvent(
          buildDragPayload('dragover', downState, x, y, curShift, curAlt, curCtrl, {
            sourceNode: downState.hit.node,
            hoverNode: hoverHit.node,
            borderPart: hoverHit.borderPart,
            borderOffset: hoverHit.borderOffset,
          }),
          hoverHit.node
        )
        bubbleHandler(hoverHit.path, 'onDragOver', ctx, overEv)
      }
      triggerRedraw()
      return moveEv
    }

    if (selection && selection.active && !selection.completed) {
      if (selection.scrollCtx?.node && selection.scrollCtx.node.autoScrollOnDrag !== false) {
        const vp = selection.scrollCtx.viewport
        if (vp && vp.height > 0) {
          if (y < vp.y) {
            stepScroll(selection.scrollCtx.node, -Math.min(3, vp.y - y), 'drag')
          } else if (y === vp.y && y < downState.startY) {
            stepScroll(selection.scrollCtx.node, -1, 'drag')
          } else if (y >= vp.y + vp.height) {
            stepScroll(selection.scrollCtx.node, Math.min(3, y - (vp.y + vp.height) + 1), 'drag')
          } else if (y === vp.y + vp.height - 1 && y > downState.startY) {
            stepScroll(selection.scrollCtx.node, 1, 'drag')
          }
        }
      }

      if (selectionModeOverride) selection.mode = selectionModeOverride
      const clampedEnd = clampToRect(x, y, selection.boundaryRect)
      selection.end = toContentPoint(clampedEnd.x, clampedEnd.y, selection.scrollCtx)
      triggerRedraw()
    }

    return null
  }

  const pointerUp = ({ x = 0, y = 0, button = 'left', shift = false, alt = false, ctrl = false } = {}) => {
    state.pointerApiUsedInKey = true
    const root = state.vdomRoot
    if (!root) {
      downState = null
      return null
    }

    const savedDown = downState
    downState = null

    if (savedDown && savedDown.dragging) {
      if (savedDown.customDnd) {
        const dropHit = hitTest(root, x, y)
        if (dropHit) {
          const dropEv = createMouseEvent(
            buildDragPayload('drop', savedDown, x, y, shift, alt, ctrl, {
              sourceNode: savedDown.hit.node,
              borderPart: dropHit.borderPart,
              borderOffset: dropHit.borderOffset,
            }),
            dropHit.node
          )
          bubbleHandler(dropHit.path, 'onDrop', ctx, dropEv)
        }
        const endEv = createMouseEvent(
          buildDragPayload('dragend', savedDown, x, y, shift, alt, ctrl, {
            cancelled: false,
            dropTarget: dropHit?.node || null,
          }),
          savedDown.hit.node
        )
        bubbleHandler(savedDown.hit.path, 'onDragEnd', ctx, endEv)
        triggerRedraw()
        return endEv
      }

      if (selection && selection.active) {
        const clampedEnd = clampToRect(x, y, selection.boundaryRect)
        selection.end = toContentPoint(clampedEnd.x, clampedEnd.y, selection.scrollCtx)
        selection.completed = true
        copySelection({ source: savedDown.source })
        triggerRedraw()
      }
      return null
    }

    const hit = hitTest(root, x, y)
    if (!hit) return null

    const upEv = createMouseEvent({
      kind: 'mouse',
      type: 'mouseup',
      x,
      y,
      button,
      delta: 0,
      shift: Boolean(shift),
      alt: Boolean(alt),
      ctrl: Boolean(ctrl),
      borderPart: hit.borderPart,
      borderOffset: hit.borderOffset,
    }, hit.node)
    bubbleHandler(hit.path, 'onMouseUp', ctx, upEv)

    const sameTarget = savedDown && savedDown.button === button && savedDown.hit.pathKey === hit.pathKey
    if (!sameTarget || upEv.isDefaultPrevented) return upEv

    const common = {
      kind: 'mouse',
      x,
      y,
      button,
      delta: 0,
      shift: Boolean(shift),
      alt: Boolean(alt),
      ctrl: Boolean(ctrl),
      borderPart: hit.borderPart,
      borderOffset: hit.borderOffset,
    }

    if (button === 'left' && savedDown.clickCount === 2) {
      const dblEv = createMouseEvent({ ...common, type: 'dblclick' }, hit.node)
      bubbleHandler(hit.path, 'onDoubleClick', ctx, dblEv)
      let handled = dblEv.isDefaultPrevented
      if (!handled && isSelectable()) {
        const boundary = resolveBoundary(hit.path)
        if (boundary && boundary.boundaryRect.width > 0 && boundary.boundaryRect.height > 0) {
          const bounds = findWordBoundsAt(state.lastGrid, boundary.boundaryRect, x, y, boundary.scrollCtx)
          selection = {
            active: true,
            completed: true,
            mode: 'flow',
            ...boundary,
            ...bounds,
            source: savedDown.source,
          }
          copySelection({ source: savedDown.source })
          triggerRedraw()
          handled = true
        }
      }
      if (!handled) {
        const clickEv = createMouseEvent({ ...common, type: 'click' }, hit.node)
        bubbleHandler(hit.path, 'onClick', ctx, clickEv)
      }
      return dblEv
    }

    if (button === 'left' && savedDown.clickCount === 3) {
      const tplEv = createMouseEvent({ ...common, type: 'tripleclick' }, hit.node)
      bubbleHandler(hit.path, 'onTripleClick', ctx, tplEv)
      let handled = tplEv.isDefaultPrevented
      if (!handled && isSelectable()) {
        const boundary = resolveBoundary(hit.path)
        if (boundary && boundary.boundaryRect.width > 0 && boundary.boundaryRect.height > 0) {
          const bounds = findLogicalLineBoundsAt(state.lastRenderMap, boundary.boundaryRect, x, y, boundary.scrollCtx)
          selection = {
            active: true,
            completed: true,
            mode: 'flow',
            ...boundary,
            ...bounds,
            source: savedDown.source,
          }
          copySelection({ source: savedDown.source })
          triggerRedraw()
          handled = true
        }
      }
      if (!handled) {
        const clickEv = createMouseEvent({ ...common, type: 'click' }, hit.node)
        bubbleHandler(hit.path, 'onClick', ctx, clickEv)
      }
      return tplEv
    }

    const clickEv = createMouseEvent({ ...common, type: 'click' }, hit.node)
    bubbleHandler(hit.path, 'onClick', ctx, clickEv)
    return clickEv
  }

  const cancelPointer = () => {
    state.pointerApiUsedInKey = true
    const savedDown = downState
    downState = null
    let changed = false

    if (savedDown && savedDown.dragging && savedDown.customDnd) {
      const endEv = createMouseEvent(
        buildDragPayload('dragend', savedDown, savedDown.startX, savedDown.startY, savedDown.shift, savedDown.alt, savedDown.ctrl, {
          cancelled: true,
          dropTarget: null,
        }),
        savedDown.hit.node
      )
      bubbleHandler(savedDown.hit.path, 'onDragEnd', ctx, endEv)
      changed = true
    }
    if (selection && !selection.completed) {
      selection = null
      changed = true
    }
    if (changed) triggerRedraw()
  }

  const setSelectionMode = (mode) => {
    state.pointerApiUsedInKey = true
    selectionModeOverride = mode === 'rect' ? 'rect' : (mode === 'flow' ? 'flow' : null)
    if (selection && selection.active && !selection.completed && selectionModeOverride) {
      selection.mode = selectionModeOverride
      triggerRedraw()
    }
  }

  const getSelectionMode = () => selectionModeOverride || selection?.mode || 'flow'

  const selectNode = (nodeOrId, opts = {}) => {
    state.pointerApiUsedInKey = true
    const node = typeof nodeOrId === 'string' ? ctx.elementById(nodeOrId) : nodeOrId
    if (!node || !node.box) return null

    const box = node.box
    const baseRect = node.type === 'border'
      ? {
        x: box.x + 1,
        y: box.y + 1,
        width: Math.max(0, box.width - 2),
        height: Math.max(0, box.height - 2),
      }
      : { x: box.x, y: box.y, width: box.width, height: box.height }
    const clip = getActiveClip(node)
    const boundaryRect = clip ? intersectRect(baseRect, clip) : baseRect
    if (boundaryRect.width <= 0 || boundaryRect.height <= 0) return null

    const scrollCtx = node.type === 'scroll'
      ? { node, viewport: clip || box, isHorizontal: (node.direction || 'vertical') === 'horizontal' }
      : null

    const startY = toContentY(boundaryRect.y, scrollCtx)
    const visibleEndY = toContentY(boundaryRect.y + boundaryRect.height - 1, scrollCtx)
    const endY = node.type === 'scroll' && node.contentSize?.height
      ? Math.max(visibleEndY, node.contentSize.height - 1)
      : visibleEndY

    selection = {
      active: true,
      completed: true,
      mode: 'flow',
      boundaryNode: node,
      boundaryRect,
      scrollCtx,
      start: { x: boundaryRect.x, y: startY },
      end: { x: boundaryRect.x + boundaryRect.width - 1, y: endY },
      source: opts.source || 'programmatic',
    }

    const meta = opts.copy !== false ? copySelection({ modeOverride: 'node', source: opts.source || 'programmatic' }) : null
    triggerRedraw()
    return meta
  }

  const setVirtualCursor = (opts = {}) => {
    state.pointerApiUsedInKey = true
    if (opts.visible !== undefined) virtualCursor.visible = Boolean(opts.visible)
    if (opts.style !== undefined) virtualCursor.style = opts.style
    if (opts.clampToFocus !== undefined) virtualCursor.clampToFocus = Boolean(opts.clampToFocus)

    const bounds = screenBounds()
    if (opts.x === undefined && opts.y === undefined && !virtualCursor.initialized && virtualCursor.visible) {
      const focused = state.focusedId ? ctx.elementById(state.focusedId) : null
      if (focused && focused.box) {
        const inset = focused.type === 'border' ? 1 : 0
        virtualCursor.x = focused.box.x + inset
        virtualCursor.y = focused.box.y + inset
      }
    }
    if (opts.x !== undefined) virtualCursor.x = opts.x
    if (opts.y !== undefined) virtualCursor.y = opts.y

    virtualCursor.x = clamp(virtualCursor.x, 0, Math.max(0, bounds.width - 1))
    virtualCursor.y = clamp(virtualCursor.y, 0, Math.max(0, bounds.height - 1))
    virtualCursor.initialized = true
    triggerRedraw()
  }

  const moveVirtualCursor = (dx = 0, dy = 0, opts = {}) => {
    state.pointerApiUsedInKey = true
    const bounds = opts.bounds ||
      (selection && !selection.completed ? selection.boundaryRect : null) ||
      screenBounds()

    const nextX = clamp(virtualCursor.x + dx, bounds.x, bounds.x + Math.max(0, bounds.width - 1))
    const nextY = clamp(virtualCursor.y + dy, bounds.y, bounds.y + Math.max(0, bounds.height - 1))
    virtualCursor.x = nextX
    virtualCursor.y = nextY
    virtualCursor.initialized = true

    if (downState) {
      pointerMove({
        x: nextX,
        y: nextY,
        shift: opts.shift,
        alt: opts.alt,
        ctrl: opts.ctrl,
      })
    } else {
      triggerRedraw()
    }
  }

  const getVirtualCursor = () => ({
    visible: virtualCursor.visible,
    x: virtualCursor.x,
    y: virtualCursor.y,
  })

  const handleMousePayload = (mousePayload) => {
    const root = state.vdomRoot
    if (!root) return null

    if (mousePayload.type === 'mousedown') {
      return pointerDown({ ...mousePayload, source: 'mouse' })
    }
    if (mousePayload.type === 'mousemove') {
      return pointerMove(mousePayload)
    }
    if (mousePayload.type === 'mouseup') {
      return pointerUp(mousePayload)
    }
    if (mousePayload.type === 'wheel') {
      const hit = hitTest(root, mousePayload.x, mousePayload.y)
      if (!hit) return null
      const event = createMouseEvent({
        ...mousePayload,
        borderPart: hit.borderPart,
        borderOffset: hit.borderOffset,
      }, hit.node)
      bubbleHandler(hit.path, 'onWheel', ctx, event)
      if (!event.isDefaultPrevented) {
        const scrollNode = findScrollTarget(hit.path, mousePayload.axis || 'vertical')
        if (scrollNode) {
          const step = scrollNode.wheelStep !== undefined ? Number(scrollNode.wheelStep) : 3
          stepScroll(scrollNode, mousePayload.delta * step, 'wheel')
        }
      }
      return event
    }
    return null
  }

  return {
    handleMousePayload,
    pointerDown,
    pointerMove,
    pointerUp,
    cancelPointer,
    setSelectionMode,
    getSelectionMode,
    selectNode,
    copySelection,
    clearSelection,
    clearCompletedSelectionOnKey,
    getSelection,
    setVirtualCursor,
    moveVirtualCursor,
    getVirtualCursor,
    get activeSelection() { return selection },
    get virtualCursorState() { return virtualCursor },
  }
}

module.exports = {
  pointerFactory,
  PointerController: pointerFactory(Date.now),
}
