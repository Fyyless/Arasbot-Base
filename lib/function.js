// lib/function.js

import util from 'util'
import path from 'path'
import crypto from 'crypto'
import chalk from 'chalk'
import { createRequire } from 'module'
import { parsePhoneJid, proto } from 'zapo-js'
import { config } from '../settings.js'
import { Button, AIRich } from './messageBuilder.js'

const require = createRequire(import.meta.url)
const MAX_OUTPUT_LENGTH = 20000
const MAX_ERROR_LENGTH = 3000

function formatEvalObject(value) {
  return util.inspect(value, {
    colors: false,
    depth: 4,
    getters: false,
    compact: false,
    maxArrayLength: 100,
    maxStringLength: 2000
  })
}

export function transformImports(code) {
  let result = code

  result = result.replace(/import\s*\*\s*as\s+(\w+)\s+from\s+['"]([^'"]+)['"];?/g, `const $1 = await importModule('$2');`)
  result = result.replace(/import\s+(\w+)\s*,\s*\{([^}]+)\}\s*from\s+['"]([^'"]+)['"];?/g, `const { default: $1, $2 } = await importModule('$3');`)
  result = result.replace(/import\s+(\w+)\s+from\s+['"]([^'"]+)['"];?/g, `const $1 = (await importModule('$2')).default;`)
  result = result.replace(/import\s*\{\s*([^}]+)\s*\}\s*from\s+['"]([^'"]+)['"];?/g, `const { $1 } = await importModule('$2');`)
  result = result.replace(/^export\s+(default\s+)?/gm, '')
  result = result.replace(/^export\s+\{[^}]*\};?\s*$/gm, '')

  return result
}

export function createFakeConsole() {
  const consoleOutput = []
  const format = (...args) => args.map((arg) =>
    typeof arg === 'object' && arg !== null
      ? util.inspect(arg, { depth: 3, colors: false })
      : String(arg)
  ).join(' ')
  const write = (method, args) => {
    consoleOutput.push(format(...args))
    console[method](...args)
  }
  return {
    consoleOutput,
    fakeConsole: {
      log: (...args) => write('log', args),
      error: (...args) => write('error', args),
      warn: (...args) => write('warn', args)
    }
  }
}

export function formatEvalResult(evaled, consoleOutput) {
  let output = ''
  if (consoleOutput.length > 0) output += `📜 Console:\n${consoleOutput.join('\n')}\n\n`
  if (evaled === undefined) {
    if (consoleOutput.length === 0) output += 'undefined'
  } else if (evaled === null) output += 'null'
  else if (Buffer.isBuffer(evaled)) output += `<Buffer ${evaled.length} bytes>\n${evaled.slice(0, 200).toString('utf8')}`
  else if (typeof evaled === 'object') output += formatEvalObject(evaled)
  else if (typeof evaled === 'function') output += util.inspect(evaled, { depth: 4, colors: false })
  else output += String(evaled)
  if (!output.trim()) output = 'Selesai (No Output)'
  return output.length > MAX_OUTPUT_LENGTH ? output.slice(0, MAX_OUTPUT_LENGTH) + '\n... (truncated)' : output
}

export function formatEvalError(err) {
  let errText = err?.stack || err?.message || String(err)
  if (errText.length > MAX_ERROR_LENGTH) errText = errText.slice(0, MAX_ERROR_LENGTH) + '\n... (truncated)'
  return errText
}

export async function executeAsyncCode(code, context) {
  const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor
  const names = Object.keys(context)
  const values = Object.values(context)

  // 1. Coba bungkus langsung dengan return (untuk single expression seperti "1 + 1" atau "await client.message.send(...);")
  const exprCode = code.trim().replace(/;\s*$/, '')
  let compiledFn = null
  if (exprCode) {
    try {
      compiledFn = new AsyncFunction(...names, `return (\n${exprCode}\n)`)
    } catch {}
  }
  if (compiledFn) {
    return await compiledFn(...values)
  }

  // 2. Untuk multi-statement / multi-line, coba pasang return di statement terakhir
  const lines = code.trim().split('\n')
  if (lines.length > 1) {
    const lastLine = lines[lines.length - 1].trim().replace(/;\s*$/, '')
    const nonReturnablePrefixes = ['return ', 'const ', 'let ', 'var ', '//', '/*', 'import ', 'export ', 'throw ', 'if ', 'for ', 'while ', 'switch ', 'function ', 'class ']
    if (lastLine && !nonReturnablePrefixes.some(p => lastLine.startsWith(p))) {
      try {
        const modifiedCode = [...lines.slice(0, -1), `return (\n${lastLine}\n)`].join('\n')
        compiledFn = new AsyncFunction(...names, modifiedCode)
      } catch {}
      if (compiledFn) {
        return await compiledFn(...values)
      }
    }
  } else if (code.includes(';')) {
    const lastSemicolon = code.lastIndexOf(';')
    const before = code.slice(0, lastSemicolon + 1)
    const lastPart = code.slice(lastSemicolon + 1).trim()
    if (lastPart && !['return ', 'const ', 'let ', 'var '].some(p => lastPart.startsWith(p))) {
      try {
        const modifiedCode = `${before}\nreturn (\n${lastPart}\n)`
        compiledFn = new AsyncFunction(...names, modifiedCode)
      } catch {}
      if (compiledFn) {
        return await compiledFn(...values)
      }
    }
  }

  // 3. Fallback: jalankan kode apa adanya
  const fn = new AsyncFunction(...names, code)
  return await fn(...values)
}

export function buildEvalContext(m, client) {
  const creds = client?.getCredentials?.()
  return {
    m,
    client,
    quoted: m?.quoted,
    q: m?.quoted,
    jid: m?.chat,
    chat: m?.chat,
    sender: m?.sender,
    me: creds?.meJid || null,
    crmstore: global.crmstore,
    proto,
    Button,
    AIRich,
    process,
    Buffer,
    crypto,
    require,
    importModule: (spec) => import(spec),
    util,
    config
  }
}

export async function runUserCode(code, m, client) {
  const { consoleOutput, fakeConsole } = createFakeConsole()

  // Bersihkan code block markdown jika ada
  let cleanedCode = (code || '').trim()
  if (cleanedCode.startsWith('```')) {
    cleanedCode = cleanedCode.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, '').replace(/\n?```$/, '').trim()
  }
  // Strip leading eval / exec prefixes jika dicopas dari eval atau CRM snippet (misal: "=> ", "> ", "$ ")
  if (cleanedCode.startsWith('=>')) {
    cleanedCode = cleanedCode.slice(2).trim()
  } else if (cleanedCode.startsWith('>') || cleanedCode.startsWith('$')) {
    cleanedCode = cleanedCode.slice(1).trim()
  }

  try {
    const result = await executeAsyncCode(transformImports(cleanedCode), {
      ...buildEvalContext(m, client),
      console: fakeConsole,
      __dirname: process.cwd(),
      __filename: '[eval]'
    })
    return '\n' + formatEvalResult(result, consoleOutput) + '\n'
  } catch (err) {
    return `Error:\n\`\`\`js\n${formatEvalError(err)}\n\`\`\``
  }
}
