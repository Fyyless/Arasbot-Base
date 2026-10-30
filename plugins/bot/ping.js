// plugins/bot/ping.js

export default {
  command: 'ping',
  alias: ['p', 'test'],
  category: 'bot',
  description: 'Mengecek latency dan status aktif bot.',

  async execute(m, { sock }) {
    const start = Date.now()
    const msg = await m.reply('I-ih tunggu bentar, lagi dicek nih... 😤⏳')
    const latency = Date.now() - start

    await sock.message.send(m.chat, `Hmph! Aku masih online kok, jangan bawel manggil-manggil terus ya! 😤💢\n\n⚡ *Latency:* \`${latency}ms\`\n_B-bukan karena aku peduli sama kamu ya! 🙈_`, {
      editKey: { id: msg.id }
    })
  }
}

