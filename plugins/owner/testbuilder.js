// plugins/tools/testbuilder.js

import { Button, Carousel, AIRich } from '../../lib/messageBuilder.js'

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export default {
  command: 'testbuilder',
  alias: ['btn', 'builder', 'tour'],
  category: 'tools',
  description: 'Contoh & pengujian lengkap MessageBuilder V4.7 (Button, Carousel, Live Tour AIRich)',

  async execute(m, { client, args }) {
    const type = (args[0] || 'button').toLowerCase()

    // ─────────────────────────────────────────────────────────────
    // 1. TOUR LENGKAP: MessageBuilderV4.7_Example-Code.js
    // Menampilkan kemampuan live edit dinamis pesan Meta AI Rich
    // ─────────────────────────────────────────────────────────────
    if (type === 'tour' || type === 'full') {
      const rich = new AIRich(client)
        .setTitle('MessageBuilderV4.7')
        .addText('Hey! Welcome to [MessageBuilderV4.7](https://gist.github.com/ValdazGT) 👋', { id: 'intro' })
        .setFooter('Built with MessageBuilderV4.7')

      await rich.send(m.chat)
      await delay(1500)

      rich.addText('This is a live tour of MessageBuilderV4.7. Everything below will be built directly into this message.', { insertAt: 'intro', id: 'welcome' })
      rich.addSuggest(['MessageBuilderV4.7', 'Dynamic AIRich', 'NIXCODE'])
      await rich.sendEdit()
      await delay(1800)

      rich.addText('First, loading states. The item appears first, then gets replaced when the content is ready.', { insertAt: 'welcome', id: 'loading_intro' })
      await rich.sendEdit()
      await delay(1500)

      rich.addImage('', {
        status: 'GENERATING',
        update_text: 'Generating image...',
        insertAt: 'loading_intro',
        id: 'image1',
      })
      await rich.sendEdit()
      await delay(2500)

      rich.addImage('https://cdn.ornzora.eu.cc/2a639cd2-5c33-49e3-982f-77f471c9313f-FIORA.jpg', { replace: 'image1' })
      await rich.sendEdit()
      await delay(2000)

      rich.addText('Video supports the same loading → replace flow.', { insertAt: 'image1', id: 'video_intro' })
      await rich.sendEdit()
      await delay(1500)

      rich.addVideo('', {
        status: 'GENERATING',
        estimatedTime: 3000,
        insertAt: 'video_intro',
        id: 'video1',
      })
      await rich.sendEdit()
      await delay(3000)

      rich.addVideo('https://cdn.ornzora.eu.cc/3bb12237-2365-4a76-a4e2-635faea6d54c-FIORA.mp4', { replace: 'video1' })
      await rich.sendEdit()
      await delay(2000)

      rich.addText('Now for code blocks with syntax highlighting.', { insertAt: 'video1', id: 'code_intro' })
      await rich.sendEdit()
      await delay(1200)

      rich.addCode(
        'javascript',
        `function greet(name) {
  return \`Hello, \${name}!\`
}

greet('Nixel')`,
        { insertAt: 'code_intro', id: 'code1' }
      )
      await rich.sendEdit()
      await delay(2500)

      rich.addText('Tables are supported too.', { insertAt: 'code1', id: 'table_intro' })
      await rich.sendEdit()
      await delay(1200)

      rich.addTable(
        [
          ['Name', 'Role'],
          ['[Nixel](https://nixel.dev/)', 'Developer'],
          ['Fiora Sylvie', 'Assistant'],
        ],
        {
          insertAt: 'table_intro',
          id: 'table1',
        }
      )
      await rich.sendEdit()
      await delay(2500)

      rich.addText('You can also build content in another AIRich instance and reuse its items.', { insertAt: 'table1', id: 'mix_intro' })
      await rich.sendEdit()
      await delay(1800)

      const items = new AIRich(client)
        .addProduct({
          title: 'NIXCODE',
          brand: 'Nixel',
          price: 'MessageBuilderV4.7',
          product_url: 'https://gist.github.com/ValdazGT',
          image_url: 'https://cdn.ornzora.eu.cc/2a639cd2-5c33-49e3-982f-77f471c9313f-FIORA.jpg',
        })
        .addPost({
          profile: 'https://cdn.ornzora.eu.cc/bd0d65c6-8a44-4418-8d40-ae0ac00a2386-FIORA.jpg',
          title: 'Behind the build',
          username: 'nixel.dev',
          verified: true,
          caption: 'Built separately, then mixed into another AIRich message.',
          thumbnail: 'https://cdn.ornzora.eu.cc/69551181-48c0-4466-b22d-235a93db8a63-FIORA.jpg',
          url: 'https://nixel.dev/',
          source_app: 'INSTAGRAM',
        })
        .addReels({
          profile: 'https://cdn.ornzora.eu.cc/bd0d65c6-8a44-4418-8d40-ae0ac00a2386-FIORA.jpg',
          username: 'nixel.dev',
          thumbnail: 'https://cdn.ornzora.eu.cc/6b1c1b29-9b80-4cfa-9c57-d008d60e18bc-FIORA.jpg',
          url: 'https://nixel.dev/',
          verified: true,
        }).items

      rich.addText('These cards came from a completely separate AIRich instance.', { insertAt: 'mix_intro', id: 'mix_note' })
      await rich.sendEdit()
      await delay(1500)

      rich.addSection(AIRich.newLayout('HScroll', items), { insertAt: 'mix_note', id: 'mixed_items' })
      await rich.sendEdit()
      await delay(2500)

      rich.addTip('The Product and Post above were created separately, extracted with .items, then inserted here using .addSection().', { insertAt: 'mixed_items', id: 'mix_explain' })
      await rich.sendEdit()
      await delay(2000)

      rich.addText('You can continue building underneath the mixed section normally.', { insertAt: 'mix_explain', id: 'after_mix' })
      await rich.sendEdit()
      await delay(1500)

      rich.addSource(
        [
          {
            icon: 'https://cdn.ornzora.eu.cc/bd0d65c6-8a44-4418-8d40-ae0ac00a2386-FIORA.jpg',
            url: 'https://gist.github.com/ValdazGT/',
            title: 'MessageBuilderV4.7',
            subtitle: 'GitHub Gist · MessageBuilder',
          },
        ],
        {
          insertAt: 'after_mix',
          id: 'source1',
        }
      )
      await rich.sendEdit()
      await delay(1800)

      rich.addReels(
        [
          {
            profile: 'https://cdn.ornzora.eu.cc/bd0d65c6-8a44-4418-8d40-ae0ac00a2386-FIORA.jpg',
            username: 'nixel.dev',
            thumbnail: 'https://cdn.ornzora.eu.cc/2a639cd2-5c33-49e3-982f-77f471c9313f-FIORA.jpg',
            url: 'https://nixel.dev/',
            verified: true,
          },
          {
            profile: 'https://cdn.ornzora.eu.cc/bd0d65c6-8a44-4418-8d40-ae0ac00a2386-FIORA.jpg',
            username: 'nixel.dev',
            thumbnail: 'https://cdn.ornzora.eu.cc/69551181-48c0-4466-b22d-235a93db8a63-FIORA.jpg',
            url: 'https://nixel.dev/',
            verified: true,
          }
        ],
        {
          insertAt: 'source1',
          id: 'reels1',
        }
      )
      await rich.sendEdit()
      await delay(2000)

      rich.addWidget(
        {
          title: 'Quick Actions',
          sections: [],
          actions: [
            {
              label: 'Join Channel',
              kind: 'OTHER',
              state: 'PENDING',
              id: 'channel'
            },
          ],
        },
        {
          insertAt: 'reels1',
          id: 'widget1',
        }
      )
      await rich.sendEdit()
      await delay(2000)

      rich.addFooterAction(
        {
          text: 'Visit Channel',
          url: 'https://whatsapp.com/channel/0029VbCV1ck8fewpdNb2TY2k',
        },
        {
          id: 'footer1',
        }
      )
      await rich.sendEdit()
      await delay(2000)

      rich.addMetadata('That is the basic workflow: create, insert, replace, mix, and continue building downward in the same editable message.', { id: 'cleanup_intro', insertAt: 'reels1' })
      await rich.sendEdit()
      await delay(2500)

      rich.delete('cleanup_intro')
      await rich.sendEdit()
      await delay(400)

      rich.addText(
        'That’s the full MessageBuilderV4.7 tour — built live, edited live, and mixed from separate AIRich instances. 🚀\n\nFor more example code, check it out [here](https://gist.github.com/ValdazGT/adc8b767a082d18d12ff3e7f01b78651).',
        { insertAt: 'widget1', id: 'final' }
      )
      return rich.sendEdit()
    }

    // ─────────────────────────────────────────────────────────────
    // 2. CAROUSEL CARDS
    // ─────────────────────────────────────────────────────────────
    if (type === 'carousel') {
      const carousel = new Carousel(client)
      carousel.setBody('Ini adalah contoh pesan Carousel interaktif')
      carousel.setFooter('Arasbot Carousel')

      const card1 = await new Button(client)
        .setTitle('Produk 1')
        .setBody('Detail item pertama yang menarik')
        .setFooter('Rp 50.000')
        .setImage('https://placehold.co/600x400/png')
        .addButton('quick_reply', {
          display_text: 'Beli Produk 1',
          id: '.testbuilder button'
        })
        .addButton('cta_url', {
          display_text: 'Kunjungi Website',
          url: 'https://whatsapp.com'
        })
        .toCard()

      const card2 = await new Button(client)
        .setTitle('Produk 2')
        .setBody('Detail item kedua yang tidak kalah seru')
        .setFooter('Rp 75.000')
        .setImage('https://placehold.co/600x400/png')
        .addButton('quick_reply', {
          display_text: 'Beli Produk 2',
          id: '.testbuilder ai'
        })
        .addButton('cta_copy', {
          display_text: 'Salin Kode Promo',
          copy_code: 'DISCOUNT50'
        })
        .toCard()

      carousel.addCard([card1, card2])
      return carousel.send(m.chat)
    }

    // ─────────────────────────────────────────────────────────────
    // 3. AI RICH RINGKAS
    // ─────────────────────────────────────────────────────────────
    if (type === 'ai') {
      const ai = new AIRich(client)
      ai.setTitle('Meta AI Coding Assistant')
      ai.addText('Halo! Berikut adalah contoh syntax highlighting kode JavaScript:')
      ai.addCode(
        'javascript',
`// Function Menghitung Latency
async function ping(client, chat) {
  const start = Date.now();
  await client.message.send(chat, 'Pong!');
  return Date.now() - start;
}`
      )
      ai.addSuggest(['Mulai Tour Lengkap', 'Coba Carousel', 'Ping Bot'])
      return ai.send(m.chat)
    }

    // ─────────────────────────────────────────────────────────────
    // 4. DEFAULT: NATIVE FLOW BUTTONS
    // ─────────────────────────────────────────────────────────────
    const btn = new Button(client)
    btn.setTitle('🚀 MessageBuilder V4.7 Demo')
    btn.setBody('Pilih mode pengujian MessageBuilder di bawah ini:\n\n1. ▶️ *Tour Lengkap*: Live tour fitur dinamis dari Example Code\n2. 🎠 *Carousel*: Kartu geser gambar interaktif\n3. 🤖 *AI Rich*: Kode block & prompt suggestions\n4. 🏓 *Ping*: Cek latency bot')
    btn.setFooter('Arasbot x Zapo-JS')

    btn.addButton('quick_reply', {
      display_text: '▶️ Tour Lengkap (Live Edit)',
      id: '.testbuilder tour'
    })
    btn.addButton('quick_reply', {
      display_text: '🎠 Coba Carousel',
      id: '.testbuilder carousel'
    })
    btn.addButton('quick_reply', {
      display_text: '🤖 Coba AI Rich',
      id: '.testbuilder ai'
    })
    btn.addButton('quick_reply', {
      display_text: '🏓 Ping Bot',
      id: '.ping'
    })
    btn.addButton('cta_url', {
      display_text: '🌐 GitHub Gist',
      url: 'https://gist.github.com/ValdazGT/adc8b767a082d18d12ff3e7f01b78651'
    })
    btn.addButton('cta_copy', {
      display_text: '📋 Salin Kode Kupon',
      copy_code: 'ARASBOT2026'
    })

    return btn.send(m.chat)
  }
}
