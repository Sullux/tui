// Functional double-buffered screen renderer for tui

const extractKittyImageId = (seq) => {
  if (typeof seq !== 'string' || !seq.startsWith('\x1b_G')) return null
  const semiIdx = seq.indexOf(';', 3)
  const header = semiIdx >= 0 ? seq.slice(3, semiIdx) : seq.slice(3)
  const match = header.match(/(?:^|,)i=(\d+)(?:,|$)/)
  return match ? match[1] : null
}

const collectFrameImageIds = (frame, width, height) => {
  const ids = new Set()
  for (let y = 0; y < height; y++) {
    const row = frame[y]
    if (!row) continue
    for (let x = 0; x < width; x++) {
      const ch = row[x]?.char
      if (ch && ch.startsWith('\x1b_G')) {
        const id = extractKittyImageId(ch)
        if (id !== null) ids.add(id)
      }
    }
  }
  return ids
}

const ScreenRenderer = (stdout = process.stdout) => {
  let prevFrame = []

  const draw = (newFrame) => {
    const width = stdout.columns || 80
    const height = stdout.rows || 24
    let deletePayload = ''
    let ansiPayload = ''
    let graphicsPayload = ''

    const newImageIds = collectFrameImageIds(newFrame, width, height)
    const deletedIds = new Set()
    const maxY = Math.max(height, prevFrame.length)

    for (let y = 0; y < maxY; y++) {
      const prevRow = prevFrame[y]
      const currRow = y < height ? newFrame[y] : null
      const maxX = Math.max(y < height ? width : 0, prevRow?.length || 0)

      for (let x = 0; x < maxX; x++) {
        const prev = prevRow?.[x]
        const inBounds = y < height && x < width
        const curr = inBounds ? (currRow?.[x] || { char: ' ', style: '\x1b[0m' }) : { char: ' ', style: '\x1b[0m' }

        if (prev?.char?.startsWith('\x1b_G') && curr.char !== prev.char) {
          const prevId = extractKittyImageId(prev.char)
          if (prevId !== null && !newImageIds.has(prevId)) {
            if (!deletedIds.has(prevId)) {
              deletedIds.add(prevId)
              deletePayload += `\x1b_Ga=d,d=i,i=${prevId},q=2\x1b\\`
            }
          } else {
            deletePayload += `\x1b[${y + 1};${x + 1}H\x1b_Ga=d,d=c,q=2\x1b\\`
          }
        }

        if (!inBounds) continue

        if (!prev || prev.char !== curr.char || prev.style !== curr.style) {
          if (curr.char !== '') {
            // Check if this cell is a Kitty graphic control block
            if (curr.char.startsWith('\x1b_G')) {
              ansiPayload += `\x1b[${y + 1};${x + 1}H\x1b[0m${curr.style || ''} `
              graphicsPayload += `\x1b[${y + 1};${x + 1}H${curr.char}`
            } else {
              ansiPayload += `\x1b[${y + 1};${x + 1}H\x1b[0m${curr.style || ''}${curr.char}`
            }
          }
        }
      }
    }

    if (deletePayload || ansiPayload || graphicsPayload) {
      stdout.write(deletePayload + ansiPayload + graphicsPayload + '\x1b[0m')
      // Deep copy frame state to track changes accurately on the next draw
      prevFrame = JSON.parse(JSON.stringify(newFrame))
    }
  }

  const clear = () => {
    prevFrame = []
    // Evict all Kitty graphics from GPU memory
    stdout.write('\x1b_Ga=d,d=a,q=2\x1b\\')
  }

  const reset = () => {
    prevFrame = []
    // Hard clear standard text, move cursor home, and evict all graphics
    stdout.write('\x1b_Ga=d,d=a,q=2\x1b\\\x1b[2J\x1b[H')
  }

  const invalidate = () => {
    prevFrame = []
  }

  return { draw, clear, reset, invalidate }
}

module.exports = {
  ScreenRenderer,
}
