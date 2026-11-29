import { readFileSync, existsSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { pool } from '../db.js';

// Denizbank .xlsx import'u (Birçil).
// Örnek: Denizbank_25876188_2026-05-28_2026-11-28.xlsx
// Yapı: 0-11 başlık bloğu, 12 = kolon başlığı,
//       13+ = hareket satırı: [Tarih, İşlem, Açıklama, DekontNo, Kanal, Tutar(TL), GüncelBakiye(TL)]
// Tutar işaretli TL (negatif=çıkış). DOSYA ADI: hesap kodunu ve bankayı belirler.

const FILE = process.argv[2];
const BANK = process.argv[3] || 'Denizbank';
if (!FILE || !existsSync(FILE)) {
  console.error('Kullanım: node yukle_denizbank.js <file.xlsx> [BankaAdı]');
  process.exit(1);
}

function toKurus(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Math.round(v * 100);
  return null;
}

function dateIso(s) {
  const str = String(s || '').trim();
  const m = str.match(/^(\d{2})\.(\d{2})\.(\d{4})/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  const m2 = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m2) return str.slice(0, 10);
  return null;
}

async function main() {
  const wb = XLSX.read(readFileSync(FILE), { type: 'buffer', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) { console.error('Sheet yok'); process.exit(1); }
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

  // Hesap kodunu dosya adından ve IBAN'dan türet
  const prev = (v) => (rows.find((r) => String(r[0]).includes('Bakiye')) || [])[1] || 0;
  const ibanRow = rows.find((r) => String(r[0]) === 'IBAN');
  const hesapNoRow = rows.find((r) => String(r[0]) === 'Hesap Numarası');
  const code = (hesapNoRow && String(hesapNoRow[1]).split(' - ')[1]) || null;
  const iban = ibanRow ? String(ibanRow[1]).replace(/\s+/g, '') : null;
  const banka = BANK;

  // Hesap kur
  const acc = await pool.query(
    `INSERT INTO accounts(code, bank, iban, opening_balance) VALUES ($1,$2,$3,0)
     ON CONFLICT (code) DO UPDATE SET iban=EXCLUDED.iban RETURNING id`,
    [code, banka, iban]
  );
  const accountId = acc.rows[0].id;

  // Hareketler (13. satırdan sonuna)
  let inserted = 0, skipped = 0;
  for (let i = 12; i < rows.length; i++) {
    const r = rows[i];
    const date = dateIso(r[0]);
    if (!date) { skipped++; continue; }
    const desc = String(r[2] || '').trim();
    const tutar = Number(r[5]);
    if (tutar === null || tutar === undefined || Number.isNaN(tutar) || tutar === 0) { skipped++; continue; }
    const kind = tutar < 0 ? 'debit' : 'credit';
    const amount = toKurus(tutar);
    const bal = toKurus(r[6]);

    await pool.query(
      `INSERT INTO transactions(account_id, entry_date, description, amount, kind, balance_after, source_file, raw, imported_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NULL)`,
      [accountId, date, desc, amount, kind, bal, FILE.split('/').pop(), JSON.stringify(r)]
    );
    inserted++;
  }

  console.log(`✔ Denizbank: ${inserted} hareket (${skipped} boş). Hesap: ${code} (${banka})`);
  await pool.end();
}

main().catch((e) => { console.error('Denizbank import hatası:', e.message); process.exit(1); });