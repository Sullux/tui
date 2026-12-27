const test = require('node:test')
const assert = require('node:assert')
const { Readable, Writable } = require('node:stream')
const { Tui, parseInputChunk, parseSgrMouse } = require('../index')

const createMockStdin = () => {
  const s = new Readable({ read() {} })
  s.isTTY = true
  s.setRawMode = () => {}
  return s
}

const createMockStdout = (cols = 40, rows = 15) => {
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

test('Mouse - parseSgrMouse and parseInputChunk decode clicks, wheel, motion, and modifiers', () => {
  const down = parseSgrMouse('\x1b[<0;10;5M')
  assert.deepStrictEqual(down.event, {
    kind: 'mouse',
    type: 'mousedown',
    x: 9,
    y: 4,
    button: 'left',
    delta: 0,
    shift: false,
    alt: false,
    ctrl: false,
    sequence: '\x1b[<0;10;5M',
  })

  const upRightMod = parseSgrMouse('\x1b[<30;1;2m') // 2 + 4(shift) + 8(alt) + 16(ctrl) = 30
  assert.deepStrictEqual(upRightMod.event, {
    kind: 'mouse',
    type: 'mouseup',
    x: 0,
    y: 1,
    button: 'right',
    delta: 0,
    shift: true,
    alt: true,
    ctrl: true,
    sequence: '\x1b[<30;1;2m',
  })

  const wheelUp = parseInputChunk('\x1b[<64;3;4M')[0]
  assert.strictEqual(wheelUp.type, 'wheel')
  assert.strictEqual(wheelUp.delta, -1)
  assert.strictEqual(wheelUp.axis, 'vertical')
  assert.strictEqual(wheelUp.x, 2)
  assert.strictEqual(wheelUp.y, 3)

  const wheelDown = parseInputChunk('\x1b[<65;3;4M')[0]
  assert.strictEqual(wheelDown.type, 'wheel')
  assert.strictEqual(wheelDown.delta, 1)

  const wheelLeft = parseInputChunk('\x1b[<66;3;4M')[0]
  assert.strictEqual(wheelLeft.type, 'wheel')
  assert.strictEqual(wheelLeft.axis, 'horizontal')
  assert.strictEqual(wheelLeft.delta, -1)

  const wheelRight = parseInputChunk('\x1b[<67;3;4M')[0]
  assert.strictEqual(wheelRight.type, 'wheel')
  assert.strictEqual(wheelRight.axis, 'horizontal')
  assert.strictEqual(wheelRight.delta, 1)

  const dragMove = parseInputChunk('\x1b[<32;7;8M')[0]
  assert.strictEqual(dragMove.type, 'mousemove')
  assert.strictEqual(dragMove.button, 'left')
  assert.strictEqual(dragMove.x, 6)
  assert.strictEqual(dragMove.y, 7)
})

test('Mouse - Tui enables and restores SGR mouse modes (default, disabled, mouseDrag: false, selectable: false)', async () => {
  const stdin1 = createMockStdin()
  const stdout1 = createMockStdout()
  const app1 = Tui({ view: { type: 'text', text: 'Hi' }, stdin: stdin1, stdout: stdout1 })
  app1.start()
  await waitTick()
  assert.ok(stdout1.data.includes('\x1b[?1000h\x1b[?1006h\x1b[?1002h'))
  app1.stop()
  assert.ok(stdout1.data.includes('\x1b[?1002l\x1b[?1006l\x1b[?1000l'))

  const stdin2 = createMockStdin()
  const stdout2 = createMockStdout()
  const app2 = Tui({ view: { type: 'text', text: 'Hi' }, stdin: stdin2, stdout: stdout2, mouse: false })
  app2.start()
  await waitTick()
  assert.ok(!stdout2.data.includes('\x1b[?1000h'))
  app2.stop()

  const stdin3 = createMockStdin()
  const stdout3 = createMockStdout()
  const app3 = Tui({ view: { type: 'text', text: 'Hi' }, stdin: stdin3, stdout: stdout3, mouseDrag: false })
  app3.start()
  await waitTick()
  assert.ok(stdout3.data.includes('\x1b[?1000h\x1b[?1006h'))
  assert.ok(!stdout3.data.includes('\x1b[?1002h'))
  app3.stop()
  assert.ok(stdout3.data.includes('\x1b[?1006l\x1b[?1000l'))
  assert.ok(!stdout3.data.includes('\x1b[?1002l'))

  const stdin4 = createMockStdin()
  const stdout4 = createMockStdout()
  const app4 = Tui({ view: { type: 'text', text: 'Hi' }, stdin: stdin4, stdout: stdout4, selectable: false })
  app4.start()
  await waitTick()
  assert.ok(stdout4.data.includes('\x1b[?1000h\x1b[?1006h'))
  assert.ok(!stdout4.data.includes('\x1b[?1002h'))
  app4.stop()
})

test('Mouse - hit-testing respects reverse paint order, visibility, disabled, and click/focus/input cursor', async () => {
  const stdin = createMockStdin()
  const stdout = createMockStdout(40, 15)
  const events = []

  const view = {
    type: 'canvas',
    id: 'root',
    width: 'fill',
    height: 'fill',
    onClick: (ctx, ev) => events.push(`root:${ev.targetId}`),
    inner: [
      {
        id: 'backCard',
        type: 'text',
        x: 2,
        y: 1,
        width: 12,
        height: 3,
        text: 'Back',
        focusable: true,
        onClick: (ctx, ev) => events.push('backCard'),
      },
      {
        id: 'frontCard',
        type: 'text',
        x: 4,
        y: 1,
        width: 10,
        height: 3,
        text: 'Front',
        focusable: true,
        onClick: (ctx, ev) => {
          events.push('frontCard')
          ev.stopPropagation()
        },
      },
      {
        id: 'disabledBtn',
        type: 'text',
        x: 20,
        y: 1,
        width: 8,
        height: 1,
        text: 'Disabled',
        disabled: true,
        focusable: true,
        onClick: () => events.push('disabledBtn'),
      },
      {
        id: 'nameInput',
        type: 'input',
        x: 2,
        y: 6,
        width: 20,
        height: 1,
        value: 'Hello World',
      },
    ],
  }

  const app = Tui({ view, stdin, stdout })
  app.start()
  await waitTick()

  assert.strictEqual(app.ctx.focusedId, 'backCard')

  // Click overlapping frontCard at (5, 2) -> frontCard wins and stops propagation
  stdin.emit('data', '\x1b[<0;6;3M\x1b[<0;6;3m')
  await waitTick()
  assert.strictEqual(app.ctx.focusedId, 'frontCard')
  assert.deepStrictEqual(events, ['frontCard'])

  // Mousedown on backCard (3, 2) then mouseup on frontCard (6, 2) -> NO onClick
  stdin.emit('data', '\x1b[<0;3;2M\x1b[<0;6;2m')
  await waitTick()
  assert.strictEqual(app.ctx.focusedId, 'backCard')
  assert.deepStrictEqual(events, ['frontCard'])

  // Click disabledBtn at (21, 2) -> hits root instead of disabled node
  stdin.emit('data', '\x1b[<0;21;2M\x1b[<0;21;2m')
  await waitTick()
  assert.strictEqual(app.ctx.focusedId, 'backCard')
  assert.deepStrictEqual(events, ['frontCard', 'root:root'])

  // Click nameInput at x=7 (0-indexed x=6, inside inner starting at x=2 -> col 4)
  stdin.emit('data', '\x1b[<0;7;7M\x1b[<0;7;7m')
  await waitTick()
  assert.strictEqual(app.ctx.focusedId, 'nameInput')
  assert.strictEqual(app.ctx.elementById('nameInput').cursor, 4)

  app.stop()
})

test('Mouse - wheel scrolls viewport, unpins from Infinity, re-pins at maxScroll and on Infinity transition', async () => {
  const stdin = createMockStdin()
  const stdout = createMockStdout(30, 6)

  let sticky = true
  const scrollEvents = []

  const view = {
    type: 'layout',
    width: 'fill',
    height: 'fill',
    inner: [
      {
        id: 'chatScroll',
        type: 'scroll',
        direction: 'vertical',
        height: 'fill',
        wheelStep: 2,
        scroll: () => (sticky ? Infinity : undefined),
        onScroll: (ctx, info) => scrollEvents.push(info),
        inner: [
          {
            type: 'layout',
            direction: 'vertical',
            inner: Array.from({ length: 12 }, (_, idx) => ({
              id: `row-${idx}`,
              type: 'text',
              text: `Line ${idx}`,
              height: 1,
            })),
          },
        ],
      },
    ],
  }

  const app = Tui({ view, stdin, stdout, autoFocus: false })
  app.start()
  await waitTick()
  await waitTick()

  // 12 rows in height 6 -> maxScroll = 6, pinned at 6
  assert.strictEqual(app.ctx.elementById('chatScroll').effectiveScroll, 6)

  // Wheel up (64) at (5, 3) -> delta -1 * step 2 => 4 (even though sticky is still true!)
  stdin.emit('data', '\x1b[<64;5;3M')
  await waitTick()
  await waitTick()
  assert.strictEqual(app.ctx.elementById('chatScroll').effectiveScroll, 4)
  assert.strictEqual(scrollEvents[scrollEvents.length - 1].source, 'wheel')

  // Unrelated redraw while sticky is still true must keep unpinned offset 4
  app.redraw()
  await waitTick()
  assert.strictEqual(app.ctx.elementById('chatScroll').effectiveScroll, 4)

  // Wheel down (65) back to maxScroll (6) -> auto-re-pins
  stdin.emit('data', '\x1b[<65;5;3M')
  await waitTick()
  await waitTick()
  assert.strictEqual(app.ctx.elementById('chatScroll').effectiveScroll, 6)
  assert.strictEqual(app.ctx.elementById('chatScroll')._wheelScrollOverride, undefined)

  // Wheel up again to 4, then transition sticky false -> true to test programmatic re-pinning
  stdin.emit('data', '\x1b[<64;5;3M')
  await waitTick()
  assert.strictEqual(app.ctx.elementById('chatScroll').effectiveScroll, 4)

  sticky = false
  app.redraw()
  await waitTick()
  assert.strictEqual(app.ctx.elementById('chatScroll').effectiveScroll, 4)

  sticky = true
  app.redraw()
  await waitTick()
  assert.strictEqual(app.ctx.elementById('chatScroll').effectiveScroll, 6)

  app.stop()
})
