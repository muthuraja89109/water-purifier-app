import { doc, writeBatch, serverTimestamp } from 'firebase/firestore'
import { db } from './firebase'

const DATA = {
  Purifiers: [
    ['Aqua RO+UV Water Purifier 8L', 12999], ['Aqua RO Water Purifier 7L', 9999],
    ['Pure UV Water Purifier 6L', 6499], ['Pure UF Gravity Water Purifier 10L', 2999],
    ['Aqua RO+UV+TDS Purifier 10L', 15499], ['Wall-Mount RO Purifier 9L', 11499],
    ['Under-Sink RO Purifier 12L', 17999], ['Compact RO Purifier 5L', 8499],
    ['Copper+ RO Purifier 8L', 13999], ['Alkaline RO+UV Purifier 9L', 16999],
    ['Smart WiFi RO Purifier 10L', 21999], ['Commercial RO Plant 25 LPH', 28999]
  ],
  Dispensers: [
    ['Hot & Cold Water Dispenser', 11999], ['Hot, Normal & Cold Dispenser', 13999],
    ['Top-Load Water Dispenser', 6999], ['Bottom-Load Water Dispenser', 14999],
    ['Table-Top Hot & Cold Dispenser', 7999], ['Stainless Steel Water Dispenser', 18999],
    ['Bottled Water Dispenser Stand', 3499], ['Touchless Water Dispenser', 22999]
  ],
  Pumps: [
    ['Booster Pump 24V RO', 2199], ['Diaphragm Pump 100 GPD', 2499],
    ['Self-Priming Water Pump 0.5HP', 4999], ['Submersible Pump 1HP', 6999],
    ['Pressure Booster Pump 1HP', 7999], ['Mini DC Water Pump 12V', 899],
    ['Centrifugal Monoblock Pump 1HP', 5999], ['Jet Pump 1.5HP', 8999]
  ],
  Filters: [
    ['Sediment Filter 10 inch', 199], ['Carbon Block Filter 10 inch', 349],
    ['Pre-Filter Housing 10 inch', 799], ['RO Membrane 75 GPD', 1299],
    ['RO Membrane 100 GPD', 1599], ['UV Lamp 11W', 599],
    ['UF Membrane Cartridge', 1199], ['Inline Carbon Filter', 249],
    ['Mineral Cartridge', 449], ['Alkaline Post-Carbon Filter', 399],
    ['Spun Filter Cartridge 20 inch', 299], ['Whole House Filter Set', 4999]
  ],
  Spares: [
    ['UV Chamber Assembly', 1499], ['SMPS Adaptor 24V 1.5A', 599],
    ['Solenoid Valve 24V', 349], ['Float Valve', 199],
    ['Flow Restrictor 300ml', 99], ['TDS Controller Valve', 299],
    ['Water Tap Faucet', 249], ['Storage Tank 8L', 999],
    ['Membrane Housing', 449], ['Tubing 1/4 inch 10m', 199],
    ['Push-Fit Connector Set', 149], ['Filter Housing Wrench Set', 249],
    ['RO Service Kit', 1799], ['Pressure Gauge', 299]
  ]
}

export async function seedProducts() {
  const batch = writeBatch(db)
  let n = 0

  for (const [category, items] of Object.entries(DATA)) {
    for (const [name, retailPrice] of items) {
      n++
      const id = `p${String(n).padStart(2, '0')}`
      batch.set(doc(db, 'products', id), {
        name,
        category,
        description: `${name} - quality ${category.toLowerCase()} product with warranty.`,
        retailPrice,
        wholesalePrice: Math.round(retailPrice * 0.8),
        imageUrl: `https://placehold.co/600x600/png?text=${encodeURIComponent(name)}`,
        stock: 50,
        createdAt: serverTimestamp()
      })
    }
  }

  await batch.commit()
  return n
}