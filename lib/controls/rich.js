// Rich Text Control supporting inline elements, ANSI spans, source provenance, caching, and Wrap delegation
const { breakAfterChar, visualWidth, sanitizeText } = require('../string-utils')
const { parseAnsiSpans } = require('../ansi-style')
const { richCacheKey } = require('../measure-cache')
const Wrap = require('./wrap')
const Box = require('./box')

const getTextControl = () => require('./text')

// Legacy tokenizer function retained for backward compatibility
const tokenizeSpans = (spans = [], parentNode) => {
  const tokens = []

  spans.forEach((span) => {
    if (!span || !span.text) return

    const resolvedSpan = {
      bg: span.bg || parentNode.bg,
      fg: span.fg || parentNode.fg,
      bold: span.bold || parentNode.bold,
      dim: span.dim || parentNode.dim,
      underline: span.underline || parentNode.underline,
      italic: span.italic || parentNode.italic,
      invert: span.invert || parentNode.invert,
    }

    const textStr = sanitizeText(String(span.text))
    const chars = Array.from(textStr)
    let i = 0

    while (i < chars.length) {
      const char = chars[i]

      if (char === '\n') {
        tokens.push({ type: 'newline', span: resolvedSpan })
        i++
      } else if (char === ' ') {
        let spaces = ''
        while (i < chars.length && chars[i] === ' ') {
          spaces += ' '
          i++
        }
        tokens.push({ type: 'text', text: spaces, span: resolvedSpan })
      } else {
        let word = ''
        while (i < chars.length && chars[i] !== ' ' && chars[i] !== '\n') {
          word += chars[i]
          i++
        }
        tokens.push({ type: 'text', text: word, span: resolvedSpan })
      }
    }
  })

  return tokens
}

const makeTextItem = (props, parent) => ({
  type: 'text',
  ...props,
  inner: [],
  parent,
  _ownerNode: parent._ownerNode || parent,
  control: getTextControl(),
})

const inheritedStyle = (child, node) => ({
  bg: child.bg !== undefined ? child.bg : node.bg,
  fg: child.fg !== undefined ? child.fg : node.fg,
  bold: child.bold !== undefined ? child.bold : node.bold,
  dim: child.dim !== undefined ? child.dim : node.dim,
  italic: child.italic !== undefined ? child.italic : node.italic,
  underline: child.underline !== undefined ? child.underline : node.underline,
  invert: child.invert !== undefined ? child.invert : node.invert,
})

const deriveMdWrap = (style, child, copyMarkdownEnabled) => {
  if (Array.isArray(child.mdWrap) && child.mdWrap.length === 2) return child.mdWrap
  if (!copyMarkdownEnabled) return null
  if (style.bold && style.italic) return ['***', '***']
  if (style.bold) return ['**', '**']
  if (style.italic) return ['*', '*']
  return null
}

// Pre-processes children: chops long text nodes using breakAfterChar while preserving provenance
const prepareFlowChildren = (node, maxWidth) => {
  const children = node.inner ? (Array.isArray(node.inner) ? node.inner : [node.inner]) : []
  const { measureNode } = require('../layout')
  const shouldWrap = node.wrap !== false
  const copyMarkdownEnabled = node.copyMarkdown !== false
  const flowItems = []
  let currentLineWidth = 0

  const lastVisibleTextItem = () => {
    for (let i = flowItems.length - 1; i >= 0; i--) {
      if (flowItems[i].type === 'text' && flowItems[i].height !== 0) return flowItems[i]
    }
    return null
  }

  const pushBreak = (isHardBreak = false) => {
    const prev = lastVisibleTextItem()
    if (prev && isHardBreak) {
      prev.hardBreak = true
      prev.wrapSpace = false
    } else if (prev && prev.hardBreak === undefined) {
      prev.hardBreak = false
    }
    flowItems.push(makeTextItem({ text: '', width: maxWidth, height: 0 }, node))
    currentLineWidth = 0
  }

  const pushEmptyLine = (baseStyle) => {
    flowItems.push(makeTextItem({
      ...baseStyle,
      text: '',
      width: maxWidth,
      height: 1,
      hardBreak: true,
      wrapSpace: false,
      isFlowItem: true,
    }, node))
    currentLineWidth = 0
  }

  const appendStyledText = (rawText, style, provenance) => {
    const lines = rawText.split('\n')
    lines.forEach((lineText, lineIdx) => {
      if (lineIdx > 0) {
        if (currentLineWidth > 0) pushBreak(true)
        else pushEmptyLine(style)
      }

      if (!shouldWrap) {
        if (lineText.length > 0) {
          flowItems.push(makeTextItem({
            ...style,
            ...provenance,
            text: lineText,
            hardBreak: false,
            wrapSpace: false,
            isFlowItem: true,
          }, node))
          currentLineWidth += visualWidth(lineText)
        }
        return
      }

      let remainingText = lineText
      while (typeof remainingText === 'string' && remainingText.length > 0) {
        let availableWidth = Math.max(1, maxWidth - currentLineWidth)
        let breakRes = breakAfterChar(remainingText, availableWidth)

        if (breakRes.isHardBreak && currentLineWidth > 0 && breakRes.text.length < remainingText.length) {
          pushBreak(false)
          availableWidth = maxWidth
          breakRes = breakAfterChar(remainingText, availableWidth)
        }

        if (breakRes.text.length > 0) {
          const hasMore = breakRes.extra.length > 0
          flowItems.push(makeTextItem({
            ...style,
            ...provenance,
            text: breakRes.text,
            hardBreak: false,
            wrapSpace: !breakRes.isHardBreak && hasMore,
            isFlowItem: true,
          }, node))
          currentLineWidth += visualWidth(breakRes.text)
        }

        if (breakRes.extra.length > 0) {
          pushBreak(false)
          remainingText = breakRes.extra
        } else {
          break
        }
      }
    })
  }

  children.forEach((rawChild, childIdx) => {
    const child = typeof rawChild === 'string' ? { type: 'text', text: rawChild } : rawChild
    if (!child || child.isVisible === false) return

    if (child.type === 'text' || typeof child.text === 'string') {
      const rawText = String(child.text || '')
      const baseStyle = inheritedStyle(child, node)
      const useAnsi = child.ansi === true || (child.ansi !== false && node.ansi === true)
      const provenance = {
        sourceRange: Array.isArray(child.sourceRange) ? child.sourceRange : null,
        mdWrap: deriveMdWrap(baseStyle, child, copyMarkdownEnabled),
        spanIndex: childIdx,
      }

      if (useAnsi) {
        const ansiSpans = parseAnsiSpans(rawText, baseStyle)
        ansiSpans.forEach((span) => {
          appendStyledText(span.text, span, {
            ...provenance,
            mdWrap: deriveMdWrap(span, child, copyMarkdownEnabled),
          })
        })
      } else {
        appendStyledText(rawText, baseStyle, provenance)
      }
    } else {
      const childSize = measureNode(child, { maxWidth, maxHeight: Infinity })
      if (shouldWrap && currentLineWidth > 0 && currentLineWidth + childSize.width > maxWidth) {
        pushBreak(false)
      }
      flowItems.push(child)
      currentLineWidth += childSize.width
    }
  })

  const last = lastVisibleTextItem()
  if (last) {
    last.hardBreak = true
    last.wrapSpace = false
  }

  return flowItems
}

const resolveCachedFlow = (node, maxWidth) => {
  const cache = node._measureCache
  const key = cache ? richCacheKey(node, maxWidth) : null
  const cached = key ? cache.get(key) : undefined
  const owner = node._ownerNode || node
  if (cached) {
    const flowItems = cached.flowItems.map((item) => ({ ...item, parent: node, _ownerNode: owner, clip: undefined }))
    return { flowItems, size: cached.size, key, fromCache: true }
  }
  const flowItems = prepareFlowChildren(node, maxWidth)
  const size = Wrap.onMeasure({ ...node, direction: 'horizontal', inner: flowItems }, { maxWidth, maxHeight: Infinity })
  if (key && cache) {
    cache.set(key, {
      flowItems: flowItems.map((item) => ({ ...item, parent: null, _ownerNode: null, clip: undefined, box: undefined })),
      size,
    })
  }
  return { flowItems, size, key, fromCache: false }
}

const onMeasure = (node, constraints) => {
  const maxWidth = constraints.maxWidth || Infinity
  const { flowItems, size } = resolveCachedFlow(node, maxWidth)
  node._flowItems = flowItems
  node._flowWidth = maxWidth
  return size
}

const onLayout = (node, innerBox) => {
  const flowItems = (node._flowItems && node._flowWidth === innerBox.width)
    ? node._flowItems
    : resolveCachedFlow(node, innerBox.width).flowItems

  node._flowItems = flowItems
  node._flowWidth = innerBox.width
  const owner = node._ownerNode || node

  const activeClip = Box.getActiveClip(node)
  flowItems.forEach((item) => {
    item.parent = node
    if (item.type === 'text') item._ownerNode = owner
    if (activeClip) item.clip = activeClip
    else delete item.clip
  })

  Wrap.onLayout({ ...node, direction: 'horizontal', inner: flowItems }, innerBox)
}

const onRender = (node, grid) => {
  Box.paintBackground(grid, node)
  const children = node._flowItems || []
  children.forEach((child) => {
    if (child.control && typeof child.control.onRender === 'function' && Box.isVisibleInClip(child)) {
      child.control.onRender(child, grid)
    }
  })
}

module.exports = {
  tokenizeSpans,
  prepareFlowChildren,
  onMeasure,
  onLayout,
  onRender,
}
