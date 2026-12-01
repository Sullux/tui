---
name: sullux-tui
description: Build terminal user interfaces (TUIs) using @sullux/tui declarative YAML views, JavaScript controllers, built-in controls (layout, scroll, input, caret, rich, border, image), and keyboard/focus routing. Use when creating, debugging, or modifying @sullux/tui apps, YAML layouts, custom controls, or TUI event handlers.
---

# @sullux/tui Skill

`@sullux/tui` is a declarative, functional terminal UI framework built around YAML view trees, pure layout solvers, double-buffered ANSI rendering, and reactive JavaScript controllers.

## Reference Documentation

Detailed API specs and control property tables live in `references/docs/` (start with `references/docs/SUMMARY.md`). If `references/docs/` is not present in the workspace, check `node_modules/@sullux/tui/docs/`.

* **Engine & Bindings**: `references/docs/developer-guide/tui-application-engine.md`, `references/docs/developer-guide/context-and-js-bindings.md`, `references/docs/developer-guide/markup-reference.md`
* **Events & Focus**: `references/docs/developer-guide/events.md`, `references/docs/developer-guide/focus-and-navigation.md`, `references/docs/developer-guide/keyboard-engine.md`
* **Controls**: `references/docs/built-in-controls/README.md`

---

## 1. Bootstrapping an App

```js
const path = require('node:path')
const { Tui } = require('@sullux/tui')

const app = Tui({
  view: path.join(__dirname, 'view.yaml'), // file path or plain JS object
  modules: { handlers },                  // virtual modules referenced via '@handlers:exportName'
  state: { focusedId: 'chatInput' },      // optional initial state
  truecolor: true,                        // default true
  autoFocus: true,                        // set false to skip auto-focusing first focusable node
})

app.start()
```

* `Tui` enters the alternate screen buffer, enables raw mode, bracketed paste, and CSI-u/Kitty enhanced keyboard protocols, and restores the terminal cleanly on `app.stop()` / `SIGINT` / `SIGTERM`.
* Call `ctx.triggerRedraw()` (or `ctx.redraw()`) after mutating application state inside event handlers.

---

## 2. Declarative YAML & Sigil Resolution

YAML views are logic-free. Dynamic behavior uses three sigils:

* **`@module:export` (JS Interception)**:
  * Resolves relative file paths (`'@./handlers.js:fn'`) or registered virtual modules (`'@handlers:fn'`).
  * **Dynamic properties** (any non-`on*` property except `format`, e.g. `text`, `inner`, `bg`, `isVisible`, `scroll`, `ensureVisible`): evaluated during every redraw with `(scopedCtx)` and flattened if returning arrays.
  * **Event callbacks** (`onKey`, `onKeyPreview`, `onKeyBubble`, `onChange`, `onSubmit`, `onScroll`, `onFocus`, `onBlur`) and `format`: preserved as functions and invoked at runtime with `(ctx, payload)`.
* **`$module:export` (Parameterized Invocation)**:
  * Invokes `export(ctx, args)` where the YAML key's value is passed as `args`.
* **`:path.to.value` (Lexical Walk-Up)**:
  * Walks up `node.parent` to resolve local `templates`, `classes`, or theme variables (e.g. `fg: ':theme.accent'`).
* **Sizing & Colors**:
  * Dimensions accept integer cells, `'50%'`, `'fill'`, `'content'`, or `'auto'`.
  * Colors accept hex (`'#7aa2f7'`), standard names (`'cyan'`), or fallback chains (`['#7aa2f7', 'blue']`).
  * Setting `isVisible: false` collapses layout bounds to `0` and skips rendering.

---

## 3. Built-In Controls Overview

| Control | Purpose & Key Notes | Reference |
|---|---|---|
| `layout` | Vertical/horizontal flex stack (`direction`, `fill`, `content`). | `references/docs/built-in-controls/layout.md` |
| `scroll` | Clipped viewport (`id`, `direction`, `scroll`, `ensureVisible`, `scrollPadding`, `onScroll`). | `references/docs/built-in-controls/scroll.md` |
| `border` | Box outline (`single`, `rounded`, `double`, `borderFg`) with inset padding. | `references/docs/built-in-controls/border.md` |
| `canvas` / `stack` / `wrap` | Absolute `x`/`y`, stacked overlay, and wrapping flow containers. | `references/docs/built-in-controls/README.md` |
| `text` | Aligned/wrapped text (`wrap`, `align`, `valign`). | `references/docs/built-in-controls/text.md` |
| `rich` | Inline styled text spans flowing and wrapping cleanly inside containers. | `references/docs/built-in-controls/rich.md` |
| `input` | Single/multi-line editor (`id`, `wrap`, `maxHeight`, `submitMode`, `clearOnSubmit`, `placeholder`, `format`, `onChange`, `onSubmit`). | `references/docs/built-in-controls/input.md` |
| `caret` | Cursor inside `input` (`invert`, `bar`, `underline`, `block`, or custom control). | `references/docs/built-in-controls/caret.md` |
| `image` | PNG/GIF/JPEG/SVG rendering (`scale: 'fit' \| 'stretch'`, Kitty/Sixel). | `references/docs/built-in-controls/image.md` |

---

## 4. Context (`ctx`), Focus, & Key Dispatch

* **Lookup & Focus**: `ctx.elementById(id)`, `ctx.elementsTagged(tag)`, `ctx.elementsMatching(fn)`, `ctx.setFocus(id)`, `ctx.focusNext()`, `ctx.focusPrev()`, `ctx.focusedId`.
* **Geometry**: `ctx.measureInnerWidth(node)`, `ctx.measureInnerHeight(node)`, `ctx.getPadding(node)`, `ctx.getMargin(node)`.
* **Event Pipeline**: `onKeyPreview` (root -> target capture) -> `onKey` (target) -> `onKeyBubble` (target -> root bubble).
  * Call `event.stopPropagation()` to halt further phases.
  * Unhandled `Ctrl+C` and `Ctrl+Q` exit the process; handled ones (`preventDefault()` / `stopPropagation()`) stay open (e.g. `input` clears text on `Ctrl+C` without exiting).
  * Bracketed pastes arrive as `event.key === 'paste'` with `event.text`.

---

## 5. High-Leverage Patterns & Gotchas

1. **Always give stateful `input` and `scroll` controls an `id`:**
   `ControlCompiler` recompiles the tree on every redraw and uses `ctx.elementById(id)` to carry over `input` (`value`, `cursor`, `scrollX`, `scrollY`) and `scroll` (`effectiveScroll`) state across frames.
2. **Never hand-estimate wrapped heights for scrolling:**
   For sticky-bottom + item navigation, bind `scroll` to `Infinity` when pinned and `undefined` when unpinned, and set `ensureVisible` (a target node ID on `scroll`, or `ensureVisible: true` on the selected card). `scroll` uses exact laid-out wrapped coordinates and preserves the previous `effectiveScroll` on unpinning.
3. **Auto-growing chat inputs:**
   Set `height: content`, `wrap: true`, and `maxHeight: 6` on `input` inside a `layout` above a `height: fill` scroll pane—the input expands dynamically up to `maxHeight` while shrinking the sibling pane.
4. **Parent background inheritance in `rich` / `text`:**
   Set `bg` on the enclosing container (`layout` / `border`) rather than individual spans so padded blocks render as solid backgrounds with no jagged text-cell edges.
5. **Custom controls:**
   Implement `{ onMeasure(node, constraints), onLayout(node, innerBox), onRender(node, grid) }` and register via `ControlCompiler` / `customLayouts` or attach as `control` on a node.
