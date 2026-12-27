// Two-generation frame cache for control measurement and flow items
const { getInheritedProp } = require('./ansi-style')

const STYLE_PROPS = ['fg', 'bg', 'bold', 'dim', 'italic', 'underline', 'invert']

const inheritedStyleSignature = (node) => STYLE_PROPS.map((prop) => {
  const val = getInheritedProp(node, prop)
  return Array.isArray(val) ? val.join('|') : val
})

const richCacheKey = (node, maxWidth) => {
  const children = node.inner ? (Array.isArray(node.inner) ? node.inner : [node.inner]) : []
  const childKeys = []
  for (const child of children) {
    if (typeof child === 'string') {
      childKeys.push(child)
      continue
    }
    if (!child || typeof child !== 'object') return null
    const isSimpleText = (child.type === 'text' || child.type === undefined) &&
      typeof child.onMeasure !== 'function' &&
      typeof child.onLayout !== 'function' &&
      typeof child.onRender !== 'function' &&
      (!child.inner || child.inner.length === 0)
    if (!isSimpleText) return null
    childKeys.push([
      child.text ?? '',
      child.ansi ?? null,
      child.sourceRange ? child.sourceRange.join(':') : null,
      child.mdWrap ? child.mdWrap.join(':') : null,
      ...STYLE_PROPS.map((p) => (Array.isArray(child[p]) ? child[p].join('|') : child[p] ?? null)),
    ])
  }

  return JSON.stringify([
    'rich',
    maxWidth,
    node.wrap !== false,
    Boolean(node.ansi),
    node.sourceText ?? null,
    node.copyMarkdown !== false,
    inheritedStyleSignature(node),
    childKeys,
  ])
}

const textCacheKey = (node, maxWidth) => {
  if (!node || typeof node.onMeasure === 'function') return null
  return JSON.stringify([
    'text',
    Boolean(node.wrap) ? maxWidth : null,
    Boolean(node.wrap),
    Boolean(node.ansi),
    String(node.text ?? ''),
  ])
}

const FrameMeasureCache = () => {
  let prev = new Map()
  let curr = new Map()

  const nextFrame = () => {
    prev = curr
    curr = new Map()
  }

  const get = (key) => {
    if (!key) return undefined
    if (curr.has(key)) return curr.get(key)
    if (prev.has(key)) {
      const val = prev.get(key)
      curr.set(key, val)
      return val
    }
    return undefined
  }

  const set = (key, val) => {
    if (!key) return val
    curr.set(key, val)
    return val
  }

  return { nextFrame, get, set }
}

module.exports = {
  FrameMeasureCache,
  richCacheKey,
  textCacheKey,
}
