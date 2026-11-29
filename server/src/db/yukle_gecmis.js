import { readFileSync, existsSync } from 'node:fs';
import { pool } from '../db.js';

// Birçil geçmiş veri import'u (başlangıç / tek seferlik).
// Kaynak: enriched3.json (Garanti 57.972 hareket) — ayrıca Denizbank/TEB eklenebilir.
//
// Dosya yapısı (enriched3):
//   acc  : '1610-6297047' | '910-4754783'      (1610=Garanti vadesiz, 910=Garanti POS bloke)
//   iso  : '2021-01-16'                         (tarih)
//   desc : açıklama
//   a    : işlem tutarı kuruş, işaretli (negatif=çıkış, pozitif=giriş)
//   b    : işlem sonrası bakiye kuruş (işaretli)
//   kind : işlem tipi  (POS_NET, HVL, EFT_OUT, ...)
//   cat  : sınıf stringi ('G1 POS tahsilatı (net)', ...)
//
// Para birimi: kuruş BIGINT. amount = |a|; kind = a<0 ? debit : a>0 ? credit : (atlanır)

const DATA_FILE = process.argv[2] || process.env.DATA_FILE;
if (!DATA_FILE || !existsSync(DATA_FILE)) {
  console.error('Kullanım: node yukle_gecmis.js <enriched3.json yolu>');
  process.exit(1);
}

// Sınıf eşlemesi → transactions.class enum
const CLASS_MAP = {
  'G1 POS tahsilatı (net)': 'müşteri_tahsilat',
  'X_POS_BLOKE': 'müşteri_tahsilat',
  'C10 Banka masraf/komisyon': 'diğer',
  'C02 Şahıslara havale': 'kişisel_şüpheli',
  'C01 EFT/FAST (alıcı görünmüyor)': 'kişisel_şüpheli',
  'X_INTERNAL': 'iç_aktarım',
  'C03 Firmalara havale': 'tedarik',
  'C08 Fatura/abonelik/sigorta': 'diğer',
  'G5 Üçüncü kişilerden gelen (müşteri/iade)': 'müşteri_tahsilat',
  'G2 Diğer bankalardaki Birçil hesaplarından gelen EFT/FAST': 'iç_aktarım',
  'C07 Kredi kartı ödemeleri': 'kart_ödeme',
  'Z Diğer': 'diğer',
  'C09 Toplu maaş ödemesi (isimsiz)': 'maaş',
  'G3 Veri setinde olmayan Birçil hesabından gelen havale': 'iç_aktarım',
  'C11 Kredi/çek/vadeli (net)': 'diğer',
  'C06 SGK ve doğrudan vergi tahsilatı': 'vergi',
  'C12 Veri setinde olmayan Birçil hesabına giden havale': 'iç_aktarım',
  'C05 Nakit çekim': 'nakit',
  'C04 Vergi açıklamalı EFT/FAST (alıcı görünmüyor)': 'vergi',
  'G6 İade/iptal edilen EFT-FAST': 'diğer',
  'G4 Nakit yatırma': 'nakit',
};

// Şüpheli kabul edilen sınıflar (interaktif inceleme)
const SUSPICIOUS_CLASSES = new Set(['kişisel_şüpheli']);

async function main() {
  const data = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  console.log(`${data.length} hareket yükleniyor...`);

  // ---- Hesapları kur ----
  // acc sabit birimleri Garanti'dir. prefix 1610=Garanti vadesiz, 910=Garanti POS bloke
  const accSet = new Map();
  for (const r of data) {
    if (!accSet.has(r.acc)) {
      const isPos = r.acc.startsWith('910-');
      const code = r.acc.split('-').pop();
      accSet.set(r.acc, {
        code,
        bank: 'Garanti',
        account_type: isPos ? 'pos_bloke' : 'vadesiz',
      });
    }
  }

  const accDb = new Map(); // acc key -> account id
  for (const [key, spec] of accSet) {
    const ins = await pool.query(
      `INSERT INTO accounts(code, bank, account_type) VALUES ($1,$2,$3)
       ON CONFLICT (code) DO UPDATE SET bank=EXCLUDED.bank RETURNING id`,
      [spec.code, spec.bank, spec.account_type]
    );
    accDb.set(key, ins.rows[0].id);
  }
  console.log(`${accSet.size} hesap hazır`);

  // ---- Hareketleri toplu bastır ----
  const COLS = `(account_id, entry_date, description, amount, kind, balance_after,
                 class, suspicious, pending, source_file, raw, imported_by)`;
  const BATCH = 500;
  let inserted = 0;
  let skipped = 0;
  let suspicious = 0;
  for (let start = 0; start < data.length; start += BATCH) {
    const chunk = data.slice(start, start + BATCH);
    const values = [];
    const params = [];
    let n = 0;
    for (const r of chunk) {
      const a = Number(r.a);
      if (a === 0) { skipped++; continue; }
      const kind = a < 0 ? 'debit' : 'credit';
      const amount = Math.abs(a);
      const balanceAfter = r.b != null ? Number(r.b) : null;
      const cls = CLASS_MAP[r.cat] || 'bilinmeyen';
      const susp = SUSPICIOUS_CLASSES.has(cls);
      const accId = accDb.get(r.acc);
      if (!accId) { skipped++; continue; }

      params.push(
        accId, r.iso, r.desc, amount, kind, balanceAfter, cls,
        susp, susp, r.file, JSON.stringify(r)
      );
      values.push(`($${++n},$${++n},$${++n},$${++n},$${++n},$${++n},$${++n},$${++n},$${++n},$${++n},$${++n},NULL)`);
      inserted++;
      if (susp) suspicious++;
    }
    if (values.length) {
      await pool.query(`INSERT INTO transactions ${COLS} VALUES ${values.join(',')}`, params);
    }
    console.log(`  ${Math.min(start + BATCH, data.length)}/${data.length} ...`);
  }

  console.log(`✔ ${inserted} hareket içe aktarıldı (${suspicious} şüpheli). ${skipped} atlandı.`);
  await pool.end();
}

main().catch((e) => {
  console.error('Import hatası:', e);
  process.exit(1);
});