import { pool } from '../db.js';
import { normalizeName } from '../routes/accountRoutes.js';

// Tüm geçmişi kontağa bağla.
// Kaynak: her transaction'ın raw JSON'undaki alıcı adı (enriched3 'name' alanı).
// İşlem:
//  1) raw->>'name' dolu hareketleri bul
//  2) Aynı normalized ada sahip kontak varsa onu kullan, yoksa oluştur (firma tespitiyle)
//  3) Debit hareketleri bağla (kişi → kişisel_şüpheli, firma → tedarik)
// Yalnızca contact_id henüz atanmamış hareketleri işler (mutabakat bağları korunur).

function isFirm(name) {
  return /LTD|ŞTİ|A\.Ş|SAN\.|TİC\.|GIDA|İNŞ|CORP|HAL\b|END|PAZ/.test(String(name || '').toUpperCase());
}
// Şirketin kendi hesabı bir kontak değildir (iç aktarım)
function isSelf(ad) {
  return /BİRÇİL|BRÇIL|BRÇL|B\.?İ\.?R\.?Ç\.?İ\.?L/.test(String(ad || ''));
}

async function main() {
  // Hâlâ kontaksız, alıcı adı bilinen hareketler
  const r = await pool.query(
    `SELECT t.id, t.account_id, t.amount, t.kind, (t.raw->>'name') AS raw_name, (t.raw->>'desc') AS raw_desc
     FROM transactions t
     WHERE t.contact_id IS NULL
       AND t.raw->>'name' IS NOT NULL
       AND t.raw->>'name' <> ''
     LIMIT 20000`
  );

  let bagli = 0, yeniKontak = 0, atlandi = 0;
  for (const tx of r.rows) {
    const ad = String(tx.raw_name).trim();
    if (!ad) { atlandi++; continue; }
    if (isSelf(ad)) { atlandi++; continue; }                 // kendi hesabı → atla
    const norm = normalizeName(ad);

    let contactId;
    const c = await pool.query('SELECT id, type FROM contacts WHERE normalized=$1', [norm]);
    if (c.rows.length) {
      contactId = c.rows[0].id;
    } else {
      const firm = isFirm(ad);
      const ins = await pool.query(
        `INSERT INTO contacts(type, name, normalized, note) VALUES ($1,$2,$3,$4) RETURNING id`,
        [firm ? 'supplier' : 'person', ad, norm, 'tüm geçmiş bağlama (alıcı adı)']
      );
      contactId = ins.rows[0].id;
      yeniKontak++;
    }

    await pool.query(
      `UPDATE transactions SET contact_id=$1,
        class = CASE WHEN $2 THEN 'tedarik' ELSE class END,
        suspicious = CASE WHEN NOT $2 THEN TRUE ELSE suspicious END
       WHERE id=$3`,
      [contactId, isFirm(ad), tx.id]
    );
    bagli++;
  }

  console.log(`✔ ${bagli} hareket bağlandı, ${yeniKontak} yeni kontak, ${atlandi} atlandı.`);
  await pool.end();
}

main().catch((e) => { console.error('Bağlama hatası:', e.message); process.exit(1); });