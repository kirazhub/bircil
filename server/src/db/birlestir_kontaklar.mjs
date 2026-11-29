import { pool } from '../db.js';

// Kırpılmış ad ikizlerini birleştir — basit ve doğrudan:
// Her çift için, daha uzun ada sahip olanı hedef seç, kısanın hareketlerini aktar, sil.
// Aynı ad hem uzun hem (başkasının) öneki olabilir; önce tüm adları al, en uzun lazım.
async function main() {
  const contacts = (await pool.query('SELECT id, name FROM contacts')).rows;
  const byId = new Map(contacts.map((c) => [c.id, c.name]));
  // uzunluk sıralaması, en uzundan en kısaya
  const sirali = [...contacts].sort((a, b) => b.name.length - a.name.length);

  let işlem = 0;
  const silinen = new Set();
  for (const uzun of sirali) {
    if (silinen.has(uzun.id)) continue;
    for (const kisa of sirali) {
      if (kisa.id === uzun.id || silinen.has(kisa.id) || silinen.has(uzun.id)) continue;
      const lk = kisa.name.length, lu = uzun.name.length;
      if (lk >= 5 && lu >= lk && lu - lk <= 6 && uzun.name.startsWith(kisa.name)) {
        await pool.query('UPDATE transactions SET contact_id=$1 WHERE contact_id=$2', [uzun.id, kisa.id]);
        await pool.query('DELETE FROM contacts WHERE id=$1', [kisa.id]);
        silinen.add(kisa.id);
        işlem++;
      }
    }
  }
  console.log(`✔ ${işlem} kırpılmış ad ikizi birleştirildi.`);
  await pool.end();
}

main().catch((e) => { console.error(e.message); process.exit(1); });