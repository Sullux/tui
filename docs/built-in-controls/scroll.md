# scroll (Scrolling Viewport)

Renders a virtual clipping viewport for inner content, using a single unified `scroll` offset to clip overflow cleanly to visible screen boundaries. Supports automatic state preservation across redraws (when given an `id`) and layout-driven `ensureVisible` tracking.

---

## Example Usage

```yaml
type: scroll
id: chatScroll
direction: v # Orientation: 'vertical' or 'horizontal'
scroll: '@handlers:getScroll' # Return Infinity to pin to bottom, or undefined to keep current offset
ensureVisible: '@handlers:getSelectedMessageId' # Optional target ID to keep inside viewport
scrollPadding: 1
width: fill
height: fill
inner:
  - type: layout
    inner:
      - type: text
        id: msg-1
        text: 'Long scrollable content line 1'
      - type: text
        id: msg-2
        text: 'Long scrollable content line 2'
```

---

## Intrinsic Properties

* **`id`**: `string` — When specified, `ControlCompiler` automatically preserves `effectiveScroll` across redraws whenever `scroll` is `undefined`. This allows apps to transition seamlessly from `scroll: Infinity` (pinned to bottom) to `scroll: undefined` without resetting to `0`.
* **`direction`**: `Orientation` (default: `'vertical'`). Accepts `'vertical'` (`'v'`) or `'horizontal'` (`'h'`). Standardized via `parseOrientation`.
* **`scroll`**: `number` — Discrete cell scroll position along the primary flow axis. Automatically clamped to `[0, maxScroll]`.
  * Setting `scroll: Infinity` (or a large value) pins the scroll view to the end (`maxScroll`) and takes precedence over `ensureVisible`.
  * Leaving `scroll` as `undefined` preserves the previous frame's `effectiveScroll` (when `id` is set) and allows `ensureVisible` to nudge the viewport only when needed.
* **`ensureVisible`**: `string | number | object | function | boolean` — Automatically adjusts `effectiveScroll` by the minimum amount needed to keep the target descendant visible inside the viewport (using exact measured/wrapped layout coordinates):
  * **`string`**: Matches any visible descendant node with `node.id === ensureVisible` (including grandchildren nested inside inner `layout` containers).
  * **`number`**: Matches the direct child at `children[ensureVisible]`.
  * **`object`**: Matches `{ id }`, `{ tag }`, `{ match: (node) => boolean }`, or a direct node reference.
  * **`false`**: Disables `ensureVisible` matching even if a descendant sets `ensureVisible: true`.
  * **`undefined`** (default): Searches visible descendants for `ensureVisible: true` or `scrollIntoView: true`.
  * *Oversized targets:* If the target is larger than the viewport, `scroll` aligns the target's start (top/left) edge with the viewport start so headers remain visible.
* **`scrollPadding`**: `number` (default: `0`) — Minimum cells of margin kept between an `ensureVisible` target and the viewport edge.
* **`wheelStep`**: `number` (default: `3`) — Cells scrolled per mouse-wheel tick. When `scroll` is `Infinity`, wheeling up automatically unpins the viewport until wheeled back down to `maxScroll` or `scroll` transitions back to `Infinity`.
* **`autoScrollOnDrag`**: `boolean` (default `true`) — Automatically scrolls the viewport when dragging a selection past the top or bottom edge, anchoring selection endpoints in content coordinates.
* **`selectionBoundary`**: `boolean` — `scroll` nodes act as a text selection boundary by default; set `false` to opt out.
* **`padding`**: `Margin` (inner padding space inside viewport bounds).
* **`bg`**: `Color` (background color fill).
* **`inner`**: `array` | `object` (nested child controls).

---

## Runtime Metadata Properties Attached to Node

During the layout phase (`onLayout`), `scroll` automatically calculates and attaches metadata onto `node` for application controllers and scrollbar indicators:

* **`node.contentSize`**: `{ width, height }` — Total unconstrained dimensions of the inner content.
* **`node.maxScroll`**: `number` — Maximum valid scroll offset (`Math.max(0, contentLength - viewportSize)`).
* **`node.effectiveScroll`**: `number` — The final clamped (and `ensureVisible`-adjusted) scroll value applied during rendering.

---

## Parent-Dependent Child Layout Properties

* **`width` / `height`**: `Size` (Primary sizing defaults to `'content'`, non-primary defaults to `'fill'`).
* **`margin`**: `Margin`

---

## Supported Events

* **Keyboard Input:** `onKeyPreview`, `onKey`, `onKeyBubble`
* **Mouse Input:** `onMouseDown`, `onMouseUp`, `onClick`, `onWheel`, `onMouseMove`
* **Focus Lifecycle:** `onFocus`, `onBlur`
* **Control Lifecycle:** `onMeasure`, `onLayout`, `onRender`
* **Viewport Events:** `onScroll(ctx, { scroll, effectiveScroll, maxScroll, contentSize })` — Fired during layout whenever `effectiveScroll` changes from the previous frame (or immediately with `source: 'wheel'` on mouse wheel).
