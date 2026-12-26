// Translates compiled node colors and styles into standard terminal escape strings
const { parseAnsiSpans } = require('./ansi-parser')

const hexToRgb = (hex = '') => {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex
  return {
    r: parseInt(clean.substring(0, 2), 16) || 0,
    g: parseInt(clean.substring(2, 4), 16) || 0,
    b: parseInt(clean.substring(4, 6), 16) || 0,
  }
}

const FG_MAP = {
  black: '30', red: '31', green: '32', yellow: '33',
  blue: '34', magenta: '35', cyan: '36', white: '37',
  default: '39',
  brightBlack: '90', gray: '90', grey: '90',
  brightRed: '91', brightGreen: '92', brightYellow: '93',
  brightBlue: '94', brightMagenta: '95', brightCyan: '96', brightWhite: '97',
}

const BG_MAP = {
  black: '40', red: '41', green: '42', yellow: '43',
  blue: '44', magenta: '45', cyan: '46', white: '47',
  default: '49',
  brightBlack: '100', gray: '100', grey: '100',
  brightRed: '101', brightGreen: '102', brightYellow: '103',
  brightBlue: '104', brightMagenta: '105', brightCyan: '106', brightWhite: '107',
}

const parse8BitColor = (color) => {
  if (typeof color !== 'string') return null
  const match = color.match(/^color(\d{1,3})$/)
  if (!match) return null
  const idx = parseInt(match[1], 10)
  return idx >= 0 && idx <= 255 ? idx : null
}

const resolveColor = (color, capabilities = { truecolor: true }) => {
  if (Array.isArray(color)) {
    for (const item of color) {
      const resolved = resolveColor(item, capabilities)
      if (resolved) return resolved
    }
    return null
  }
  if (typeof color === 'string' && color.startsWith('#') && !capabilities.truecolor) {
    return null
  }
  return color
}

const getInheritedProp = (node, prop) => {
  let current = node
  while (current) {
    if (current[prop] !== undefined && current[prop] !== null) {
      return current[prop]
    }
    current = current.parent
  }
  return undefined
}

const compileColorCode = (color, isBg) => {
  if (!color || typeof color !== 'string') return ''
  if (color.startsWith('#')) {
    const rgb = hexToRgb(color)
    return `\x1b[${isBg ? 48 : 38};2;${rgb.r};${rgb.g};${rgb.b}m`
  }
  const color8 = parse8BitColor(color)
  if (color8 !== null) {
    return `\x1b[${isBg ? 48 : 38};5;${color8}m`
  }
  const map = isBg ? BG_MAP : FG_MAP
  return map[color] ? `\x1b[${map[color]}m` : ''
}

const compileAnsiStyle = (node = {}, capabilities = { truecolor: true }) => {
  let style = '\x1b[0m'

  if (getInheritedProp(node, 'bold')) style += '\x1b[1m'
  if (getInheritedProp(node, 'dim')) style += '\x1b[2m'
  if (getInheritedProp(node, 'italic')) style += '\x1b[3m'
  if (getInheritedProp(node, 'underline')) style += '\x1b[4m'
  if (getInheritedProp(node, 'invert')) style += '\x1b[7m'

  const fg = resolveColor(getInheritedProp(node, 'fg'), capabilities)
  const bg = resolveColor(getInheritedProp(node, 'bg'), capabilities)
  style += compileColorCode(fg, false)
  style += compileColorCode(bg, true)

  return style
}

module.exports = {
  resolveColor,
  compileAnsiStyle,
  getInheritedProp,
  parseAnsiSpans,
}
