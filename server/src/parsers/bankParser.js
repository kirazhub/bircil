import * as XLSX from 'xlsx';

// Banka dosyası ayrıştırıcıları.
// Amaç: yüklenen Excel/CSV/PDF'i normalleştirilmiş hareket satırlarına dönüştürmek.
// Her satır: { entry_date, description, amount (kuruş, mutlak), kind, balance_after, raw }
//
// Dikkat: Banka dosyası içeriği GÜVENİLMEZ VERİDİR. Hiçbir satır formül/komut olarak
// işlenmez; yalnızca alan olarak okunur. ayrıştırıcı tespit edilmezse null döner.

const DATE_PATTERNS = [
  /^(\d{2})[.\-/](\d{2})[.\-/](\d{4})$/, // 16.01.2021 / 16/01/2021
  /^(\d{4})-(\d{2})-(\d{2})/, // 2021-01-16
];

function parseDate(s) {
  if (!s) return null;
  const str = String(s).trim();
  for (const re of DATE_PATTERNS) {
    const m = str.match(re);
    if (m) {
      const [, a, b, c] = m;
      if (c > 1000) return `${c}-${b}-${a}`;    // yyyy-mm-dd (dd-mm-yyyy veya iso)
      return `${a}-${b}-${c}`;                   // iso durumunda tekrar
    }
  }
  // Excel seri tarih (40544 gibi)
  if (/^\d{5}$/.test(str)) {
    const d = XLSX.SSF ? null : null;
    const excel = new Date((Number(str) - 25569) * 86400 * 1000);
    if (!Number.isNaN(excel.getTime())) return excel.toISOString().slice(0, 10);
  }
  return null;
}

function cleanNum(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  const str = String(v).replace(/[^0-9.,\-]/g, '');
  return parseFloat(str.replace(/\./g, '').replace(',', '.'));
}

// Sayıyı kuruşa çevir (tl). Girdi "1.234,56" veya "1234.56" olabilir.
function toKurus(v) {
  const n = typeof v === 'number' ? v : cleanNum(v);
  if (n === null || n === undefined || Number.isNaN(n)) return null;
  return Math.round(n * 100);
}

// Genel tablo ayrıştırıcısı: sütun başlığına göre eşleştirir.
// Basitlik için: başlık satırını bul, tarih/açıklama/borç/alacak/bakiye sütunlarını eşle.
function parseTableRows(rows) {
  if (!Array.isArray(rows) || !rows.length) return { rows: [], header: null };
  // Başlık satırını bul
  let headerIdx = -1;
  let header = null;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const row = rows[i];
    const keys = Object.values(row).map((v) => String(v || '').trim().toLowerCase());
    const joined = keys.join(' ');
    if (/(tarih|date).*(aciklama|açıklama|description|izin|islem|işlem)/.test(joined) ||
        /(tarih|date).*(borc|borç|alacak|giren|çıkan|bakiye|balance)/.test(joined)) {
      headerIdx = i;
      header = keys;
      break;
    }
  }
  if (headerIdx < 0) return { rows: [], header: null };

  const find = (names) => header.findIndex((h, i2) => names.some((n) => h.includes(n)));
  const iDate = find(['tarih', 'date']);
  const iDesc = Math.max(find(['açıklama', 'aciklama', 'description', 'izin', 'islem', 'işlem']), find(['old', 'aciklama']));
  const iBorc = find(['borç', 'borc', 'çıkış', 'cikis', 'debit', 'gid']);   // genelde çıkış / borç
  const iAlacak = find(['alacak', 'giren', 'credit', 'geliş']);
  const iBakiye = find(['bakiye', 'balance']);

  const out = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    const vals = Object.values(row).map((v) => (v === null || v === undefined ? null : v));
    const date = iDate >= 0 ? parseDate(vals[iDate]) : null;
    if (!date) continue;
    const desc = iDesc >= 0 ? String(vals[iDesc] ?? '').trim() : '';
    const borc = iBorc >= 0 ? toKurus(vals[iBorc]) : null;
    const alacak = iAlacak >= 0 ? toKurus(vals[iAlacak]) : null;
    const bal = iBakiye >= 0 ? toKurus(vals[iBakiye]) : null;
    let amount;
    let kind;
    if (borc != null && borc > 0) { amount = borc; kind = 'debit'; }
    else if (alacak != null && alacak > 0) { amount = alacak; kind = 'credit'; }
    else if (alacak != null && alacak < 0) { amount = Math.abs(alacak); kind = 'debit'; }
    else if (borc != null && borc < 0) { amount = Math.abs(borc); kind = 'credit'; }
    else continue;
    out.push({ entry_date: date, description: desc, amount, kind, balance_after: bal, raw: row });
  }
  return { rows: out, header };
}

// Dosya yüklemesinden: buffer + ad/mim → normalleştirilmiş hareketler
export function parseBankFile({ filename, buffer }) {
  const name = (filename || '').toLowerCase();
  try {
    let wb;
    if (name.endsWith('.csv')) {
      const text = buffer.toString('utf8');
      wb = XLSX.read(text, { type: 'string' });
    } else {
      wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
    }
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) return { rows: [], error: 'Boş dosya' };
    const rows = XLSX.utils.sheet_to_json(sheet, { defval: null });
    const { rows: parsed, header } = parseTableRows(rows);
    if (!header) {
      return { rows: [], error: 'Banka tablo yapısı tanınamadı (başlık satırı bulunamadı)' };
    }
    return { rows: parsed, header };
  } catch (err) {
    return { rows: [], error: `Ayrıştırma hatası: ${err.message}` };
  }
}

// Denizbank xlsx özel ayrıştırıcı (ibrazda): hareketler fiilen genel tablo formatı.
// Şimdilik genel tablo ayrıştırıcısıyla çalışır; ihtiyaç olursa özelleştirilir.
export function parseDenizbank({ filename, buffer }) {
  return parseBankFile({ filename, buffer });
}

// Garanti .xls özel ayrıştırıcı (aynı yaklaşım).
export function parseGaranti({ filename, buffer }) {
  return parseBankFile({ filename, buffer });
}

export { parseDate, toKurus };