const test = require('node:test')
const assert = require('node:assert')
const { Readable, Writable } = require('node:stream')
const { Tui, paintNode } = require('../index')
const { ControlCompiler } = require('../lib/control')
const { solveLayout } = require('../lib/layout')

const createMockStdin = () => {
  const s = new Readable({ read() {} })
  s.isTTY = true
  s.setRawMode = () => {}
  return s
}

const createMockStdout = (cols = 40, rows = 12) => {
  const s = new Writable({
    write(chunk, encoding, callback) {
      this.data = (this.data || '') + chunk.toString()
      if (callback) callback()
    },
  })
  s.columns = cols
  s.rows = rows
  return s
}

const waitTick = () => new Promise((resolve) => setImmediate(resolve))

test('Pointer - mouse click vs drag selection, OSC 52, onCopy, and selection persistence', async () => {
  const stdin = createMockStdin()
  const stdout = createMockStdout(30, 6)
  const clicks = []
  const copies = []

  const app = Tui({
    stdin,
    stdout,
    onCopy: (ctx, meta) => copies.push(meta),
    view: {
      id: 'txt',
      type: 'text',
      width: 20,
      height: 2,
      text: 'Hello World!',
      onClick: () => clicks.push('clicked'),
    },
  })

  app.start()
  await waitTick()
  await waitTick()

  // Drag from (0,0) -> (4,0): "Hello"
  stdin.emit('data', '\x1b[<0;1;1M\x1b[<32;5;1M\x1b[<0;5;1m')
  await waitTick()
  await waitTick()

  assert.strictEqual(clicks.length, 0)
  assert.strictEqual(copies.length, 1)
  assert.strictEqual(copies[0].text, 'Hello')
  assert.strictEqual(copies[0].source, 'mouse')
  assert.strictEqual(copies[0].mode, 'flow')

  // Verify OSC 52 was written
  const expectedB64 = Buffer.from('Hello', 'utf8').toString('base64')
  assert.ok(stdout.data.includes(`\x1b]52;c;${expectedB64}\x07`))

  // Verify selection persists until next click
  assert.ok(app.ctx.getSelection()?.active)
  assert.ok(stdout.data.includes('\x1b[7mH'))

  // Single click clears persistent selection and fires onClick
  stdin.emit('data', '\x1b[<0;2;1M\x1b[<0;2;1m')
  await waitTick()
  assert.strictEqual(clicks.length, 1)
  assert.strictEqual(app.ctx.getSelection(), null)

  app.stop()
})

test('Pointer - panel-aware clamping keeps border glyphs and adjacent panes out of selection', async () => {
  const stdin = createMockStdin()
  const stdout = createMockStdout(24, 6)
  const copies = []

  const app = Tui({
    stdin,
    stdout,
    onCopy: (ctx, meta) => copies.push(meta),
    view: {
      type: 'layout',
      direction: 'horizontal',
      width: 24,
      height: 5,
      inner: [
        {
          id: 'leftPane',
          type: 'border',
          width: 12,
          height: 5,
          inner: [{ type: 'text', text: 'Left1\nLeft2', width: 10, height: 2 }],
        },
        {
          id: 'rightPane',
          type: 'border',
          width: 12,
          height: 5,
          inner: [{ type: 'text', text: 'Right1', width: 10, height: 1 }],
        },
      ],
    },
  })

  app.start()
  await waitTick()
  await waitTick()

  // Start inside leftPane interior at (1, 1) (1-indexed 2,2) and drag far outside into rightPane (20, 2)
  stdin.emit('data', '\x1b[<0;2;2M\x1b[<32;21;3M\x1b[<0;21;3m')
  await waitTick()

  assert.strictEqual(copies[0].text, 'Left1\nLeft2')
  assert.ok(!copies[0].text.includes('Right'))
  assert.ok(!copies[0].text.includes('│'))

  app.stop()
})

test('Pointer - double-click selects word and triple-click selects unwrapped logical paragraph', async () => {
  const stdin = createMockStdin()
  const stdout = createMockStdout(20, 6)
  const copies = []
  const clicks = []

  const app = Tui({
    stdin,
    stdout,
    onCopy: (ctx, meta) => copies.push(meta),
    view: {
      type: 'text',
      width: 12,
      height: 4,
      wrap: true,
      text: 'Alpha Beta Gamma\nSecondLine',
      onClick: () => clicks.push('click'),
    },
  })

  app.start()
  await waitTick()
  await waitTick()

  // Click 1 at 'B' of Beta (x=6, y=0 -> 1-indexed 7,1)
  stdin.emit('data', '\x1b[<0;7;1M\x1b[<0;7;1m')
  await waitTick()
  assert.strictEqual(clicks.length, 1)

  // Click 2 (double click) -> selects "Beta", suppresses onClick
  stdin.emit('data', '\x1b[<0;7;1M\x1b[<0;7;1m')
  await waitTick()
  assert.strictEqual(clicks.length, 1)
  assert.strictEqual(copies[0].text, 'Beta')
  assert.ok(app.ctx.getSelection()?.active)

  // Click 3 (triple click) -> selects full unwrapped paragraph "Alpha Beta Gamma"
  stdin.emit('data', '\x1b[<0;7;1M\x1b[<0;7;1m')
  await waitTick()
  assert.strictEqual(clicks.length, 1)
  assert.strictEqual(copies[1].text, 'Alpha Beta Gamma')

  app.stop()
})

test('Pointer - rectangle selection with Alt+drag and ctx.setSelectionMode("rect")', async () => {
  const stdin = createMockStdin()
  const stdout = createMockStdout(20, 5)
  const copies = []

  const app = Tui({
    stdin,
    stdout,
    onCopy: (ctx, meta) => copies.push(meta),
    view: {
      type: 'text',
      width: 15,
      height: 3,
      text: 'AAAA BBBB\nCCCC DDDD\nEEEE FFFF',
    },
  })

  app.start()
  await waitTick()
  await waitTick()

  // Alt+Left down (cb = 0 + 8 = 8) at (0,0) -> drag to (3,1)
  stdin.emit('data', '\x1b[<8;1;1M\x1b[<40;4;2M\x1b[<8;4;2m')
  await waitTick()

  assert.strictEqual(copies[0].mode, 'rect')
  assert.strictEqual(copies[0].text, 'AAAA\nCCCC')

  // Mid-drag toggle via ctx.setSelectionMode('rect')
  app.ctx.pointerDown({ x: 5, y: 0 })
  app.ctx.setSelectionMode('rect')
  app.ctx.pointerMove({ x: 8, y: 2 })
  app.ctx.pointerUp({ x: 8, y: 2 })
  await waitTick()

  assert.strictEqual(copies[1].mode, 'rect')
  assert.strictEqual(copies[1].text, 'BBBB\nDDDD\nFFFF')

  app.stop()
})

test('Pointer - rich sourceText/sourceRange returns exact Markdown and partial span avoids broken markers', async () => {
  const stdin = createMockStdin()
  const stdout = createMockStdout(20, 6)
  const copies = []

  const sourceText = 'Hi **Bold Heading** ok'
  // "Hi " -> [0,3), "**Bold Heading**" -> [3,19), " ok" -> [19,22)
  const app = Tui({
    stdin,
    stdout,
    onCopy: (ctx, meta) => copies.push(meta),
    view: {
      id: 'richDoc',
      type: 'rich',
      width: 12,
      height: 4,
      sourceText,
      inner: [
        { text: 'Hi ', sourceRange: [0, 3] },
        { text: 'Bold Heading', bold: true, sourceRange: [3, 19], mdWrap: ['**', '**'] },
        { text: ' ok', sourceRange: [19, 22] },
      ],
    },
  })

  app.start()
  await waitTick()
  await waitTick()

  // Full span selection across soft wrap
  app.ctx.selectNode('richDoc')
  await waitTick()
  assert.strictEqual(copies[0].text, sourceText)
  assert.strictEqual(app.ctx.getSelection().markdown, sourceText)

  // Partial selection inside "Bold" ("old" at x=4..6, y=0) -> never emits broken "**old"
  app.ctx.pointerDown({ x: 4, y: 0 })
  app.ctx.pointerMove({ x: 6, y: 0 })
  app.ctx.pointerUp({ x: 6, y: 0 })
  await waitTick()
  assert.strictEqual(copies[1].text, '**old**')
  assert.ok(!copies[1].text.startsWith('**old') || copies[1].text.endsWith('**'))

  app.stop()
})

test('Pointer - scroll auto-scrolls on drag edge, extracts off-screen content, and respects autoScrollOnDrag: false', async () => {
  const stdin = createMockStdin()
  const stdout = createMockStdout(20, 5)
  const copies = []

  const makeRows = () => Array.from({ length: 10 }, (_, i) => ({
    type: 'text',
    height: 1,
    text: `Line ${i}`,
  }))

  const app = Tui({
    stdin,
    stdout,
    onCopy: (ctx, meta) => copies.push(meta),
    view: {
      id: 'scrollPane',
      type: 'scroll',
      direction: 'vertical',
      width: 20,
      height: 5,
      inner: [{ type: 'layout', direction: 'vertical', inner: makeRows() }],
    },
  })

  app.start()
  await waitTick()
  await waitTick()

  // Anchor at (0, 0) ("Line 0"), drag past bottom edge (y=5) twice to scroll down
  app.ctx.pointerDown({ x: 0, y: 0 })
  app.ctx.pointerMove({ x: 4, y: 5 })
  await waitTick()
  assert.ok(app.ctx.elementById('scrollPane').effectiveScroll > 0)

  app.ctx.pointerMove({ x: 5, y: 4 })
  app.ctx.pointerUp({ x: 5, y: 4 })
  await waitTick()

  // Extracted copy starts from anchored "Line 0" (even though Line 0 scrolled off-screen!)
  assert.ok(copies[0].text.startsWith('Line 0\nLine 1\n'))
  assert.ok(copies[0].text.includes('Line 5'))

  app.stop()

  // Verify autoScrollOnDrag: false disables edge scrolling
  const stdin2 = createMockStdin()
  const stdout2 = createMockStdout(20, 5)
  const app2 = Tui({
    stdin: stdin2,
    stdout: stdout2,
    view: {
      id: 'noAutoScroll',
      type: 'scroll',
      direction: 'vertical',
      autoScrollOnDrag: false,
      width: 20,
      height: 5,
      inner: [{ type: 'layout', direction: 'vertical', inner: makeRows() }],
    },
  })
  app2.start()
  await waitTick()
  await waitTick()
  app2.ctx.pointerDown({ x: 0, y: 0 })
  app2.ctx.pointerMove({ x: 4, y: 6 })
  await waitTick()
  assert.strictEqual(app2.ctx.elementById('noAutoScroll').effectiveScroll, 0)
  app2.stop()
})

test('Pointer - programmatic virtual cursor, custom DnD events, and clearSelectionOnKey behavior', async () => {
  const stdin = createMockStdin()
  const stdout = createMockStdout(30, 8)
  const dndLog = []
  const copies = []

  const app = Tui({
    stdin,
    stdout,
    onCopy: (ctx, meta) => copies.push(meta),
    view: {
      type: 'canvas',
      width: 30,
      height: 8,
      onKeyPreview: (ctx, ev) => {
        if (ev.key === 'j') {
          ctx.moveVirtualCursor(1, 0)
          ev.preventDefault()
        }
      },
      inner: [
        {
          id: 'dragSrc',
          type: 'text',
          x: 1,
          y: 1,
          width: 8,
          height: 1,
          text: 'DragMe',
          focusable: true,
          onDragStart: (ctx, ev) => {
            ev.preventDefault()
            ev.setDragData({ item: 'card-1' })
            dndLog.push(`start:${ev.startX},${ev.startY}`)
          },
          onDragMove: (ctx, ev) => dndLog.push(`move:${ev.x},${ev.y}:${ev.hoverTargetId}`),
          onDragEnd: (ctx, ev) => dndLog.push(`end:cancelled=${ev.cancelled}:drop=${ev.dropTarget?.id}`),
        },
        {
          id: 'dropZone',
          type: 'text',
          x: 12,
          y: 1,
          width: 10,
          height: 2,
          text: 'DropHere',
          onDragOver: (ctx, ev) => dndLog.push(`over:${ev.dragData.item}`),
          onDrop: (ctx, ev) => dndLog.push(`drop:${ev.dragData.item}`),
        },
        {
          id: 'plainText',
          type: 'text',
          x: 1,
          y: 4,
          width: 15,
          height: 1,
          text: 'KeyboardCopy',
        },
      ],
    },
  })

  app.start()
  await waitTick()
  await waitTick()

  // 1. Custom DnD via virtual cursor + programmatic pointer
  app.ctx.setVirtualCursor({ visible: true, x: 2, y: 1 })
  assert.deepStrictEqual(app.ctx.getVirtualCursor(), { visible: true, x: 2, y: 1 })

  app.ctx.pointerDown({ x: 2, y: 1 })
  app.ctx.moveVirtualCursor(12, 0) // moves to (14, 1) inside dropZone
  app.ctx.pointerUp({ x: 14, y: 1 })
  await waitTick()

  assert.deepStrictEqual(dndLog, [
    'start:2,1',
    'move:14,1:dropZone',
    'over:card-1',
    'drop:card-1',
    'end:cancelled=false:drop=dropZone',
  ])
  assert.strictEqual(copies.length, 0)

  // 2. Cancel pointer fires onDragEnd with cancelled: true
  app.ctx.pointerDown({ x: 2, y: 1 })
  app.ctx.pointerMove({ x: 5, y: 1 })
  app.ctx.cancelPointer()
  assert.ok(dndLog.includes('end:cancelled=true:drop=undefined'))

  // 3. Programmatic keyboard selection + clearSelectionOnKey rules
  app.ctx.setVirtualCursor({ visible: true, x: 1, y: 4 })
  app.ctx.pointerDown({ x: 1, y: 4 })
  app.ctx.moveVirtualCursor(7, 0) // x=8 ("Keyboard")
  app.ctx.pointerUp({ x: 8, y: 4 })
  await waitTick()

  assert.strictEqual(copies.length, 1)
  assert.strictEqual(copies[0].text, 'Keyboard')
  assert.strictEqual(copies[0].source, 'keyboard')

  // Key handled with pointer API / preventDefault ('j') keeps completed selection alive
  stdin.emit('data', 'j')
  await waitTick()
  assert.ok(app.ctx.getSelection()?.active)

  // Unhandled regular key ('a') clears completed selection
  stdin.emit('data', 'a')
  await waitTick()
  assert.strictEqual(app.ctx.getSelection(), null)

  app.stop()
})

test('Pointer - interactive borders expose borderPart, support transparent slots, per-part styles, and selectNode', async () => {
  const compiler = ControlCompiler()
  const compiled = compiler.compileNode({
    type: 'canvas',
    width: 10,
    height: 4,
    inner: [
      { type: 'text', x: 0, y: 0, width: 10, height: 1, text: 'UNDERNEATH' },
      {
        id: 'handleBorder',
        type: 'border',
        x: 0,
        y: 0,
        width: 8,
        height: 4,
        tl: '+',
        tlStyle: { fg: 'red', bold: true },
        tr: '',
        bl: null,
        br: '',
        tc: '',
        bc: '',
        lc: '',
        rc: '',
        inner: [{ type: 'text', text: 'Inner', width: 5, height: 1 }],
      },
    ],
  })

  solveLayout(compiled, { x: 0, y: 0, width: 10, height: 4 })
  const grid = Array.from({ length: 4 }, () =>
    Array.from({ length: 10 }, () => ({ char: ' ', style: '' }))
  )
  paintNode(grid, compiled)

  // Cell (0,0) has '+' with red bold style; cells (1,0)..(7,0) remain untouched ('NDERNEA')
  assert.strictEqual(grid[0][0].char, '+')
  assert.ok(grid[0][0].style.includes('\x1b[1m') && grid[0][0].style.includes('\x1b[31m'))
  assert.strictEqual(grid[0].slice(1, 8).map((c) => c.char).join(''), 'NDERNEA')

  // Interactive borderPart metadata + selectNode
  const stdin = createMockStdin()
  const stdout = createMockStdout(20, 6)
  const parts = []
  const copies = []

  const app = Tui({
    stdin,
    stdout,
    onCopy: (ctx, meta) => copies.push(meta),
    view: {
      id: 'panelBorder',
      type: 'border',
      width: 12,
      height: 5,
      onMouseDown: (ctx, ev) => parts.push(`${ev.borderPart}:${ev.borderOffset}`),
      onDoubleClick: (ctx, ev) => {
        if (ev.borderPart === 'top') {
          ctx.selectNode(ev.target)
          ev.preventDefault()
        }
      },
      inner: [{ type: 'text', text: 'PanelBody', width: 9, height: 1 }],
    },
  })

  app.start()
  await waitTick()
  await waitTick()

  // Click top-left corner (0,0), bottom-right corner (11,4), and top edge (3,0 -> offset 2)
  stdin.emit('data', '\x1b[<0;1;1M\x1b[<0;1;1m')
  stdin.emit('data', '\x1b[<0;12;5M\x1b[<0;12;5m')
  stdin.emit('data', '\x1b[<0;4;1M\x1b[<0;4;1m')
  await waitTick()
  // Double-click top edge away from (3,0) at (7,0 -> 1-indexed 8,1)
  stdin.emit('data', '\x1b[<0;8;1M\x1b[<0;8;1m')
  await waitTick()
  stdin.emit('data', '\x1b[<0;8;1M\x1b[<0;8;1m')
  await waitTick()

  assert.deepStrictEqual(parts.slice(0, 3), ['tl:0', 'br:0', 'top:2'])
  assert.strictEqual(copies.length, 1)
  assert.strictEqual(copies[0].text, 'PanelBody')
  assert.strictEqual(copies[0].mode, 'node')

  app.stop()
})
