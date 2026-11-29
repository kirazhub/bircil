import { readFileSync, existsSync } from 'node:fs';
import { pool } from '../db.js';
import { normalizeName } from '../routes/accountRoutes.js';

// Dekont mutabakatı (mutabakat_70.json) → kontak + hareket sınıflandırma.
// Her satır: { iso, dosya, acc, tutar(kuruş, işaretli), alici, banka, iban, durum }
// İşlem:
//  1) Alıcıyı contacts tablosuna ekle (firma adıysa firm, kişiyse person)
//  2) Eşleşen hareketi o akoya bağla (tarih + |tutar| + hesap)
//  3) ESLESTI → contact bağla; ESLESMEZ → suspicious işaretle
const FILE = process.argv[2];
if (!FILE || !existsSync(FILE)) {
  console.error('Kullanım: node yukle_mutabakat.js <mutabakat_70.json>');
  process.exit(1);
}

function isFirm(name) {
  return /LTD|ŞTİ|A\.Ş|SAN\.|TİC\.|GIDA|İNŞ|LTD\.|CORP|HAL |MARKET|PAZ|END/.test(String(name || '').toUpperCase());
}

async function main() {
  const data = JSON.parse(readFileSync(FILE, 'utf8'));
  let kontakSayisi = 0, bagli = 0, eslesmez = 0;

  // hesap kodu → acc id
  const accCache = new Map();
  async function accId(acc) {
    if (!accCache.has(acc)) {
      const code = String(acc).split('-').pop();
      const r = await pool.query('SELECT id FROM accounts WHERE code=$1', [code]);
      accCache.set(acc, r.rows[0]?.id || null);
    }
    return accCache.get(acc);
  }

  for (const row of data) {
    const alici = (row.alici || '').trim();
    if (!alici) continue;
    const tutar = Math.abs(Number(row.tutar || 0));
    const iso = row.iso;
    const accIdVal = await accId(row.acc);
    if (!accIdVal || !tutar) continue;

    // Kontak
    let contactId = null;
    const norm = normalizeName(alici);
    const c = await pool.query('SELECT id FROM contacts WHERE normalized=$1', [norm]);
    if (c.rows.length) {
      contactId = c.rows[0].id;
    } else {
      const ins = await pool.query(
        `INSERT INTO contacts(type, name, normalized, iban, note)
         VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [isFirm(alici) ? 'supplier' : 'person', alici, norm, row.iban || null,
         `mutabakat_70 kaynağı (${row.dosya || ''})`]
      );
      contactId = ins.rows[0].id;
      kontakSayisi++;
    }

    // Hareketi bulup bağla
    const t = await pool.query(
      `SELECT id, contact_id, suspicious, class, pending FROM transactions
       WHERE account_id=$1 AND entry_date=$2 AND kind='debit' AND amount=$3
       ORDER BY created_at LIMIT 1`,
      [accIdVal, iso, tutar]
    );
    if (t.rows.length) {
      const tx = t.rows[0];
      await pool.query(
        `UPDATE transactions SET contact_id=$1, suspicious=$2, class=$3, pending=FALSE
         WHERE id=$4`,
        [
          contactId,
          row.durum !== 'ESLESTI' || tx.suspicious,              // ESLESMEZ → şüpheli
          row.durum === 'ESLESTI' ? (isFirm(alici) ? 'tedarik' : 'kişisel_şüpheli') : 'kişisel_şüpheli',
          tx.id,
        ]
      );
      if (row.durum === 'ESLESTI') bagli++;
      else { eslesmez++; }
    }
  }

  console.log(`✔ Mutabakat: ${kontakSayisi} yeni kontak, ${bagli} hareket bağlandı, ${eslesmez} eşleşmez işaretlendi.`);
  await pool.end();
}

main().catch((e) => { console.error('Mutabakat import hatası:', e.message); process.exit(1); });