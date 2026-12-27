# The Tui Application Engine

The `Tui` factory provides a production-grade container that encapsulates TTY stream setup, alternate screen buffer isolation, raw keyboard listener loops, double-buffered screen rendering, and process exit traps.

---

## Initialization Options

Pass configuration options to the `Tui(options)` factory:

* **`view`** (`string` | `object`): The primary layout view structure. Can be a filepath referencing a YAML layout file or a pre-parsed JavaScript object tree.
* **`state`** (`object`): Optional initial application state (such as `focusedId`).
* **`modules`** (`object`): Registered dictionary of in-memory virtual JavaScript modules to enable dependency injection without file I/O.
* **`truecolor`** (`boolean`): Enables 24-bit Truecolor RGB escape output (defaults to `true`). Low-capability terminals automatically degrade to standard ANSI colors.
* **`mouse`** (`boolean`): Enables SGR mouse tracking (`\x1b[?1000h\x1b[?1006h`) on `start()` and restores on exit (defaults to `true`).
* **`selectable`** (`boolean`): Enables built-in panel-aware text selection and copy (defaults to `true`).
* **`mouseDrag`** (`boolean`): Controls SGR button-motion tracking (`\x1b[?1002h`). Enabled by default when `mouse !== false` and `selectable !== false`; set `mouseDrag: false` to disable.
* **`multiClickMs`** (`number`): Maximum interval in ms for double/triple-click detection (defaults to `400`).
* **`selectionStyle`** (`object`): Custom style object for selection highlights (defaults to `\x1b[7m` invert).
* **`clearSelectionOnKey`** (`boolean`): Clears a completed selection on the next unhandled key event (defaults to `true`).
* **`osc52`** (`boolean`): Emits OSC 52 clipboard escape sequences on copy (defaults to `true`).
* **`clipboardFallback`** (`boolean`): Spawns OS clipboard helper (`pbcopy`/`wl-copy`/`xclip`/`xsel`) when running on a local TTY (defaults to `true` when `stdout === process.stdout && !SSH_TTY`).
* **`copyToClipboard`** (`function`): Custom `(text, meta) => void` clipboard handler overriding OSC 52 and OS fallback.
* **`onCopy`** (`function`): Callback `(ctx, meta) => void` fired whenever a selection is copied.
* **`autoFocus`** (`boolean`): Automatically focuses the first focusable element on `start()` unless `state.focusedId` is set (defaults to `true`).
* **`stdin`** (`Readable`): Standard input TTY stream (defaults to `process.stdin`).
* **`stdout`** (`Writable`): Standard output TTY stream (defaults to `process.stdout`).

---

## Instance APIs

An initialized `app` instance exposes the following methods and properties:

* **`app.start()`**: Enters the terminal's Alternate Screen Buffer (`\x1b[?1049h`), hides the hardware cursor (`\x1b[?25l`), enables raw mode stdin, bracketed paste, enhanced keyboard protocols, and SGR mouse tracking (unless `mouse: false`), focuses the first focusable element, and performs the initial double-buffered redraw.
* **`app.stop(err)`**: Restores the main terminal screen buffer (`\x1b[?1049l`), restores the hardware cursor (`\x1b[?25h`), cleanly releases stdin/stdout listeners, and invokes registered exit callbacks.
* **`app.redraw()`**: Microtask-batched rendering queue scheduler. Rapid consecutive requests are coalesced into a single `setImmediate` microtask context.
* **`app.onExit(callback)`**: Registers an exit listener `callback(err)` triggered during teardown.
* **`app.ctx`**: Accesses the active transactional `ctx` context layer.
* **`app.compiler`**: Accesses the underlying `ControlCompiler` instance.
* **`app.loader`**: Accesses the underlying YAML/dependency recursive `Loader` instance.

---

## Virtual Module Registration & Dependency Injection

To keep views decoupled and testable, register in-memory virtual JavaScript objects under alias names during initialization:

```javascript
const app = Tui({
  view: {
    type: 'layout',
    inner: [
      {
        type: 'text',
        text: '@model:getMessage', // Resolves to in-memory model module!
      },
    ],
  },
  modules: {
    model: {
      getMessage: () => 'Hello from virtual module!',
    },
  },
})
```

Virtual modules resolve in-memory via `@alias:exportName` without disk traversal.
