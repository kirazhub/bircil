import { readFileSync, existsSync } from 'node:fs';
import { pool } from '../db.js';

// NarPOS günlük satış → adisyonlar tablosuna yükleme.
// Kaynak: narpos_gunluk_dump.py çıktısı { '2026-01': { '2026-01-01': tutarTL, ... } }
// Her gün için tek "adisyon" kaydı (source='narpos', odeme=null, masa='Günlük toplam').
// Not: Bunlar günlük kümülatif ciro taslaklarıdır; mutabakat kart/nakit dağılımını
// narpos_aylik'tan alır, buradan ayrıca sayılmaz (odeme null).
const FILE = process.argv[2];
if (!FILE || !existsSync(FILE)) {
  console.error('Kullanım: node yukle_narpos_gunluk.js <narpos_gunluk.json>');
  process.exit(1);
}

async function main() {
  const data = JSON.parse(readFileSync(FILE, 'utf8'));
  let inserted = 0;
  for (const [ay, gunler] of Object.entries(data)) {
    for (const [tarih, tutar] of Object.entries(gunler)) {
      const amount = Math.round(Number(tutar) * 100);
      if (!amount) continue;
      await pool.query(
        `INSERT INTO adisyonlar(adisyon_no, masa, tarih, odeme, amount, note, source)
         VALUES ($1,$2,$3,$4,$5,$6,'narpos')
         ON CONFLICT DO NOTHING`,
        [ay + '-' + tarih.slice(-2), 'GÜNLÜK TOPLAM', tarih, null, amount,
         `NarPOS günlük ürün satışı (${ay})`]
      );
      inserted++;
    }
  }
  console.log(`✔ ${inserted} günlük satış adisyonlara eklendi.`);
  await pool.end();
}

main().catch((e) => { console.error('Günlük satış import hatası:', e.message); process.exit(1); });