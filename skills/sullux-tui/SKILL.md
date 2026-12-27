---
name: sullux-tui
description: Build terminal user interfaces (TUIs) using @sullux/tui declarative YAML views, JavaScript controllers, built-in controls (layout, canvas, scroll, stack, wrap, text, rich, input, caret, border, image), and keyboard/focus routing. Use when creating, debugging, or modifying @sullux/tui apps, YAML layouts, custom controls, or TUI event handlers.
---

# @sullux/tui

Declarative, functional terminal UI framework separating **logic-free YAML views** from **pure JS controllers**, with double-buffered ANSI rendering and alternate-screen TTY management.

---

## 1. Bootstrapping & App API

```js
const path = require('node:path')
const { Tui } = require('@sullux/tui')

const app = Tui({
  view: path.join(__dirname, 'view.yaml'), // YAML filepath or plain JS object tree
  modules: { handlers },                  // optional virtual modules for '@handlers:exportName'
  state: { focusedId: 'chatInput' },      // optional initial state
  truecolor: true,                        // 24-bit RGB output (default true; degrades safely)
  mouse: true,                            // SGR mouse & wheel tracking (default true)
  selectable: true,                       // panel-aware drag/multi-click selection & copy (default true)
  mouseDrag: true,                        // SGR button-motion \x1b[?1002h (default true when selectable/mouse)
  multiClickMs: 400,                      // double/triple-click threshold ms (default 400)
  clearSelectionOnKey: true,              // clear completed selection on unhandled key (default true)
  onCopy: (ctx, meta) => {},              // hook fired after clipboard copy ({ text, chars, lines, mode, rect, source })
  autoFocus: true,                        // auto-focus first focusable node (default true)
  stdin: process.stdin,                   // optional stream overrides (e.g. testing)
  stdout: process.stdout,
})

app.onExit((err) => { /* optional teardown hook */ })
app.start()
```

* **`app.start()`**: Enters alternate screen buffer, hides hardware cursor, enables raw mode, bracketed paste, Kitty/CSI-u keyboard protocols, and SGR mouse tracking (when `mouse !== false`), auto-focuses first focusable element (unless `autoFocus: false` or `state.focusedId` is set), and draws initial frame.
* **`app.stop(err)`**: Restores main screen buffer/cursor, cleans up listeners, and calls `onExit` callbacks. Automatically wired to `SIGINT`/`SIGTERM`.
* **`app.redraw()`**: Microtask-coalesced (`setImmediate`) redraw. Always call `ctx.triggerRedraw()` (or `app.redraw()`) after mutating state in handlers.
* **Properties**: `app.ctx`, `app.compiler`, `app.loader`.

---

## 2. YAML Markup, Sigils & Data Types

Views use zero-hoisting lexical scoping: `templates`, `classes`, and variables live strictly on the node where defined and resolve upward through `node.parent`.

### Special Node Properties
* **`type`**: Looks up `:templates.<name>` upward; falls back to built-in controls (`layout`, `scroll`, `text`, etc.).
* **`class`**: String or array (`class: [card, selected]`); looks up `:classes.<name>` upward and deep-merges left-to-right.
* **`templates` / `classes`**: Local dictionaries of reusable node templates or style/prop bags.
* **`isVisible`**: Boolean (or `@fn`). `false` collapses layout bounds to `0` and skips rendering.
* **`id` / `tags` / `order` / `focusable` / `disabled`**: Identity, tag array, focus sort weight, focusability (`focusable: true` / `canFocus: true`), and recursive subtree disabling (`disabled: true` / `enabled: false`).

### Sigils & Imports
* **`@module:export` (JS Interception)**: Resolves relative file paths (`'@./handlers.js:fn'`) or registered virtual modules (`'@handlers:fn'`).
  * **Static/computed props** (`text`, `inner`, `bg`, `isVisible`, `scroll`, `ensureVisible`, `disabled`, etc.): evaluated on every redraw compile pass with `(scopedCtx)` and flattened if returning arrays.
  * **Callbacks** (any `on*` prop such as `onKey`, `onKeyPreview`, `onKeyBubble`, `onChange`, `onSubmit`, `onScroll`, `onFocus`, `onBlur`, plus `format`): preserved as functions and invoked at runtime as `fn(ctx, payload)`.
* **`$module:export` (Parameterized Invocation)**: Key is `'$handlers:makeItems'` (file paths or virtual `modules` aliases), value is `args` (resolved YAML object). Invokes `export(ctx, args)` on redraw.
* **`:path.to.value` (Lexical Walk-Up)**: Resolves nested properties up `node.parent` (e.g. `fg: ':theme.accent'`, `classes: { selected: ':classes.indigo' }`).
* **YAML Imports & Splatting**:
  * In `templates`/`classes`: `'@./theme.yaml': '*'` splats all exports; `'@./theme.yaml': [panel, { btn: myBtn }]` imports selectively; `ui: '@./ui.yaml'` namespaces.
  * Inline node: `type: '@./parts.yaml:header'`.
  * In `inner` arrays: `'- "@./header.yaml"'` embeds; `'- "@./items.yaml": "*"'` spreads array fragments.

### Types & Shorthands
* **Measure**: integer cells (`10`), percentage (`'50%'`), `'fill'`, `'content'`, or fallback array (`['100%', 10]`).
* **Size**: `Measure` (both axes), `[w, h]`, or `{ width, height }` / `{ w, h }`.
* **Margin / Padding**: `Measure` (all 4), `[x, y]`, `[l, t, r, b]`, or `{ left, top, right, bottom }` / `{ h, v }`. Adjacent sibling layout margins collapse to the larger margin.
* **Alignment**: `halign` (`'left'|'l'`, `'right'|'r'`, `'center'|'c'`, `'stretch'|'s'`), `valign` (`'top'|'t'`, `'bottom'|'b'`, `'middle'|'m'`, `'stretch'|'s'`).
* **Orientation**: `'vertical'|'v'` or `'horizontal'|'h'`.
* **Color**: hex `'#7aa2f7'`, ANSI 4-bit (`'black'`..`'white'`, `'default'`, `'brightBlack'`/`'gray'`/`'grey'`..`'brightWhite'`), ANSI 8-bit (`'color0'`..`'color255'`), 32-bit ARGB int, or preference fallback chain `['#7aa2f7', 'blue']`.

---

## 3. Built-In Controls Reference

All controls inherit styling (`fg`, `bg`, `bold`, `dim`, `italic`, `underline`, `invert`), `margin`, `clip` (`clip: true` on containers), `isVisible`, `id`, `tags`, `focusable`, `disabled`, `order`, and lifecycle/key/mouse/focus events.

### Container Controls
* **`layout`**: Sequential flex container.
  * Props: `direction` (`'vertical'` default), `padding`, `bg`, `inner`.
  * Child sizing: primary axis defaults to `'content'` except **last child defaults to `'fill'`**; cross axis defaults to `'fill'`.
* **`stack`**: Same as `layout` (`direction` default `'vertical'`, `padding`, `bg`, `inner`), except primary and cross axes default to `'content'`.
* **`canvas`**: Absolute positioning container (`padding`, `bg`, `inner`). Children use `x`, `y`, `width`, `height` relative to parent inner box.
* **`wrap`**: Wrapping flow container (`direction`: `'horizontal'` default wraps rows downward; `'vertical'` wraps columns rightward), `padding`, `bg`, `inner`.
* **`border`**: Frame box (`borderStyle`: `'single'` | `'double'` | `'rounded'`, `borderFg`, `borderBg`, `tl`/`tr`/`bl`/`br`/`tc`/`bc`/`lc`/`rc` — pass `''`/`null` for transparent slots — plus `tlStyle`..`rcStyle`, `clip: boolean`, `selectionBoundary: boolean`, `padding`, `bg`, `inner`) that automatically insets child coordinates by 1 cell on each side. Hit-testing attaches `ev.borderPart` & `ev.borderOffset`.
* **`scroll`**: Clipped viewport with automatic scroll clamping and redraw persistence.
  * **`id`**: When set, `ControlCompiler` preserves `effectiveScroll` across redraws whenever `scroll` is `undefined` (enables seamless unpinning from `Infinity`).
  * **`direction`**: `'vertical'` (`'v'`, default) | `'horizontal'` (`'h'`).
  * **`scroll`**: `number | undefined`. Clamped to `[0, maxScroll]`. `Infinity` pins to end and overrides `ensureVisible`. `undefined` preserves previous `effectiveScroll` and lets `ensureVisible` nudge minimally.
  * **`ensureVisible`**: `string` (matches any visible descendant `id`, including nested children) | `number` (direct child index) | `{ id | tag | match }` | `false` (disables) | `undefined` (scans descendants for `ensureVisible: true` or `scrollIntoView: true`). Skips `isVisible: false` and nested `scroll` interiors; aligns oversized targets' start edge to viewport start.
  * **`scrollPadding`**: `number` (default `0`) — minimum margin kept between `ensureVisible` target and viewport edge.
  * **`wheelStep`**: `number` (default `3`) — cells per mouse-wheel tick; wheeling up when `scroll: Infinity` auto-unpins until wheeled back to `maxScroll` or re-pinned.
  * **`autoScrollOnDrag`**: `boolean` (default `true`) — edge auto-scrolling during drag selection in content coordinates.
  * **Node metadata** (available after layout): `node.contentSize` (`{ width, height }`), `node.maxScroll`, `node.effectiveScroll`.
  * **Event**: `onScroll(ctx, { scroll, effectiveScroll, maxScroll, contentSize, source? })` fires when `effectiveScroll` changes.

### Content & Input Controls
* **`text`**: Aligned/wrapped text (`text` / `value`, `ansi: boolean`, `wrap: boolean`, `halign`, `valign`, `bold`, `dim`, `italic`, `underline`, `invert`, `fg`, `bg`). Defaults to `'content'` size; `ansi: true` parses `\x1b[...m` via `parseAnsiSpans` (preserving `wrap: false` and alignment by default; delegating to `rich` when `wrap: true`).
* **`rich`**: Inline flow paragraph (`inner` array of span objects `{ text, fg, bg, bold, dim, italic, underline, invert, ansi, sourceRange, mdWrap }`, strings, and/or inline controls like `border`/`image`; optional `sourceText` & `copyMarkdown`). Set `ansi: true` to parse SGR sequences across child items. Inherits parent `fg`/`bg`/style traits and wraps cleanly without emitting artificial `\n`s on copy.
* **`input`**: Single-line or auto-growing multi-line editor (automatically focusable unless `focusable: false`).
  * **Core**: `id` (required to preserve `value`, `cursor`, `scrollX`, `scrollY` across redraws), `value` / `text`, `cursor` (0-indexed), `placeholder`, `placeholderStyle` (`{ fg, bg, italic, bold, ... }`), `mask` (e.g. `'*'`), `maxLength`, `readOnly` / `disabled`.
  * **Wrapping & Submit**: `multiline` (`false` default), `wrap` (`false` default; pairs with `height: content`), `maxHeight` (cap when auto-growing), `submitMode` (`'enter'` default: `Enter` submits & `Shift/Alt+Enter` inserts `\n`; `'ctrl+enter'`: `Enter` inserts `\n` & `Ctrl+Enter` submits), `clearOnSubmit` (`true` default).
  * **Caret & Formatting**: `caret` (`string | boolean | object`, e.g. `'█'`, `{ mode: 'invert' }`), `unfocusedCaret` (standby caret when blurred), `format` / `onFormat`: `(text, cursor, ctx) => Array<{ text, fg, bg, bold, ... }>`.
  * **Built-in keys**: `left`/`right`, `ctrl|alt+left/right` (word jump), `home`/`ctrl+a`, `end`/`ctrl+e`, `up`/`down` (wrapped/multiline), `backspace`/`delete`, `ctrl+backspace`/`ctrl+w`, `ctrl+delete`/`alt+d`, `ctrl+u`/`ctrl+k`, `ctrl+c` (clears input without exiting), `paste` (preserves newlines without premature submit).
  * **Events**: `onChange(ctx, { value, cursor, prevValue })`, `onSubmit(ctx, { value })`.
* **`caret`**: Cursor control used standalone or inside `input.caret` (`mode`: `'invert'` | `'block'` | `'bar'` | `'underline'`, `char`, `width`, `height`, `fg`, `bg`, `bold`, `italic`, `underline`, `invert`, `isVisible`).
* **`image`**: Kitty Graphics (`\x1b_G`) raster & inline SVG renderer (`src` / `file` filepath or inline `<svg>...</svg>` via `text`/`src`, `scale` / `mode`: `'fit'` | `'stretch'` | `'zoom'` | `'none'`, `bg`). Missing/unloaded assets render fallback placeholder.

---

## 4. Context (`ctx`), Focus & Keyboard Events

### `ctx` API
* **Element lookup**: `ctx.elementById(id)`, `ctx.elementsTagged(tag)`, `ctx.elementsMatching(fn)`, `ctx.element` / `ctx._`, `ctx.parent`.
* **Focus**: `ctx.focusedId`, `ctx.setFocus(id)` (triggers `onBlur`/`onFocus` + redraw), `ctx.focusNext()`, `ctx.focusPrev()`.
* **Geometry**: `ctx.measureInnerWidth(node = ctx.element)`, `ctx.measureInnerHeight(node = ctx.element)`, `ctx.getPadding(node)`, `ctx.getMargin(node)`.
* **Redraw**: `ctx.triggerRedraw()`.
* **Text & Types**: `ctx.breakAfterChar(text, maxLen)`, `ctx.visualWidth(text)`, `ctx.isWideChar(ch)`, `ctx.sanitizeText(text)`, `ctx.parseMeasure`, `ctx.parseSize`, `ctx.parseMargin`, `ctx.parsePoint`, `ctx.parseBounds`, `ctx.parseOrientation`, `ctx.parseHAlign`, `ctx.parseVAlign`, `ctx.parseColor`.

### Focus, Keyboard & Mouse Pipeline
* **Focus order**: Lexicographical sort of ancestor `order` paths (`[parentOrder, childOrder]`). `node.hasFocus` is `true` on focused node; `node.containsFocus` is `true` on focused node and all ancestors (great for `[ ':bg', ':containsFocus', 'blue' ]`).
* **Keyboard three-phase dispatch**: `onKeyPreview` (root -> target capture) -> `onKey` (focused target) -> `onKeyBubble` (target -> root bubble).
* **Keyboard event payload**: `{ key, char, ctrl, alt, shift, sequence, targetId, stopPropagation(), preventDefault() }`. Bracketed pastes arrive as `key === 'paste'` with `event.text`.
* **Exit keys**: Unhandled `ctrl+c` and `ctrl+q` stop the `Tui` app; calling `event.preventDefault()` or `event.stopPropagation()` cancels exit.
* **Mouse, multi-click, DnD & wheel dispatch**: SGR sequences hit-test `vdomRoot` front-to-back (respecting `isVisible`, `disabled`, and `clip`, plus `borderPart`/`borderOffset` on `border` edges) and bubble `onMouseDown`, `onMouseUp`, `onClick`, `onDoubleClick` (word select fallback), `onTripleClick` (unwrapped paragraph select fallback), `onDragStart`/`onDragMove`/`onDragOver`/`onDrop`/`onDragEnd` (call `ev.preventDefault()` or `draggable: true` for custom DnD; otherwise panel-bounded text selection runs, `Alt+drag` for rect mode), `onWheel`, and `onMouseMove`. Copies emit OSC 52 + optional `onCopy(ctx, meta)`.
* **Programmatic pointer & virtual cursor (`ctx`)**: `setVirtualCursor`, `moveVirtualCursor`, `getVirtualCursor`, `pointerDown`, `pointerMove`, `pointerUp`, `cancelPointer`, `setSelectionMode('flow'|'rect')`, `getSelectionMode`, `selectNode`, `copySelection`, `clearSelection`, `getSelection`.

---

## 5. Custom Controls & Best Practices

* **Custom controls**: Provide `{ onMeasure(node, constraints, ctx), onLayout(node, innerBox, ctx), onRender(node, grid, ctx) }` on a node or register via `ControlCompiler` custom types. `onMeasure` returns `{ width, height }`.
* **Always assign an `id` to stateful `input` and `scroll` controls**: `ControlCompiler` recompiles the view tree each frame and preserves `input` (`value`, `cursor`, `scrollX`, `scrollY`) and `scroll` (`effectiveScroll`) state by `id`.
* **Never estimate wrapped heights in JS for scrolling**: Keep `scroll` pinned with `Infinity` and unpin by returning `undefined` paired with `ensureVisible: selectedId`. `scroll` uses exact laid-out coordinates.
* **Auto-growing chat composer**: Put an `input` with `height: content`, `wrap: true`, `maxHeight: 6` inside a `layout` below a `height: fill` `scroll` pane.
* **Container backgrounds for `rich`/`text`**: Set `bg` on the enclosing `layout`/`border` rather than only on text spans so multi-line blocks paint solid rectangular backgrounds.
