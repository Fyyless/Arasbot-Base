// lib/messageInterceptor.js

import { config } from '../settings.js'
import { getLinkPreviewThumbnail } from './utils.js'

/**
 * Memasang global interceptor pada sock.message.send
 * Mengubah pesan teks biasa menjadi Rich Link Preview Card + Forward Newsletter,
 * dan menyematkan Forward Newsletter badge pada pesan media (gambar, video, dokumen, audio),
 * kecuali pesan diberi opsi { plain: true } atau merupakan pesan internal/khusus.
 *
 * @param {import('zapo-js').WaClient} sock
 */
export function installMessageInterceptor(sock) {
  if (!sock?.message?.send || sock.__messageInterceptorInstalled) return
  sock.__messageInterceptorInstalled = true

  const originalSend = sock.message.send.bind(sock.message)

  // Prefetch thumbnail saat inisialisasi agar respon pertama instan
  if (config.linkPreview?.enabled !== false && config.linkPreview?.thumbUrl) {
    getLinkPreviewThumbnail(config.linkPreview.thumbUrl).catch(() => {})
  }

  sock.message.send = async (to, content, options = {}) => {
    const recipient = String(to || '')

    // 1. Abaikan channel newsletter, status broadcast, opsi plain, selective relay, atau message edit
    if (
      recipient.endsWith('@newsletter') ||
      recipient === 'status@broadcast' ||
      options.plain === true ||
      options.selectiveTargets ||
      options.editKey
    ) {
      const { plain, ...restOptions } = options
      return originalSend(to, content, restOptions)
    }

    // 2. Abaikan pesan dengan fake quote newsletter captcha (antibot)
    if (options.quote?.message?.newsletterAdminInviteMessage) {
      return originalSend(to, content, options)
    }

    // 3. Abaikan protokol interaktif/sistem (reaksi, revoke, poll, sticker, pin)
    if (content && typeof content === 'object') {
      const specialTypes = [
        'reaction',
        'revoke',
        'pin',
        'poll',
        'poll-vote',
        'sticker',
        'sticker-pack'
      ]
      if (
        specialTypes.includes(content.type) ||
        content.protocolMessage ||
        content.reactionMessage ||
        content.stickerMessage
      ) {
        return originalSend(to, content, options)
      }
    }

    const lp = config.linkPreview || {}
    const ns = config.newsletter || {}

    const rawNewsletter = (ns.enabled !== false && ns.jid) ? {
      forwardedNewsletterMessageInfo: {
        newsletterJid: ns.jid,
        newsletterName: ns.name || config.botName || 'Arasbot',
        serverMessageId: ns.serverMessageId || 1
      }
    } : {}

    const isString = typeof content === 'string'
    const isTextType = content && typeof content === 'object' && content.type === 'text' && typeof content.text === 'string'
    const isConv = content && typeof content === 'object' && typeof content.conversation === 'string'
    const isExtText = content && typeof content === 'object' && content.extendedTextMessage && !content.extendedTextMessage.matchedText

    const isText = isString || isTextType || isConv || isExtText

    // 4. Transformasi Pesan Teks -> Rich Link Preview Card + Forward Newsletter
    if (isText) {
      const rawText = isString ? content : (content.text || content.conversation || content.extendedTextMessage?.text || '')
      const linkUrl = lp.linkUrl || 'https://github.com/VenzioLux'

      // WhatsApp mobile WAJIB memiliki URL di dalam string `text` agar Linkify client merender kartu preview
      const hasUrl = rawText.includes(linkUrl)
      const text = (lp.enabled !== false && !hasUrl) ? `${linkUrl}\n\n${rawText}` : rawText

      let thumb = null
      if (lp.enabled !== false && lp.thumbUrl) {
        try {
          thumb = await getLinkPreviewThumbnail(lp.thumbUrl)
        } catch {}
      }

      const transformedContent = {
        extendedTextMessage: {
          text,
          ...(lp.enabled !== false ? {
            matchedText: linkUrl,
            canonicalUrl: linkUrl,
            title: lp.title || 'Arasbot',
            description: lp.description || '',
            ...(thumb ? { jpegThumbnail: thumb } : {})
          } : {})
        }
      }

      const transformedOptions = {
        ...options,
        forward: options.forward !== undefined ? options.forward : (ns.enabled !== false && ns.jid ? { score: 1 } : undefined),
        contextInfo: {
          raw: {
            ...rawNewsletter,
            ...(options.contextInfo?.raw || {})
          },
          ...options.contextInfo
        }
      }

      return originalSend(to, transformedContent, transformedOptions)
    }

    // 5. Jika sudah berbentuk rich link card, pastikan URL & newsletter forward tetap terpasang
    if (content?.extendedTextMessage?.matchedText) {
      const et = content.extendedTextMessage
      if (typeof et.text === 'string' && !et.text.includes(et.matchedText)) {
        et.text = `${et.matchedText}\n\n${et.text}`
      }
      if (ns.enabled !== false && ns.jid) {
        const transformedOptions = {
          ...options,
          forward: options.forward !== undefined ? options.forward : { score: 1 },
          contextInfo: {
            raw: {
              ...rawNewsletter,
              ...(options.contextInfo?.raw || {})
            },
            ...options.contextInfo
          }
        }
        return originalSend(to, content, transformedOptions)
      }
    }

    // 6. Transformasi Pesan Media (Gambar, Video, Dokumen, Audio) -> Sematkan Forward Newsletter
    const isMedia = content && typeof content === 'object' && (
      ['image', 'video', 'document', 'audio'].includes(content.type) ||
      content.imageMessage || content.videoMessage || content.documentMessage || content.audioMessage
    )

    if (isMedia && ns.enabled !== false && ns.jid) {
      const transformedOptions = {
        ...options,
        forward: options.forward !== undefined ? options.forward : { score: 1 },
        contextInfo: {
          raw: {
            ...rawNewsletter,
            ...(options.contextInfo?.raw || {})
          },
          ...options.contextInfo
        }
      }
      return originalSend(to, content, transformedOptions)
    }

    // 7. Transformasi Pesan Interaktif (Button, Carousel, AIRich) -> Sematkan Forward Newsletter
    const interactive =
      content?.interactiveMessage ||
      content?.viewOnceMessage?.message?.interactiveMessage ||
      content?.documentWithCaptionMessage?.message?.interactiveMessage ||
      content?.buttonsMessage ||
      content?.templateMessage?.hydratedTemplate ||
      content?.templateMessage?.hydratedFourRowTemplate

    if (interactive && ns.enabled !== false && ns.jid) {
      interactive.contextInfo = {
        forwardingScore: 1,
        isForwarded: true,
        ...rawNewsletter,
        ...(interactive.contextInfo || {})
      }

      const transformedOptions = {
        ...options,
        forward: options.forward !== undefined ? options.forward : { score: 1 },
        contextInfo: {
          raw: {
            ...rawNewsletter,
            ...(options.contextInfo?.raw || {})
          },
          ...options.contextInfo
        }
      }

      return originalSend(to, content, transformedOptions)
    }

    return originalSend(to, content, options)
  }
}
