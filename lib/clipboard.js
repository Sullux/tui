// Clipboard output via OSC 52, optional OS binary fallback, and onCopy event dispatch
const { spawn } = require('node:child_process')

const writeOsc52 = (stdout, text) => {
  if (!stdout || typeof stdout.write !== 'function') return
  const encoded = Buffer.from(String(text), 'utf8').toString('base64')
  stdout.write(`\x1b]52;c;${encoded}\x07`)
}

const osClipboardCommands = (platform = process.platform) => {
  if (platform === 'darwin') return [['pbcopy', []]]
  if (platform === 'linux') {
    return [
      ['wl-copy', []],
      ['xclip', ['-selection', 'clipboard']],
      ['xsel', ['--clipboard', '--input']],
    ]
  }
  return []
}

const spawnClipboardFallback = (text, spawnFn = spawn, platform = process.platform) => {
  const candidates = osClipboardCommands(platform)
  const tryAt = (idx) => {
    if (idx >= candidates.length) return
    const [cmd, args] = candidates[idx]
    try {
      const child = spawnFn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'], detached: true })
      child.on('error', () => tryAt(idx + 1))
      if (child.stdin) {
        child.stdin.on('error', () => {})
        child.stdin.end(String(text))
      }
      if (typeof child.unref === 'function') child.unref()
    } catch (_) {
      tryAt(idx + 1)
    }
  }
  tryAt(0)
}

const copyTextToClipboard = ({ text, meta, stdout, options = {}, ctx, root }) => {
  if (typeof options.copyToClipboard === 'function') {
    options.copyToClipboard(text, meta)
  } else {
    if (options.osc52 !== false) {
      writeOsc52(stdout, text)
    }
    const shouldFallback = options.clipboardFallback === true || (
      options.clipboardFallback !== false &&
      stdout === process.stdout &&
      !process.env.SSH_TTY
    )
    if (shouldFallback) {
      spawnClipboardFallback(text)
    }
  }

  if (typeof options.onCopy === 'function') {
    options.onCopy(ctx, meta)
  }
  if (root && typeof root.onCopy === 'function') {
    root.onCopy(ctx, meta)
  }
}

module.exports = {
  writeOsc52,
  spawnClipboardFallback,
  copyTextToClipboard,
}
