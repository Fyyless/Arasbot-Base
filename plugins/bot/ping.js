// plugins/bot/ping.js

export default {
  command: 'ping',
  alias: ['p', 'test'],
  category: 'bot',
  description: 'Mengecek latency dan status aktif bot.',

  async execute(m) {
    const start = Date.now()
    const msgTimestamp = m.timestamp ? (m.timestamp > 1e12 ? m.timestamp : m.timestamp * 1000) : start
    const latency = Math.max(1, start - msgTimestamp)

    await m.reply(`Hmph! Aku masih online kok, jangan bawel manggil-manggil terus ya! 😤💢\n\n⚡ *Latency:* \`${latency}ms\`\n_B-bukan karena aku peduli sama kamu ya! 🙈_`)
  }
}

