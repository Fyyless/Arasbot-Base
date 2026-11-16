// lib/rpg/catalog.js

export const CLASSES = {
  warrior: {
    id: 'warrior',
    name: 'Warrior',
    title: 'Ksatria Pelindung',
    emoji: '🛡️',
    banner: 'https://placehold.co/600x400/0b0b0d/ffffff/png?text=WARRIOR+CLASS',
    desc: 'HP & Armor tebal. Kuat bertahan di Dungeon & kebal perampok.',
    passiveDesc: 'Durability alat lebih awet 25% & +15% pertahanan anti-rampok.',
    base: { hp: 150, stamina: 100, atk: 16, def: 14, crit: 8 },
    growth: { hp: 24, stamina: 5, atk: 3, def: 3 },
    skill: {
      name: 'Shield Bash',
      emoji: '🛡️💥',
      staminaCost: 15,
      mult: 1.8,
      effect: 'shield',
      desc: 'Menghantam musuh dengan perisai (180% ATK) & mengurangi serangan musuh berikutnya sebesar 50%.'
    }
  },
  assassin: {
    id: 'assassin',
    name: 'Assassin',
    title: 'Bayangan Malam',
    emoji: '🗡️',
    banner: 'https://placehold.co/600x400/0b0b0d/ffffff/png?text=ASSASSIN+CLASS',
    desc: 'Critical & kecepatan mematikan. Ahli menyergap dan merampok.',
    passiveDesc: '+20% peluang sukses merampok (.rampok) & +15% bonus Gold dari monster.',
    base: { hp: 110, stamina: 110, atk: 22, def: 8, crit: 22 },
    growth: { hp: 16, stamina: 6, atk: 5, def: 1 },
    skill: {
      name: 'Shadow Strike',
      emoji: '🗡️⚡',
      staminaCost: 18,
      mult: 2.3,
      effect: 'crit_boost',
      desc: 'Menyergap titik vital musuh (230% ATK) dengan tambahan +50% peluang Critical!'
    }
  },
  mage: {
    id: 'mage',
    name: 'Mage',
    title: 'Penyihir Agung',
    emoji: '🔮',
    banner: 'https://placehold.co/600x400/0b0b0d/ffffff/png?text=MAGE+CLASS',
    desc: 'Ledakan sihir penghancur yang menembus pertahanan lawan.',
    passiveDesc: 'Efek Potion/Makanan +35% lebih kuat & diskon biaya Repair 20%.',
    base: { hp: 100, stamina: 120, atk: 25, def: 7, crit: 14 },
    growth: { hp: 15, stamina: 8, atk: 6, def: 1 },
    skill: {
      name: 'Arcane Meteor',
      emoji: '☄️🔥',
      staminaCost: 20,
      mult: 2.5,
      effect: 'pierce_def',
      desc: 'Memanggil meteor sihir (250% ATK) yang menembus 60% pertahanan (DEF) musuh!'
    }
  },
  archer: {
    id: 'archer',
    name: 'Archer',
    title: 'Pemburu Elit',
    emoji: '🏹',
    banner: 'https://placehold.co/600x400/0b0b0d/ffffff/png?text=ARCHER+CLASS',
    desc: 'Akurasi tinggi & mata tajam untuk berburu dan mengumpulkan sumber daya.',
    passiveDesc: '+30% ekstra hasil saat Berburu, Mancing, Nambang, & Nebang.',
    base: { hp: 125, stamina: 115, atk: 20, def: 10, crit: 16 },
    growth: { hp: 18, stamina: 6, atk: 4, def: 2 },
    skill: {
      name: 'Piercing Volley',
      emoji: '🏹🌪️',
      staminaCost: 16,
      mult: 2.05,
      effect: 'lifesteal',
      desc: 'Hujan panah beruntun (205% ATK) sekaligus memulihkan HP sebesar 25% dari damage!'
    }
  }
}

export const EVOLVED_CLASSES = {
  warrior: {
    id: 'paladin',
    baseId: 'warrior',
    name: 'Paladin',
    title: 'Ksatria Cahaya',
    emoji: '🛡️⚜️',
    skill: {
      name: 'Divine Aegis',
      emoji: '🛡️✨',
      staminaCost: 15,
      mult: 2.25,
      effect: 'shield_heal',
      desc: 'Benturan suci (225% ATK), aktifkan Perisai 50%, & memulihkan 12% Max HP!'
    }
  },
  assassin: {
    id: 'shadow_lord',
    baseId: 'assassin',
    name: 'Shadow Lord',
    title: 'Penguasa Bayangan',
    emoji: '🗡️🌑',
    skill: {
      name: 'Phantom Execution',
      emoji: '🗡️💀',
      staminaCost: 18,
      mult: 2.8,
      effect: 'crit_boost',
      critBonus: 65,
      desc: 'Eksekusi senyap (280% ATK) dengan tambahan +65% peluang Critical!'
    }
  },
  mage: {
    id: 'archmage',
    baseId: 'mage',
    name: 'Archmage',
    title: 'Penyihir Agung Abadi',
    emoji: '🔮⚡',
    skill: {
      name: 'Arcane Supernova',
      emoji: '☄️💥',
      staminaCost: 20,
      mult: 3.0,
      effect: 'pierce_def',
      pierceRatio: 0.75,
      desc: 'Ledakan bintang arcane (300% ATK) menembus 75% DEF musuh!'
    }
  },
  archer: {
    id: 'windranger',
    baseId: 'archer',
    name: 'Windranger',
    title: 'Pemburu Badai',
    emoji: '🏹🌪️',
    skill: {
      name: 'Tempest Volley',
      emoji: '🏹⚡',
      staminaCost: 16,
      mult: 2.5,
      effect: 'lifesteal',
      lifestealRatio: 0.35,
      desc: 'Badai anak panah (250% ATK) + mencuri HP sebesar 35% damage!'
    }
  }
}

export function getRebirthRequirement(currentRebirth = 0) {
  const rb = Math.max(0, Math.floor(currentRebirth))
  return {
    nextRebirth: rb + 1,
    minLevel: 15 + (rb * 5),
    goldCost: 25000 * (rb + 1),
    items: rb >= 1
      ? { mythril: 2 * rb, sisik_naga: 1 * rb }
      : {}
  }
}

export const TOOL_SLOTS = {
  weapon: {
    id: 'weapon',
    name: 'Senjata',
    emoji: '⚔️',
    statLabel: 'ATK',
    desc: 'Meningkatkan daya serang (ATK) di Dungeon, Raid, & Duel.'
  },
  armor: {
    id: 'armor',
    name: 'Armor',
    emoji: '🛡️',
    statLabel: 'DEF & HP',
    desc: 'Meningkatkan pertahanan (DEF) dan batas darah (Max HP).'
  },
  pickaxe: {
    id: 'pickaxe',
    name: 'Pickaxe',
    emoji: '⛏️',
    statLabel: 'Mining Power',
    desc: 'Alat wajib untuk .nambang bijih mineral & berlian.'
  },
  fishingrod: {
    id: 'fishingrod',
    name: 'Fishing Rod',
    emoji: '🎣',
    statLabel: 'Fishing Luck',
    desc: 'Alat wajib untuk .mancing ikan & harta karun.'
  },
  axe: {
    id: 'axe',
    name: 'Axe',
    emoji: '🪓',
    statLabel: 'Chopping Power',
    desc: 'Alat wajib untuk .nebang kayu di hutan.'
  }
}

export const TOOL_TIERS = {
  1: {
    tier: 1,
    name: 'Kayu',
    emoji: '🪵',
    maxDur: 60,
    weaponAtk: 8,
    armorDef: 6,
    armorHp: 30,
    gatherBonus: 1.0,
    repairCostPerDur: 3,
    upgradeCost: { gold: 500, items: { wood: 10 } }
  },
  2: {
    tier: 2,
    name: 'Besi',
    emoji: '⛓️',
    maxDur: 100,
    weaponAtk: 20,
    armorDef: 16,
    armorHp: 80,
    gatherBonus: 1.35,
    repairCostPerDur: 6,
    upgradeCost: { gold: 1800, items: { iron: 12, wood: 15, coal: 8 } }
  },
  3: {
    tier: 3,
    name: 'Emas',
    emoji: '🪙',
    maxDur: 150,
    weaponAtk: 42,
    armorDef: 32,
    armorHp: 180,
    gatherBonus: 1.75,
    repairCostPerDur: 10,
    upgradeCost: { gold: 5000, items: { gold_ore: 12, iron: 15, oak_wood: 10 } }
  },
  4: {
    tier: 4,
    name: 'Berlian',
    emoji: '💎',
    maxDur: 220,
    weaponAtk: 78,
    armorDef: 60,
    armorHp: 350,
    gatherBonus: 2.25,
    repairCostPerDur: 16,
    upgradeCost: { gold: 14000, items: { diamond: 10, gold_ore: 15, magic_wood: 8 } }
  },
  5: {
    tier: 5,
    name: 'Mythril',
    emoji: '🔮',
    maxDur: 350,
    weaponAtk: 135,
    armorDef: 105,
    armorHp: 650,
    gatherBonus: 3.0,
    repairCostPerDur: 25,
    upgradeCost: { gold: 38000, items: { mythril: 8, diamond: 12, sisik_naga: 5 } }
  }
}

export const ITEMS = {
  // ── Consumables (Bisa dibeli & dipakai) ──
  potion: {
    id: 'potion',
    name: 'HP Potion',
    emoji: '🧪',
    category: 'consumable',
    buy: 150,
    sell: 75,
    healHp: 90,
    healStamina: 0,
    desc: 'Memulihkan +90 HP.'
  },
  mega_potion: {
    id: 'mega_potion',
    name: 'Mega Potion',
    emoji: '🍷',
    category: 'consumable',
    buy: 420,
    sell: 210,
    healHp: 280,
    healStamina: 0,
    desc: 'Memulihkan +280 HP.'
  },
  energy_drink: {
    id: 'energy_drink',
    name: 'Energy Elixir',
    emoji: '⚡',
    category: 'consumable',
    buy: 200,
    sell: 100,
    healHp: 0,
    healStamina: 55,
    desc: 'Memulihkan +55 Stamina untuk lanjut grinding.'
  },
  steak: {
    id: 'steak',
    name: 'Daging Panggang',
    emoji: '🥩',
    category: 'consumable',
    buy: 220,
    sell: 110,
    healHp: 60,
    healStamina: 35,
    desc: 'Memulihkan +60 HP dan +35 Stamina.'
  },
  bait: {
    id: 'bait',
    name: 'Umpan Pancing',
    emoji: '🪱',
    category: 'consumable',
    buy: 30,
    sell: 15,
    desc: 'Umpan cacing segar untuk .mancing ikan.'
  },
  pet_food: {
    id: 'pet_food',
    name: 'Makanan Pet',
    emoji: '🦴',
    category: 'consumable',
    buy: 120,
    sell: 60,
    desc: 'Makanan bergizi untuk .feed peliharaanmu.'
  },
  energy_surge: {
    id: 'energy_surge',
    name: 'Energy Surge',
    emoji: '⚡💧',
    category: 'consumable',
    buy: 0,
    sell: 240,
    healHp: 0,
    healStamina: 120,
    desc: 'Ramuan alkimia yang memulihkan +120 Stamina seketika.'
  },
  elixir_raja: {
    id: 'elixir_raja',
    name: 'Elixir Raja',
    emoji: '👑✨',
    category: 'consumable',
    buy: 0,
    sell: 650,
    healHp: 600,
    healStamina: 150,
    desc: 'Ramuan legendaris pemulih +600 HP & +150 Stamina sekaligus!'
  },

  // ── Bibit Kebun (Seeds) ──
  herb_seed: {
    id: 'herb_seed',
    name: 'Bibit Herb',
    emoji: '🌱',
    category: 'seed',
    buy: 120,
    sell: 60,
    desc: 'Bibit tanaman obat (panen 10 menit di .kebun).'
  },
  berry_seed: {
    id: 'berry_seed',
    name: 'Bibit Mana Berry',
    emoji: '🫐',
    category: 'seed',
    buy: 260,
    sell: 130,
    desc: 'Bibit buah energi (panen 20 menit di .kebun).'
  },
  spore_seed: {
    id: 'spore_seed',
    name: 'Bibit Jamur Kuno',
    emoji: '🍄',
    category: 'seed',
    buy: 520,
    sell: 260,
    desc: 'Spora jamur langka (panen 35 menit di .kebun).'
  },
  lotus_seed: {
    id: 'lotus_seed',
    name: 'Bibit Bunga Naga',
    emoji: '🌸',
    category: 'seed',
    buy: 1200,
    sell: 600,
    desc: 'Bibit teratai mitos untuk Elixir Raja (panen 60 menit).'
  },

  // ── Hasil Kebun & Alkimia (Herbs) ──
  red_herb: {
    id: 'red_herb',
    name: 'Red Herb',
    emoji: '🌿',
    category: 'herb',
    buy: 0,
    sell: 95,
    desc: 'Daun obat merah bahan racik Mega Potion.'
  },
  mana_berry: {
    id: 'mana_berry',
    name: 'Mana Berry',
    emoji: '🍇',
    category: 'herb',
    buy: 0,
    sell: 190,
    desc: 'Buah kaya mana bahan racik Energy Surge.'
  },
  ancient_spore: {
    id: 'ancient_spore',
    name: 'Jamur Kuno',
    emoji: '🍄',
    category: 'herb',
    buy: 0,
    sell: 380,
    desc: 'Jamur bertuah bahan baku Elixir Raja.'
  },
  dragon_lotus: {
    id: 'dragon_lotus',
    name: 'Dragon Lotus',
    emoji: '🪷',
    category: 'herb',
    buy: 0,
    sell: 900,
    desc: 'Bunga suci naga bahan utama Elixir Raja.'
  },

  // ── Hasil Tambang (Mining Ores) ──
  stone: {
    id: 'stone',
    name: 'Batu Gunung',
    emoji: '🪨',
    category: 'ore',
    buy: 0,
    sell: 25,
    desc: 'Batu biasa hasil menambang.'
  },
  coal: {
    id: 'coal',
    name: 'Batu Bara',
    emoji: '⚫',
    category: 'ore',
    buy: 90,
    sell: 45,
    desc: 'Bahan bakar tungku tempa Blacksmith.'
  },
  iron: {
    id: 'iron',
    name: 'Bijih Besi',
    emoji: '⛓️',
    category: 'ore',
    buy: 180,
    sell: 90,
    desc: 'Logam besi kuat untuk upgrade alat Tier 2.'
  },
  gold_ore: {
    id: 'gold_ore',
    name: 'Bijih Emas',
    emoji: '🪙',
    category: 'ore',
    buy: 400,
    sell: 200,
    desc: 'Logam mulia berkilau untuk upgrade alat Tier 3.'
  },
  diamond: {
    id: 'diamond',
    name: 'Berlian Murni',
    emoji: '💎',
    category: 'ore',
    buy: 1100,
    sell: 550,
    desc: 'Permata langka sangat keras untuk alat Tier 4.'
  },
  mythril: {
    id: 'mythril',
    name: 'Mythril Kuno',
    emoji: '🔮',
    category: 'ore',
    buy: 3000,
    sell: 1400,
    desc: 'Logam legendaris para dewa untuk alat Tier 5.'
  },

  // ── Hasil Tebang Kayu (Wood) ──
  wood: {
    id: 'wood',
    name: 'Kayu Hutan',
    emoji: '🪵',
    category: 'wood',
    buy: 60,
    sell: 30,
    desc: 'Kayu dasar untuk kerajinan dan perbaikan alat.'
  },
  oak_wood: {
    id: 'oak_wood',
    name: 'Kayu Oak Tua',
    emoji: '🌳',
    category: 'wood',
    buy: 150,
    sell: 75,
    desc: 'Kayu keras berkualitas tinggi.'
  },
  magic_wood: {
    id: 'magic_wood',
    name: 'Kayu Pohon Roh',
    emoji: '✨',
    category: 'wood',
    buy: 600,
    sell: 300,
    desc: 'Kayu bercahaya yang dialiri energi mana.'
  },

  // ── Hasil Mancing (Fish) ──
  ikan_kecil: {
    id: 'ikan_kecil',
    name: 'Ikan Teri',
    emoji: '🐟',
    category: 'fish',
    buy: 0,
    sell: 35,
    desc: 'Ikan sungai berukuran kecil.'
  },
  ikan_nila: {
    id: 'ikan_nila',
    name: 'Ikan Nila Merah',
    emoji: '🐠',
    category: 'fish',
    buy: 0,
    sell: 75,
    desc: 'Ikan air tawar yang gurih.'
  },
  kepiting: {
    id: 'kepiting',
    name: 'Kepiting Karang',
    emoji: '🦀',
    category: 'fish',
    buy: 0,
    sell: 135,
    desc: 'Kepiting bercapit besar.'
  },
  ikan_buntal: {
    id: 'ikan_buntal',
    name: 'Ikan Buntal Duri',
    emoji: '🐡',
    category: 'fish',
    buy: 0,
    sell: 240,
    desc: 'Ikan langka yang menggembung saat terancam.'
  },
  ikan_hiu: {
    id: 'ikan_hiu',
    name: 'Hiu Putih',
    emoji: '🦈',
    category: 'fish',
    buy: 0,
    sell: 650,
    desc: 'Predator lautan bernilai jual tinggi!'
  },
  paus_emas: {
    id: 'paus_emas',
    name: 'Paus Emas Samudra',
    emoji: '🐋',
    category: 'fish',
    buy: 0,
    sell: 1800,
    desc: 'Tangkapan mitos penguasa samudra!'
  },

  // ── Hasil Berburu (Hunting Drops) ──
  daging: {
    id: 'daging',
    name: 'Daging Segar',
    emoji: '🍖',
    category: 'hunt',
    buy: 80,
    sell: 40,
    desc: 'Daging hasil buruan, bisa dijual atau dimasak jadi Steak.'
  },
  kulit: {
    id: 'kulit',
    name: 'Kulit Binatang',
    emoji: '📜',
    category: 'hunt',
    buy: 160,
    sell: 80,
    desc: 'Kulit tebal untuk bahan pelapis armor.'
  },
  taring: {
    id: 'taring',
    name: 'Taring Serigala',
    emoji: '🦷',
    category: 'hunt',
    buy: 320,
    sell: 160,
    desc: 'Taring tajam serigala liar.'
  },
  cakar_harimau: {
    id: 'cakar_harimau',
    name: 'Cakar Raja Hutan',
    emoji: '🐾',
    category: 'hunt',
    buy: 0,
    sell: 400,
    desc: 'Cakar mematikan dari predator puncak.'
  },
  sisik_naga: {
    id: 'sisik_naga',
    name: 'Sisik Naga Kuno',
    emoji: '🐉',
    category: 'hunt',
    buy: 2500,
    sell: 1200,
    desc: 'Material terkuat tahan api abadi untuk tempaan Mythril.'
  },

  // ── Crates / Gacha Peti ──
  common_crate: {
    id: 'common_crate',
    name: 'Common Crate',
    emoji: '📦',
    category: 'crate',
    buy: 500,
    sell: 250,
    desc: 'Peti biasa berisi Gold, EXP, & material dasar.'
  },
  rare_crate: {
    id: 'rare_crate',
    name: 'Rare Crate',
    emoji: '🎁',
    category: 'crate',
    buy: 1800,
    sell: 900,
    desc: 'Peti langka berisi Gold melimpah & bijih berharga.'
  },
  mythic_crate: {
    id: 'mythic_crate',
    name: 'Mythic Crate',
    emoji: '🧰',
    category: 'crate',
    buy: 5500,
    sell: 2500,
    desc: 'Peti epik berisi Berlian, Mythril, & ribuan Gold!'
  },
  legendary_crate: {
    id: 'legendary_crate',
    name: 'Legendary Crate',
    emoji: '👑',
    category: 'crate',
    buy: 15000,
    sell: 7000,
    desc: 'Peti kaisar dengan jackpot Mythril, Sisik Naga, & harta karun!'
  }
}

export const CRAFT_RECIPES = {
  steak: {
    id: 'steak',
    resultItem: 'steak',
    resultQty: 1,
    goldCost: 20,
    materials: { daging: 2, wood: 1 },
    desc: 'Masak 2 Daging Segar + 1 Kayu menjadi Daging Panggang (+60 HP, +35 Stamina).'
  },
  potion: {
    id: 'potion',
    resultItem: 'potion',
    resultQty: 2,
    goldCost: 50,
    materials: { ikan_kecil: 2, wood: 1 },
    desc: 'Racik 2 Ikan Teri + 1 Kayu menjadi 2 botol HP Potion.'
  },
  rare_crate: {
    id: 'rare_crate',
    resultItem: 'rare_crate',
    resultQty: 1,
    goldCost: 300,
    materials: { oak_wood: 5, iron: 4, kulit: 3 },
    desc: 'Rakit 1 Rare Crate dari bahan tambang & kayu.'
  },
  mythic_crate: {
    id: 'mythic_crate',
    resultItem: 'mythic_crate',
    resultQty: 1,
    goldCost: 1000,
    materials: { magic_wood: 3, gold_ore: 5, taring: 4 },
    desc: 'Rakit 1 Mythic Crate dengan kayu roh & emas.'
  },
  mega_potion: {
    id: 'mega_potion',
    resultItem: 'mega_potion',
    resultQty: 2,
    goldCost: 100,
    materials: { red_herb: 2, potion: 1 },
    desc: 'Alkimia: 2 Red Herb + 1 HP Potion ➔ 2 Mega Potion (+280 HP).'
  },
  energy_surge: {
    id: 'energy_surge',
    resultItem: 'energy_surge',
    resultQty: 2,
    goldCost: 150,
    materials: { mana_berry: 2, energy_drink: 1 },
    desc: 'Alkimia: 2 Mana Berry + 1 Energy Elixir ➔ 2 Energy Surge (+120⚡).'
  },
  elixir_raja: {
    id: 'elixir_raja',
    resultItem: 'elixir_raja',
    resultQty: 1,
    goldCost: 400,
    materials: { dragon_lotus: 1, ancient_spore: 2, mega_potion: 1 },
    desc: 'Alkimia Agung: Racik ramuan pemulih +600 HP & +150 Stamina.'
  }
}

export const SEEDS = {
  herb_seed: {
    id: 'herb_seed',
    name: 'Bibit Herb',
    emoji: '🌱',
    growMs: 10 * 60 * 1000,
    harvestItem: 'red_herb',
    qty: [2, 4]
  },
  berry_seed: {
    id: 'berry_seed',
    name: 'Bibit Mana Berry',
    emoji: '🫐',
    growMs: 20 * 60 * 1000,
    harvestItem: 'mana_berry',
    qty: [2, 4]
  },
  spore_seed: {
    id: 'spore_seed',
    name: 'Bibit Jamur Kuno',
    emoji: '🍄',
    growMs: 35 * 60 * 1000,
    harvestItem: 'ancient_spore',
    qty: [1, 3]
  },
  lotus_seed: {
    id: 'lotus_seed',
    name: 'Bibit Bunga Naga',
    emoji: '🌸',
    growMs: 60 * 60 * 1000,
    harvestItem: 'dragon_lotus',
    qty: [1, 2]
  }
}

export const GARDEN_EXPANSIONS = {
  3: 3000,
  4: 7500,
  5: 15000
}

export const DAILY_QUEST_POOL = [
  { id: 'q_mine', type: 'mine', title: 'Penambang Rajin', desc: 'Menambang bijih (.nambang)', target: 3, cmd: '.nambang', gold: 500, exp: 180 },
  { id: 'q_fish', type: 'fish', title: 'Pemancing Handal', desc: 'Memancing ikan (.mancing)', target: 3, cmd: '.mancing', gold: 450, exp: 160 },
  { id: 'q_hunt', type: 'hunt', title: 'Pemburu Hutan', desc: 'Berburu binatang (.berburu)', target: 2, cmd: '.berburu', gold: 550, exp: 200 },
  { id: 'q_chop', type: 'chop', title: 'Penebang Kayu', desc: 'Tebang kayu hutan (.nebang)', target: 3, cmd: '.nebang', gold: 450, exp: 160 },
  { id: 'q_dungeon', type: 'dungeon', title: 'Penakluk Dungeon', desc: 'Menangkan pertarungan Dungeon (.dungeon)', target: 2, cmd: '.dungeon', gold: 900, exp: 320 },
  { id: 'q_craft', type: 'craft', title: 'Ahli Crafting & Alkimia', desc: 'Buat item di .craft', target: 1, cmd: '.craft', gold: 500, exp: 180 },
  { id: 'q_raid', type: 'raid', title: 'Pemburu World Boss', desc: 'Serang World Boss Raid (.raid)', target: 1, cmd: '.raid', gold: 1000, exp: 350 },
  { id: 'q_garden', type: 'garden', title: 'Petani Guild', desc: 'Tanam atau panen di .kebun', target: 2, cmd: '.kebun', gold: 550, exp: 190 },
  { id: 'q_gamble', type: 'gamble', title: 'Penantang Keberuntungan', desc: 'Main di Kasino (.slot / .cf / .dadu)', target: 2, cmd: '.slot 100', gold: 550, exp: 160 }
]

export const DAILY_QUEST_GRAND_BONUS = {
  gold: 1500,
  exp: 350,
  item: 'rare_crate',
  qty: 1
}

export const PETS = {
  dog: {
    id: 'dog',
    name: 'Anjing Penjaga',
    emoji: '🐕',
    cost: 3500,
    role: 'Anti-Rampok (Guard)',
    desc: 'Menjaga dompetmu dari pencuri! Mengurangi peluang dirampok sebesar 25% + (3% per Level Pet).'
  },
  fox: {
    id: 'fox',
    name: 'Rubah Hoki',
    emoji: '🦊',
    cost: 4500,
    role: 'Pencari Harta (Luck)',
    desc: 'Meningkatkan peluang dapat item langka & Crate sebesar 20% + (3% per Level Pet) saat grinding.'
  },
  dragon: {
    id: 'dragon',
    name: 'Bayi Naga',
    emoji: '🐉',
    cost: 12000,
    role: 'Petarung (Combat)',
    desc: 'Ikut menyemburkan api setiap giliran di Dungeon, Raid, & Duel sebesar 20% + (2% per Level Pet) dari ATK-mu!'
  }
}

export const CRATE_REWARDS = {
  common_crate: {
    gold: [200, 650],
    exp: [40, 100],
    drops: [
      { id: 'potion', chance: 0.65, qty: [1, 3] },
      { id: 'bait', chance: 0.7, qty: [3, 8] },
      { id: 'iron', chance: 0.45, qty: [1, 4] },
      { id: 'wood', chance: 0.6, qty: [2, 6] },
      { id: 'rare_crate', chance: 0.08, qty: [1, 1] }
    ]
  },
  rare_crate: {
    gold: [900, 2400],
    exp: [120, 300],
    drops: [
      { id: 'potion', chance: 0.75, qty: [2, 5] },
      { id: 'energy_drink', chance: 0.55, qty: [1, 3] },
      { id: 'gold_ore', chance: 0.5, qty: [2, 5] },
      { id: 'diamond', chance: 0.2, qty: [1, 2] },
      { id: 'mythic_crate', chance: 0.1, qty: [1, 1] }
    ]
  },
  mythic_crate: {
    gold: [3000, 7500],
    exp: [350, 800],
    drops: [
      { id: 'mega_potion', chance: 0.8, qty: [2, 5] },
      { id: 'energy_drink', chance: 0.7, qty: [2, 4] },
      { id: 'diamond', chance: 0.65, qty: [2, 5] },
      { id: 'mythril', chance: 0.25, qty: [1, 2] },
      { id: 'sisik_naga', chance: 0.2, qty: [1, 2] },
      { id: 'legendary_crate', chance: 0.1, qty: [1, 1] }
    ]
  },
  legendary_crate: {
    gold: [9000, 22000],
    exp: [1000, 2500],
    drops: [
      { id: 'mega_potion', chance: 0.9, qty: [4, 8] },
      { id: 'mythril', chance: 0.75, qty: [2, 5] },
      { id: 'sisik_naga', chance: 0.65, qty: [2, 4] },
      { id: 'diamond', chance: 0.8, qty: [4, 8] }
    ]
  }
}

export const DUNGEONS = {
  1: {
    floor: 1,
    name: 'Goa Goblin & Slime',
    emoji: '🟢',
    minLevel: 1,
    staminaCost: 15,
    monsters: [
      { name: 'Raja Slime Lendir', emoji: '🟢', hp: 130, atk: 16, def: 5 },
      { name: 'Goblin Penjarah', emoji: '👺', hp: 155, atk: 19, def: 6 }
    ],
    rewards: {
      gold: [220, 420],
      exp: [75, 130],
      drops: [
        { id: 'iron', chance: 0.6, qty: [1, 3] },
        { id: 'potion', chance: 0.5, qty: [1, 2] },
        { id: 'common_crate', chance: 0.35, qty: [1, 1] }
      ]
    }
  },
  2: {
    floor: 2,
    name: 'Hutan Serigala Hitam',
    emoji: '🔵',
    minLevel: 5,
    staminaCost: 20,
    monsters: [
      { name: 'Direwolf Alpha', emoji: '🐺', hp: 310, atk: 34, def: 13 },
      { name: 'Laba-Laba Raksasa', emoji: '🕷️', hp: 350, atk: 38, def: 15 }
    ],
    rewards: {
      gold: [550, 950],
      exp: [180, 280],
      drops: [
        { id: 'taring', chance: 0.65, qty: [1, 3] },
        { id: 'kulit', chance: 0.6, qty: [2, 4] },
        { id: 'rare_crate', chance: 0.25, qty: [1, 1] }
      ]
    }
  },
  3: {
    floor: 3,
    name: 'Benteng Orc Berserker',
    emoji: '🟣',
    minLevel: 10,
    staminaCost: 25,
    monsters: [
      { name: 'Panglima Orc', emoji: '👹', hp: 680, atk: 65, def: 26 },
      { name: 'Minotaur Kapak Besi', emoji: '🐂', hp: 760, atk: 72, def: 30 }
    ],
    rewards: {
      gold: [1400, 2300],
      exp: [400, 620],
      drops: [
        { id: 'gold_ore', chance: 0.65, qty: [2, 4] },
        { id: 'diamond', chance: 0.3, qty: [1, 2] },
        { id: 'rare_crate', chance: 0.4, qty: [1, 1] },
        { id: 'mythic_crate', chance: 0.12, qty: [1, 1] }
      ]
    }
  },
  4: {
    floor: 4,
    name: 'Kuil Kegelapan Lich',
    emoji: '🟠',
    minLevel: 18,
    staminaCost: 30,
    monsters: [
      { name: 'Arch-Lich Malakor', emoji: '💀', hp: 1450, atk: 112, def: 48 },
      { name: 'Ksatria Kematian', emoji: '⚔️', hp: 1600, atk: 122, def: 55 }
    ],
    rewards: {
      gold: [3200, 5000],
      exp: [850, 1300],
      drops: [
        { id: 'diamond', chance: 0.65, qty: [2, 4] },
        { id: 'mythril', chance: 0.3, qty: [1, 2] },
        { id: 'mythic_crate', chance: 0.35, qty: [1, 1] }
      ]
    }
  },
  5: {
    floor: 5,
    name: 'Singgasana Naga Abyssal',
    emoji: '🔴',
    minLevel: 28,
    staminaCost: 35,
    monsters: [
      { name: 'Ignis sang Naga Neraka', emoji: '🐉', hp: 3200, atk: 185, def: 82 },
      { name: 'Raja Iblis Azazel', emoji: '😈', hp: 3600, atk: 205, def: 90 }
    ],
    rewards: {
      gold: [7500, 12500],
      exp: [1800, 2800],
      drops: [
        { id: 'sisik_naga', chance: 0.75, qty: [1, 3] },
        { id: 'mythril', chance: 0.65, qty: [2, 4] },
        { id: 'legendary_crate', chance: 0.3, qty: [1, 1] }
      ]
    }
  }
}

export const RAID_BOSSES = [
  {
    id: 'behemoth',
    name: 'Behemoth Penghancur Hutan',
    emoji: '🐗',
    maxHp: 4500,
    atk: 42,
    def: 18,
    goldPool: 16000,
    expPool: 2500,
    crateReward: 'rare_crate'
  },
  {
    id: 'kraken',
    name: 'Kraken Penguasa Samudra',
    emoji: '🐙',
    maxHp: 11000,
    atk: 72,
    def: 35,
    goldPool: 40000,
    expPool: 6000,
    crateReward: 'mythic_crate'
  },
  {
    id: 'bahamut',
    name: 'Kaisar Naga Bahamut',
    emoji: '🐲',
    maxHp: 25000,
    atk: 115,
    def: 60,
    goldPool: 95000,
    expPool: 14000,
    crateReward: 'legendary_crate'
  }
]

export const JOBS_FLAVOR = [
  { text: 'Mengawal kereta dagang bangsawan melewati hutan goblin', min: 180, max: 360 },
  { text: 'Membersihkan gudang senjata Guild Adventurer', min: 150, max: 300 },
  { text: 'Menempa paku dan tapal kuda di bengkel Blacksmith', min: 200, max: 380 },
  { text: 'Mengantar surat rahasia ke menara penyihir', min: 220, max: 420 },
  { text: 'Menjaga gerbang kota saat pergantian shift malam', min: 190, max: 350 }
]

export function formatGold(num) {
  return `${Number(num || 0).toLocaleString('id-ID')} Gold`
}

export function expRequiredForLevel(level) {
  return Math.floor(100 * Math.pow(level, 1.45))
}

export function findItem(query) {
  if (!query) return null
  const q = String(query).toLowerCase().trim().replace(/\s+/g, '_')
  if (ITEMS[q]) return ITEMS[q]

  return Object.values(ITEMS).find(
    (item) =>
      item.id === q ||
      item.name.toLowerCase() === String(query).toLowerCase().trim() ||
      item.name.toLowerCase().includes(String(query).toLowerCase().trim()) ||
      item.id.includes(q)
  ) || null
}
