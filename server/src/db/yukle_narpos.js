import { readFileSync, existsSync } from 'node:fs';
import { pool } from '../db.js';

// NarPOS aylık satış özeti import'u.
// Kaynak: narpos_dump.py'nin ürettiği JSON (gün sonu raporundan, kuruş hassasiyetiyle).
const FILE = process.argv[2];
if (!FILE || !existsSync(FILE)) {
  console.error('Kullanım: node yukle_narpos.js <narpos_ozet.json>');
  process.exit(1);
}

function kr(tl) {
  const n = Number(tl);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

async function main() {
  const data = JSON.parse(readFileSync(FILE, 'utf8'));
  let ok = 0, err = 0;
  for (const [ay, r] of Object.entries(data)) {
    if (r.error) { console.error(`  ${ay} atlandı: ${r.error}`); err++; continue; }
    const bas = r.bas ? r.bas.slice(0, 10) : null;
    const bit = r.bit ? r.bit.slice(0, 10) : null;
    await pool.query(
      `INSERT INTO narpos_aylik(ay, toplam, kart, nakit, acik, iptal, indirim, ikram, adisyon, kisi, bas, bit, meta)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (ay) DO UPDATE SET
         toplam=EXCLUDED.toplam, kart=EXCLUDED.kart, nakit=EXCLUDED.nakit,
         acik=EXCLUDED.acik, iptal=EXCLUDED.iptal, indirim=EXCLUDED.indirim,
         ikram=EXCLUDED.ikram, adisyon=EXCLUDED.adisyon, kisi=EXCLUDED.kisi,
         bas=EXCLUDED.bas, bit=EXCLUDED.bit, meta=EXCLUDED.meta`,
      [ay, kr(r.toplam), kr(r.kart), kr(r.nakit), kr(r.acik), kr(r.iptal),
       kr(r.indirim), kr(r.ikram), Number(r.adisyon) || 0, Number(r.kisi) || 0,
       bas, bit, JSON.stringify({
         acik_detay: r.acik_detay || null,
         odenmez_detay: r.odenmez_detay || null,
         genel_kasa: r.genel_kasa, kasa_kart: r.kasa_kart, kasa_nakit: r.kasa_nakit,
         cari_kart: r.cari_kart, cari_nakit: r.cari_nakit, bicim: r.bicim,
       })]
    );
    ok++;
  }
  console.log(`✔ NarPOS: ${ok} ay içe aktarıldı (${err} hata).`);
  await pool.end();
}

main().catch((e) => { console.error('NarPOS import hatası:', e.message); process.exit(1); });