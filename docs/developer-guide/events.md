# Event Lifecycle & Handlers

`@sullux/tui` features a state-reactive event routing engine. Event handlers are bound in YAML markup using the `@` protocol (e.g., `onKey: '@controller.js:handleKey'`) and receive `(ctx, payload)` during execution.

---

## 1. Keyboard Input Events

Keyboard events traverse a three-phase pipeline modelled after standard UI DOM events:

```
          [ 1. Capture Phase ]
           Root ──► Parent ──► Container
                                 │
                                 ▼
          [ 2. Target Phase ]  Target (Focused Element)
                                 │
                                 ▼
          [ 3. Bubble Phase ]  Container ──► Parent ──► Root
```

### Event Properties

When a keyboard event occurs, the `payload` passed to `(ctx, payload)` contains:

* **`key`**: Compare-safe key name (`'up'`, `'down'`, `'enter'`, `'tab'`, `'a'`).
* **`char`**: Printable character string if applicable (`'a'`, `' '`, `null`).
* **`ctrl`** | **`alt`** | **`shift`**: Boolean modifier state flags.
* **`sequence`**: Raw ANSI byte sequence received from standard input.
* **`targetId`**: `id` string of the currently focused element (or root `id`).
* **`stopPropagation()`**: Call to halt further propagation up or down the node tree.
* **`preventDefault()`**: Call to prevent default system focus navigation or key behavior.

### Keyboard Handlers

* **`onKeyPreview(ctx, payload)`**: Evaluated during the **Capture Phase** as key events descend down from the root to the focused target. Ideal for global overlays, modal shortcuts, or intercepting keys before children receive them.
* **`onKey(ctx, payload)`**: Evaluated during the **Target Phase** directly on the node that currently holds active focus.
* **`onKeyBubble(ctx, payload)`**: Evaluated during the **Bubble Phase** as key events ascend back up from the target to the root node. Used for container-level key handlers (such as Vim navigation bindings on main view containers).

---

## 1.5 Mouse, Drag-and-Drop, Selection & Scroll-Wheel Events

When `options.mouse !== false`, SGR mouse events (`\x1b[<Cb;Cx;Cy(M|m)`) are hit-tested against `vdomRoot` in reverse paint order (front-to-back), respecting `isVisible !== false`, `disabled !== true`, and `clip` bounds, then bubbled from the deepest hit `target` upward to root.

### Mouse & Pointer Event Properties

* **`type`**: `'mousedown'` | `'mouseup'` | `'click'` | `'dblclick'` | `'tripleclick'` | `'wheel'` | `'mousemove'`
* **`x`** | **`y`**: 0-indexed terminal cell coordinates.
* **`button`**: `'left'` | `'middle'` | `'right'` | `null`
* **`delta`**: `-1` | `1` | `0` (for `'wheel'` events).
* **`axis`**: `'vertical'` | `'horizontal'` (present on `'wheel'` events).
* **`shift`** | **`alt`** | **`ctrl`**: Boolean modifier flags.
* **`borderPart`** | **`borderOffset`**: When hitting a `border` perimeter, `'tl' | 'tr' | 'bl' | 'br' | 'top' | 'bottom' | 'left' | 'right'` and edge offset.
* **`target`** | **`targetId`**: Hit node reference and `id` (or `null`).
* **`stopPropagation()`** | **`preventDefault()`**: Halts bubbling or cancels default focus/cursor/scroll/selection handling.

### Mouse, Multi-Click & Drag Handlers

* **`onMouseDown(ctx, event)`**: Bubbles on press. Unless `preventDefault()` is called, left `mousedown` focuses the nearest focusable ancestor and positions `input` cursors at `(x, y)`.
* **`onMouseUp(ctx, event)`**: Bubbles on release.
* **`onClick(ctx, event)`**: Bubbles after `mouseup` when `mousedown` and `mouseup` match on the same node without dragging.
* **`onDoubleClick(ctx, event)`**: Bubbles on 2nd click within `multiClickMs`. If not prevented, selects the word at `(x, y)` (panel-bounded) and copies it, suppressing `onClick`.
* **`onTripleClick(ctx, event)`**: Bubbles on 3rd click within `multiClickMs`. If not prevented, selects the unwrapped logical line/paragraph and copies it, suppressing `onClick`.
* **`onWheel(ctx, event)`**: Bubbles on scroll wheel. Unless `preventDefault()` is called, adjusts the nearest `scroll` ancestor's offset by `delta * (node.wheelStep ?? 3)` (clamped to `[0, maxScroll]`), unpinning from `Infinity` when scrolling up and firing `onScroll`.
* **`onMouseMove(ctx, event)`**: Bubbles on motion events when no drag is active.
* **`onDragStart(ctx, event)`**: Bubbles when pointer movement starts a drag. Call `ev.preventDefault()` (or set `draggable: true` on the node) and `ev.setDragData(data)` to claim the drag for custom DnD; otherwise built-in panel-aware text selection activates (`Alt+drag` selects a rectangle).
* **`onDragMove(ctx, event)`** | **`onDragOver(ctx, event)`**: Bubble during custom DnD with `hoverNode` / `dragData`.
* **`onDrop(ctx, event)`** | **`onDragEnd(ctx, event)`**: Bubble on drop/release (`onDragEnd` always fires, including `cancelled: true` on `ctx.cancelPointer()`).
* **`onCopy(ctx, meta)`**: Emitted on `options.onCopy` and root `onCopy` with `{ text, chars, lines, mode, rect, source }`.

### Programmatic Pointer, Virtual Cursor & Selection API (`ctx`)

Applications can drive selection or DnD from custom keybindings using:
* **`ctx.setVirtualCursor(opts)`** / **`ctx.moveVirtualCursor(dx, dy, opts?)`** / **`ctx.getVirtualCursor()`**
* **`ctx.pointerDown(opts)`** / **`ctx.pointerMove(opts)`** / **`ctx.pointerUp(opts)`** / **`ctx.cancelPointer()`**
* **`ctx.setSelectionMode('flow' | 'rect')`** / **`ctx.getSelectionMode()`**
* **`ctx.selectNode(nodeOrId, opts?)`** / **`ctx.copySelection()`** / **`ctx.clearSelection()`** / **`ctx.getSelection()`**

---

## 2. Focus Lifecycle Events

* **`onFocus(ctx, { targetId })`**: Triggered when the element gains active input focus via `ctx.setFocus(id)`, `ctx.focusNext()`, or `ctx.focusPrev()`.
* **`onBlur(ctx, { targetId })`**: Triggered when active focus transitions away from the element to another control.

---

## 3. Control Lifecycle Overrides

Developers can override a control's internal layout solver or rendering painter by binding custom lifecycle handlers:

* **`onMeasure(node, constraints)`**: Invoked during the sizing pass to compute content measurements. Must return `{ width, height }`.
* **`onLayout(node, innerBox)`**: Invoked during layout positioning to compute child boxes.
* **`onRender(node, grid)`**: Invoked during frame rasterization to paint characters and ANSI colors directly onto the screen grid.
