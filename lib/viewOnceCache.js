// lib/viewOnceCache.js
// Port dari implementasi Baileys (downloadContentFromMessage + normalizeMessageContent)
// ke zapo-js. Media view-once di-download begitu pesan MASUK, lalu disimpan di memory
// supaya .rvo tetap bisa membuka walaupun server sudah strip / kedaluwarsa.
//
// Tidak ada dependency @whiskeysockets/baileys di project ini — download memakai
// client.message.downloadBytes({ [kind]: node }, { maxBytes }).

const MAX_ITEMS = 60
const MAX_BYTES = 40 * 1024 * 1024 // satu berkas
const MAX_TOTAL = 160 * 1024 * 1024 // total cache
const TTL = 6 * 60 * 60 * 1000
const KINDS = [
	'imageMessage',
	'videoMessage',
	'ptvMessage',
	'audioMessage',
	'documentMessage',
	'stickerMessage'
]

const cache = new Map() // id -> { buf, kind, mime, caption, ptt, seconds, at, size }
const inflight = new Map() // id -> Promise
let total = 0

// Buka wrapper view-once / ephemeral (bisa bertingkat, tergantung versi WA).
export function unwrapVO(message) {
	if (!message) return null
	let m = message
	for (let i = 0; i < 6 && m; i++) {
		const inner =
			m.viewOnceMessage?.message ||
			m.viewOnceMessageV2?.message ||
			m.viewOnceMessageV2Extension?.message ||
			m.ephemeralMessage?.message ||
			m.documentWithCaptionMessage?.message ||
			m.editedMessage?.message
		if (!inner) break
		m = inner
	}
	for (const kind of KINDS) {
		const node = m[kind]
		if (!node) continue
		const flagged = Boolean(
			node.viewOnce ||
			message.viewOnceMessage ||
			message.viewOnceMessageV2 ||
			message.viewOnceMessageV2Extension
		)
		return { kind, node, flagged }
	}
	return null
}

const evict = () => {
	const now = Date.now()
	for (const [id, value] of cache) {
		if (now - value.at > TTL) {
			total -= value.size
			cache.delete(id)
		}
	}
	while ((cache.size > MAX_ITEMS || total > MAX_TOTAL) && cache.size) {
		const id = cache.keys().next().value
		total -= cache.get(id).size
		cache.delete(id)
	}
}

async function downloadNode(client, kind, node) {
	if (typeof client?.message?.downloadBytes !== 'function') {
		throw new Error('client.message.downloadBytes tidak tersedia')
	}
	const bytes = await client.message.downloadBytes(
		{ [kind]: node },
		{ maxBytes: MAX_BYTES }
	)
	if (!bytes || !bytes.length) throw new Error('media kosong')
	return Buffer.from(bytes)
}

const store = (id, kind, node, buf, chat) => {
	cache.set(id, {
		buf,
		kind,
		chat: chat || null,
		mime: node.mimetype,
		caption: node.caption || '',
		ptt: Boolean(node.ptt),
		seconds: node.seconds,
		at: Date.now(),
		size: buf.length
	})
	total += buf.length
	evict()
}

// Dipanggil untuk setiap pesan masuk. Tidak pernah melempar error.
export function capture(client, msg) {
	try {
		const id = msg?.key?.id
		if (!id || cache.has(id) || inflight.has(id)) return undefined
		const vo = unwrapVO(msg?.message)
		if (!vo || !vo.flagged) return undefined
		const chat = msg?.key?.remoteJid || null
		console.log('[VO CACHE] capture', JSON.stringify({
			id,
			chat,
			kind: vo.kind,
			directPath: Boolean(vo.node.directPath),
			mediaKey: Boolean(vo.node.mediaKey)
		}))
		const promise = downloadNode(client, vo.kind, vo.node)
			.then((buf) => {
				store(id, vo.kind, vo.node, buf, chat)
				console.log('[VO CACHE] tersimpan', id, buf.length)
			})
			.catch((err) => {
				console.log('[VO CACHE] download gagal', id, err?.message || err)
			})
			.finally(() => inflight.delete(id))
		inflight.set(id, promise)
		return promise
	} catch {
		return undefined
	}
}

// Cari media view-once dari pesan yang di-reply.
// Mengembalikan { buf, kind, mime, caption, ptt } atau null.
export async function find(client, msg) {
	try {
		const content = msg?.message
		const ctx =
			content?.extendedTextMessage?.contextInfo ||
			Object.values(content || {}).map((value) => value?.contextInfo).find(Boolean) ||
			unwrapVO(content)?.node?.contextInfo ||
			null
		const id = ctx?.stanzaId

		if (id) {
			if (inflight.has(id)) await inflight.get(id)
			if (cache.has(id)) return cache.get(id)
		}

		const quoted = ctx?.quotedMessage
		if (!quoted) return null
		const vo = unwrapVO(quoted)
		if (!vo) return null
		try {
			const buf = await downloadNode(client, vo.kind, vo.node)
			if (id) store(id, vo.kind, vo.node, buf, msg?.key?.remoteJid || null)
			return {
				buf,
				kind: vo.kind,
				mime: vo.node.mimetype,
				caption: vo.node.caption || '',
				ptt: Boolean(vo.node.ptt)
			}
		} catch {
			return null
		}
	} catch {
		return null
	}
}

// Fallback kalau stanzaId ter-strip dari quoted message: ambil view-once
// terakhir yang berhasil didownload di chat yang sama.
export function findRecent(chatJid) {
	if (!chatJid) return null
	const now = Date.now()
	const entries = [...cache.entries()]
		.filter(([id, value]) => value.chat === chatJid && now - value.at <= TTL)
		.sort((a, b) => b[1].at - a[1].at)
	return entries.length ? entries[0][1] : null
}

export function cacheSize() {
	return cache.size
}

setInterval(evict, 10 * 60 * 1000).unref?.()
