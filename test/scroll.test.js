const test = require('node:test')
const assert = require('node:assert')
const { Readable, Writable } = require('node:stream')
const { solveLayout } = require('../lib/layout')
const { ControlCompiler } = require('../lib/control')
const { Tui } = require('../index')
const { adjustedScrollOffset, ensureVisibleTarget } = require('../lib/scroll-utils')

test('scroll-utils - adjustedScrollOffset keeps visible items stationary and nudges clipped edges', () => {
  // Already visible inside [0, 10]
  assert.strictEqual(
    adjustedScrollOffset({ currentScroll: 20, maxScroll: 50, viewportStart: 0, viewportSize: 10, targetStart: 2, targetSize: 4 }),
    20,
  )

  // Clipped above viewport -> scroll up just enough
  assert.strictEqual(
    adjustedScrollOffset({ currentScroll: 20, maxScroll: 50, viewportStart: 0, viewportSize: 10, targetStart: -3, targetSize: 5 }),
    17,
  )

  // Clipped below viewport -> scroll down just enough
  assert.strictEqual(
    adjustedScrollOffset({ currentScroll: 20, maxScroll: 50, viewportStart: 0, viewportSize: 10, targetStart: 7, targetSize: 5 }),
    22,
  )

  // Oversized target taller than viewport -> align top with viewportStart
  assert.strictEqual(
    adjustedScrollOffset({ currentScroll: 20, maxScroll: 50, viewportStart: 0, viewportSize: 10, targetStart: -6, targetSize: 15 }),
    14,
  )

  // Respects scrollPadding when bringing item into view
  assert.strictEqual(
    adjustedScrollOffset({ currentScroll: 20, maxScroll: 50, viewportStart: 0, viewportSize: 10, targetStart: 0, targetSize: 3, scrollPadding: 1 }),
    19,
  )
})

test('scroll-utils - ensureVisibleTarget skips invisible nodes and nested scroll interiors', () => {
  const tree = [
    {
      type: 'layout',
      inner: [
        { id: 'hiddenItem', isVisible: false, ensureVisible: true },
        {
          id: 'nestedScroll',
          type: 'scroll',
          inner: [{ id: 'deepHidden', ensureVisible: true }],
        },
        { id: 'targetCard', ensureVisible: true },
      ],
    },
  ]

  const foundByFlag = ensureVisibleTarget(tree, undefined)
  assert.strictEqual(foundByFlag?.id, 'targetCard')

  const foundNested = ensureVisibleTarget(tree, 'deepHidden')
  assert.strictEqual(foundNested, undefined)

  const foundDisabled = ensureVisibleTarget(tree, false)
  assert.strictEqual(foundDisabled, undefined)
})

test('scroll control - ensureVisible locates nested child and nudges scroll minimally', () => {
  const compiler = ControlCompiler()
  const compiled = compiler.compileNode({
    id: 'scroller',
    type: 'scroll',
    direction: 'vertical',
    width: 20,
    height: 10,
    scroll: 18,
    ensureVisible: 'card-2',
    inner: [
      {
        type: 'layout',
        direction: 'vertical',
        inner: [
          { id: 'card-0', type: 'text', text: 'Card 0', height: 6 },
          { id: 'card-1', type: 'text', text: 'Card 1', height: 8 },
          { id: 'card-2', type: 'text', text: 'Card 2', height: 6 },
          { id: 'card-3', type: 'text', text: 'Card 3', height: 6 },
        ],
      },
    ],
  })

  // Total content height = 26, viewport = 10, maxScroll = 16.
  // Initial scroll 18 clamps to 16 -> card-2 spans content y=14..20, so at scroll=16 screen y=-2..4 (clipped above).
  // Adjusting brings card-2 top to y=0 -> effectiveScroll = 14.
  solveLayout(compiled, { x: 0, y: 0, width: 20, height: 10 })

  assert.strictEqual(compiled.maxScroll, 16)
  assert.strictEqual(compiled.effectiveScroll, 14)

  const card2 = compiled.inner[0].inner[2]
  assert.deepStrictEqual(card2.box, { x: 0, y: 0, width: 20, height: 6 })
})

test('scroll control - scroll: Infinity stays pinned to bottom even if ensureVisible is set', () => {
  const compiler = ControlCompiler()
  const compiled = compiler.compileNode({
    id: 'scroller',
    type: 'scroll',
    direction: 'vertical',
    width: 20,
    height: 10,
    scroll: Infinity,
    ensureVisible: 'big-card',
    inner: [
      { id: 'intro', type: 'text', text: 'Intro', height: 5 },
      { id: 'big-card', type: 'text', text: 'Streaming', height: 18 },
    ],
  })

  solveLayout(compiled, { x: 0, y: 0, width: 20, height: 10 })
  assert.strictEqual(compiled.maxScroll, 13)
  assert.strictEqual(compiled.effectiveScroll, 13)
})

test('scroll control - horizontal ensureVisible and onScroll callback', () => {
  const scrollEvents = []
  const compiler = ControlCompiler()
  const compiled = compiler.compileNode({
    id: 'hScroll',
    type: 'scroll',
    direction: 'horizontal',
    width: 10,
    height: 3,
    scroll: 0,
    ensureVisible: 2,
    onScroll: (ctx, info) => scrollEvents.push(info),
    inner: [
      { id: 'c0', type: 'text', text: 'A', width: 5, height: 3 },
      { id: 'c1', type: 'text', text: 'B', width: 5, height: 3 },
      { id: 'c2', type: 'text', text: 'C', width: 5, height: 3 },
    ],
  })

  solveLayout(compiled, { x: 0, y: 0, width: 10, height: 3 })
  assert.strictEqual(compiled.effectiveScroll, 5)
  assert.strictEqual(compiled.inner[2].box.x, 5)
  assert.strictEqual(scrollEvents.length, 1)
  assert.strictEqual(scrollEvents[0].effectiveScroll, 5)
  assert.strictEqual(scrollEvents[0].maxScroll, 5)
})

test('scroll control - Tui preserves effectiveScroll when unpinning from Infinity and stepping up wrapped cards', async () => {
  const stdin = new Readable({ read() {} })
  const stdout = new Writable({ write(c, e, cb) { cb() } })
  stdout.columns = 30
  stdout.rows = 12

  const messages = Array.from({ length: 8 }, (_, idx) => ({
    id: `msg-${idx}`,
    text: `Message ${idx}: This text wraps across multiple lines inside the thirty column viewport.`,
  }))

  let selectedIdx = messages.length - 1
  let sticky = true

  const view = {
    type: 'layout',
    direction: 'vertical',
    width: 'fill',
    height: 'fill',
    onKey: (ctx, event) => {
      if (event.key === 'k' || event.key === 'up') {
        sticky = false
        selectedIdx = Math.max(0, selectedIdx - 1)
        ctx.triggerRedraw()
      } else if (event.key === 'j' || event.key === 'down') {
        selectedIdx = Math.min(messages.length - 1, selectedIdx + 1)
        if (selectedIdx === messages.length - 1) sticky = true
        ctx.triggerRedraw()
      }
    },
    inner: [
      {
        id: 'chatScroll',
        type: 'scroll',
        direction: 'vertical',
        height: 'fill',
        scroll: () => (sticky ? Infinity : undefined),
        ensureVisible: () => `msg-${selectedIdx}`,
        inner: [
          {
            type: 'layout',
            direction: 'vertical',
            inner: () => messages.map((m) => ({
              id: m.id,
              type: 'text',
              wrap: true,
              text: m.text,
              margin: { bottom: 1 },
            })),
          },
        ],
      },
    ],
  }

  const app = Tui({ view, stdin, stdout, autoFocus: false })
  app.start()

  const tick = () => new Promise((resolve) => setImmediate(resolve))
  await tick()
  await tick()

  const scrollerAtBottom = app.ctx.elementById('chatScroll')
  const maxScroll = scrollerAtBottom.maxScroll
  assert.ok(maxScroll > 10)
  assert.strictEqual(scrollerAtBottom.effectiveScroll, maxScroll)

  // Press 'k' once from pinned bottom: msg-6 is already near the bottom, so scroll nudges only if clipped (never jumping to 0)
  stdin.emit('data', 'k')
  await tick()
  await tick()

  const scrollerAfter1 = app.ctx.elementById('chatScroll')
  const card6 = app.ctx.elementById('msg-6')
  assert.ok(card6.box.y >= 0 && card6.box.y + card6.box.height <= 12)
  assert.ok(scrollerAfter1.effectiveScroll >= maxScroll - 6)

  // Press 'k' several more times to walk up past top of viewport; each selected card stays within [0, 12]
  for (let i = 0; i < 4; i++) {
    stdin.emit('data', 'k')
    await tick()
    await tick()
    const currentCard = app.ctx.elementById(`msg-${selectedIdx}`)
    assert.ok(currentCard.box.y >= 0, `Card ${selectedIdx} top clipped: ${currentCard.box.y}`)
    assert.ok(currentCard.box.y + currentCard.box.height <= 12, `Card ${selectedIdx} bottom clipped`)
  }

  app.stop()
})
