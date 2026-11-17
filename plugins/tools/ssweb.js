export default {
    command: 'ssweb',
    alias: ['screenshotweb', 'ssweb'],
    category: 'tools',
    description: 'Mengambil screenshot dari halaman web yang diberikan.',

    async execute(m, { client, args }) {
        const input = args[0]
        const device = args[1] || 'desktop'.toLocaleLowerCase() // Default device is 'desktop'
        const devices = ['desktop', 'tablet', 'phone']
        
        if (!input) {
            return m.reply(
                `Hmph! Masukkan URL halaman web yang ingin diambil screenshot-nya, baka! 😤💢\n\n` +
                `• Contoh: \`${m.prefix}${m.command} https://www.example.com\`\n` +
                `• Pilihan device: ${devices.join(', ')}\n` +
                `• Contoh dengan device: \`${m.prefix}${m.command} https://www.example.com phone\``
            )
        }
        
        if (device && !devices.includes(device)) {
            return m.reply(
                `Ugh... device yang kamu pilih nggak valid, baka! 😤💢\n\n` +
                `• Pilihan device: ${devices.join(', ')}\n` +
                `• Contoh: \`${m.prefix}${m.command} https://www.example.com phone\``
            )
        }  

        const hashSchema = /^[a-z][a-z0-9=.-]*:\/\//i.test(input)
        let parsed
        try {
            parsed = new URL(hashSchema ? input : `https://${input}`)
        } catch (err) {
            return m.reply('Ugh... URL yang kamu masukkan nggak valid, baka! 😤💢')
        }

        if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) {
            return m.reply('Ugh... URL yang kamu masukkan nggak valid, baka! 😤💢')
        }

        try {
            const params = new URLSearchParams({ url: parsed.href, download: 'true' })
            if (device) params.set('device', device)

            const apiUrl = `https://api.arasbot.my.id/api/tools/screenshot?${params.toString()}`
            const res = await fetch(apiUrl, {
                signal: AbortSignal.timeout(20000)
            })

            if (!res.ok) {
                throw new Error(`API error: ${res.status} ${res.statusText}`)
            }

            const mimeType = res.headers.get('content-type') || ''
            if (!mimeType.startsWith('image/')) {
                throw new Error(`API error: Unexpected content type ${mimeType}`)
            }

            const imageBuffer = Buffer.from(await res.arrayBuffer())

            await client.message.send(m.chat, {
                type: 'image',
                media: imageBuffer,
                caption: `Hmph! Nih hasil screenshot halaman web yang kamu minta, baka! 😤✨\n\n• URL: ${parsed.href}\n• Device: ${device}`
            }, { quote: m.raw })
        } catch (err) {
            console.error('[SSWEB ERROR]', err)
            return m.reply('Ugh... gagal mengambil screenshot halaman web! Coba lagi beberapa saat lagi ya! 💥😣')
        }
    }
}