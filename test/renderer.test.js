const test = require('node:test')
const assert = require('node:assert')
const { Readable, Writable } = require('node:stream')
const { ScreenRenderer } = require('../lib/renderer')
const { Tui } = require('../index')

const createMockStdout = (columns = 20, rows = 6) => {
  const chunks = []
  const stdout = new Writable({
    write(chunk, encoding, cb) {
      chunks.push(chunk.toString())
      if (cb) cb()
    },
  })
  stdout.columns = columns
  stdout.rows = rows
  return { stdout, chunks }
}

const makeFrame = (width, height, fill = ' ') =>
  Array.from({ length: height }, () =>
    Array.from({ length: width }, () => ({ char: fill, style: '\x1b[0m' }))
  )

const waitTick = () => new Promise((resolve) => setImmediate(resolve))

test('ScreenRenderer - deletes Kitty placement by ID when removed or replaced', () => {
  const { stdout, chunks } = createMockStdout(10, 4)
  const renderer = ScreenRenderer(stdout)

  const frame1 = makeFrame(10, 4)
  frame1[1][2] = { char: '\x1b_Ga=T,q=2,f=100,i=42,c=2,r=1;AAAA\x1b\\', style: '\x1b[0m' }
  renderer.draw(frame1)

  chunks.length = 0
  const frame2 = makeFrame(10, 4)
  renderer.draw(frame2)

  assert.strictEqual(chunks.length, 1)
  assert.ok(chunks[0].includes('\x1b_Ga=d,d=i,i=42,q=2\x1b\\'))
  assert.ok(!chunks[0].includes('AAAA'))
})

test('ScreenRenderer - deletes Kitty placement at cursor cell when no ID or when moved, before new graphics', () => {
  const { stdout, chunks } = createMockStdout(10, 4)
  const renderer = ScreenRenderer(stdout)

  // Case 1: No i= parameter
  const frame1 = makeFrame(10, 4)
  frame1[1][2] = { char: '\x1b_Ga=T,f=100;RAW\x1b\\', style: '\x1b[0m' }
  renderer.draw(frame1)

  chunks.length = 0
  const frame2 = makeFrame(10, 4)
  renderer.draw(frame2)
  assert.ok(chunks[0].includes('\x1b[2;3H\x1b_Ga=d,d=c,q=2\x1b\\'))

  // Case 2: Same i= moved to another cell
  const movedSeq = '\x1b_Ga=T,q=2,f=100,i=77,c=2,r=1;MOVED\x1b\\'
  const frame3 = makeFrame(10, 4)
  frame3[0][0] = { char: movedSeq, style: '\x1b[0m' }
  renderer.draw(frame3)

  chunks.length = 0
  const frame4 = makeFrame(10, 4)
  frame4[2][1] = { char: movedSeq, style: '\x1b[0m' }
  renderer.draw(frame4)

  const out = chunks[0]
  const delIdx = out.indexOf('\x1b[1;1H\x1b_Ga=d,d=c,q=2\x1b\\')
  const drawIdx = out.indexOf(`\x1b[3;2H${movedSeq}`)
  assert.ok(delIdx >= 0, 'expected cursor-cell delete at old position')
  assert.ok(drawIdx > delIdx, 'expected delete sequence before new graphics placement')
})

test('ScreenRenderer & Tui - emits Kitty delete sequence when visible image control is hidden', async () => {
  const stdin = new Readable({ read() {} })
  stdin.isTTY = true
  stdin.setRawMode = () => {}
  const { stdout, chunks } = createMockStdout(20, 6)

  let showImage = true
  const app = Tui({
    stdin,
    stdout,
    mouse: false,
    view: {
      type: 'layout',
      inner: [
        {
          id: 'pic',
          type: 'image',
          width: 4,
          height: 2,
          imageSequence: '\x1b_Ga=T,q=2,f=100,i=700,c=4,r=2;AAAA\x1b\\',
          isVisible: () => showImage,
        },
        {
          id: 'label',
          type: 'text',
          text: 'Hello',
        },
      ],
    },
  })

  app.start()
  await waitTick()
  await waitTick()

  const firstOutput = chunks.join('')
  assert.ok(firstOutput.includes('\x1b_Ga=T,'), 'expected initial Kitty image placement')

  chunks.length = 0
  showImage = false
  app.redraw()
  await waitTick()
  await waitTick()

  const updateOutput = chunks.join('')
  assert.ok(/\x1b_Ga=d,/.test(updateOutput), 'expected Kitty delete command when image is hidden')

  app.stop()
})
