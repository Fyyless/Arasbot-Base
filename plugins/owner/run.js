// plugins/owner/run.js

import { runUserCode } from '../../lib/function.js'

const LOOKS_LIKE_TEXT = /^(text\/|application\/(javascript|json|x-javascript|typescript))/i

function cleanCodeFences(code) {
  if (!code) return ''
  let cleaned = code.trim()
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```[a-zA-Z0-9_-]*\s*\n?/, '').replace(/\n?```$/, '').trim()
  }
  // Strip leading eval / exec prefixes jika dicopas dari eval atau CRM snippet (misal: "=> ", "> ", "$ ")
  if (cleaned.startsWith('=>')) {
    cleaned = cleaned.slice(2).trim()
  } else if (cleaned.startsWith('>') || cleaned.startsWith('$')) {
    cleaned = cleaned.slice(1).trim()
  }
  return cleaned
}

async function getCode(m) {
  const q = m.quoted

  // 1. Jika me-reply document file
  if (q && (q.mediaType === 'document' || q.type === 'documentMessage')) {
    const mime = q.mime || ''
    if (mime && !LOOKS_LIKE_TEXT.test(mime)) {
      console.warn(`[RUN] mimetype "${mime}" gak biasa buat code, tetap dicoba dibaca sebagai teks.`)
    }

    let bytes
    try {
      bytes = typeof q.download === 'function' ? await q.download() : null
    } catch (err) {
      return { error: `Gagal download document: ${err?.message || err}` }
    }

    if (!bytes) return { error: 'Gagal mengunduh file document yang di-reply.' }
    const text = Buffer.from(bytes).toString('utf8')
    if (!text.trim()) return { error: 'File yang di-reply kosong.' }
    return { code: cleanCodeFences(text) }
  }

  // 2. Jika me-reply media selain dokumen
  if (q?.isMedia) {
    return { error: `Tipe media \`${q.mediaType}\` tidak didukung untuk di-run. Reply pesan teks atau file dokumen kode.` }
  }

  // 3. Jika me-reply pesan teks
  if (q?.text && q.text.trim()) {
    return { code: cleanCodeFences(q.text) }
  }

  // 4. Jika user mengetik langsung: .run <code>
  const directText = m.text.slice(m.prefix.length + m.command.length).trim()
  if (directText) {
    return { code: cleanCodeFences(directText) }
  }

  return { error: 'Reply pesan atau file kode yang ingin di-run!\n\nContoh:\n• Reply pesan berisi kode dengan `.run`\n• Atau ketik langsung: `.run console.log("tes")`' }
}

export default {
  command: 'run',
  alias: ['runcode', 'runfile', 'execfile'],
  category: 'owner',
  description: 'Menjalankan kode JavaScript dari pesan yang di-reply atau argumen langsung.',
  help: '<code> atau reply kode',
  onlyOwner: true,

  async execute(m, { client }) {
    const { code, error } = await getCode(m)
    if (error) return m.reply(`❌ ${error}`)
    if (!code) return m.reply('❌ Kode kosong.')

    try {
      const output = await runUserCode(code, m, client)
      return m.reply(output)
    } catch (err) {
      return m.reply(`❌ Kode gagal dijalankan: ${err?.message || err}`)
    }
  }
}

