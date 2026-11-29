import { pool } from '../db.js';

// PDF raporundaki aylık malzeme tahmini (Birçil, Ocak–Ekim 2026).
// Kaynak: "Misafir, Ciro, Nakit ve Maliyet Raporu" — Aylık Gelir ve Giderler tablosu.
const MALZEME = {
  '2026-01': 3650000, '2026-02': 2610000, '2026-03': 2220000, '2026-04': 3880000,
  '2026-05': 3900000, '2026-06': 4520000, '2026-07': 3930000, '2026-08': 3590000,
  '2026-09': 3450000, '2026-10': 3210000,
};

async function main() {
  for (const [ay, tl] of Object.entries(MALZEME)) {
    await pool.query(
      `INSERT INTO malzeme_tahmini(ay, malzeme, kaynak) VALUES ($1,$2,'pdf')
       ON CONFLICT (ay) DO UPDATE SET malzeme=EXCLUDED.malzeme, kaynak='pdf', updated_at=now()`,
      [ay, Math.round(tl * 100)]
    );
  }
  console.log(`✔ ${Object.keys(MALZEME).length} ay malzeme tahmini yüklendi.`);
  await pool.end();
}

main().catch((e) => { console.error(e.message); process.exit(1); });