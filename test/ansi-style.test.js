const test = require('node:test')
const assert = require('node:assert')
const { compileAnsiStyle, parseAnsiSpans } = require('../lib/ansi-style')

test('AnsiStyle - compiles hex and standard colors with modifiers', () => {
  // 1. Check plain text
  assert.strictEqual(compileAnsiStyle({}), '\x1b[0m')

  // 2. Check 24-bit Truecolor hex values
  assert.strictEqual(compileAnsiStyle({ fg: '#1a1b26', bg: '#000000' }), '\x1b[0m\x1b[38;2;26;27;38m\x1b[48;2;0;0;0m')

  // 3. Check 4-bit standard colors and style decorators
  assert.strictEqual(
    compileAnsiStyle({ fg: 'yellow', bg: 'blue', bold: true, underline: true }),
    '\x1b[0m\x1b[1m\x1b[4m\x1b[33m\x1b[44m'
  )

  // 4. Check style inheritance from parent nodes
  const parent = { fg: '#000000', bg: '#FF8800' }
  const child = { parent }
  assert.strictEqual(
    compileAnsiStyle(child),
    '\x1b[0m\x1b[38;2;0;0;0m\x1b[48;2;255;136;0m'
  )

  // 5. Child overrides parent property
  const selectedChild = { bg: '#8899FF', parent }
  assert.strictEqual(
    compileAnsiStyle(selectedChild),
    '\x1b[0m\x1b[38;2;0;0;0m\x1b[48;2;136;153;255m'
  )

  // 6. Dim, bright 4-bit names, and 8-bit color0..color255
  assert.strictEqual(
    compileAnsiStyle({ dim: true, fg: 'brightRed', bg: 'color236' }),
    '\x1b[0m\x1b[2m\x1b[91m\x1b[48;5;236m'
  )
  assert.strictEqual(
    compileAnsiStyle({ fg: 'gray', bg: 'brightBlue' }),
    '\x1b[0m\x1b[90m\x1b[104m'
  )
})

test('AnsiStyle - parseAnsiSpans decodes 4-bit, 8-bit, 24-bit SGR, dim, resets, and strips non-SGR escapes', () => {
  const input =
    '\x1b]0;Window Title\x07' +
    '\x1b[2K' +
    '\x1b[1;2;31mAlert\x1b[22m Normal ' +
    '\x1b[3;4;7;94;100mStyled\x1b[23;24;27;39;49m ' +
    '\x1b[38;5;208;48;5;17m8bit\x1b[0m ' +
    '\x1b[38;2;122;162;247;48;2;26;27;38mRGB'

  const spans = parseAnsiSpans(input)
  assert.deepStrictEqual(spans, [
    { text: 'Alert', bold: true, dim: true, fg: 'red' },
    { text: ' Normal ', fg: 'red' },
    { text: 'Styled', fg: 'brightBlue', bg: 'brightBlack', italic: true, underline: true, invert: true },
    { text: ' ' },
    { text: '8bit', fg: 'color208', bg: 'color17' },
    { text: ' ' },
    { text: 'RGB', fg: '#7aa2f7', bg: '#1a1b26' },
  ])
})
