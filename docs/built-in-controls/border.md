# border (Decorative Box Outlines)

Paints decorative border frames around content boxes, automatically reserving border cell space and shifting child coordinates inward.

---

## Example Usage

```yaml
type: border
borderStyle: rounded # 'single', 'double', or 'rounded'
borderFg: '#7aa2f7'
borderBg: '#1a1b26'
width: 40
height: 10
inner:
  - type: text
    text: 'Content inside border panel'
```

---

## Intrinsic Properties

* **`borderStyle`**: `'single'` | `'double'` | `'rounded'` (default: `'single'`).
* **`borderFg`** / **`borderBg`**: `Color`.
* **`tl`**, **`tr`**, **`bl`**, **`br`**, **`tc`**, **`bc`**, **`lc`**, **`rc`**: Optional character overrides; explicit `''` or `null` skips painting that slot so underlying cells stay visible.
* **`tlStyle`**, **`trStyle`**, **`blStyle`**, **`brStyle`**, **`tcStyle`**, **`bcStyle`**, **`lcStyle`**, **`rcStyle`**: Optional per-part style objects compiled via `compileAnsiStyle`.
* **`clip`**: `boolean` — Clips child content inside the border frame when `true`.
* **`selectionBoundary`**: `boolean` — `border` nodes default to clamping text selection to their interior box; set `false` to opt out.
* Same intrinsic properties as `layout` (`padding`, `bg`, `inner`).

Mouse/drag events landing on the border perimeter include `ev.borderPart` (`'tl'`, `'tr'`, `'bl'`, `'br'`, `'top'`, `'bottom'`, `'left'`, `'right'`) and `ev.borderOffset`.

---

## Parent-Dependent Child Layout Properties

* Same parent-dependent layout properties as `layout` (`width`, `height`, `margin`, `align`).

---

## Supported Events

* **Keyboard Input:** `onKeyPreview`, `onKey`, `onKeyBubble`
* **Focus Lifecycle:** `onFocus`, `onBlur`
* **Control Lifecycle:** `onMeasure`, `onLayout`, `onRender`
