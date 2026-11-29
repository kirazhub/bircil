import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

// pdf-parse 2.x'in Node'da DOMMatrix'e ihtiyacı var; polyfill ver.
if (typeof globalThis.DOMMatrix === 'undefined') {
  globalThis.DOMMatrix = class {
    constructor() {}
    static fromFloat64Array() { return new globalThis.DOMMatrix(); }
    static fromMatrix() { return new globalThis.DOMMatrix(); }
  };
}
function getPdf() {
  const p = require('pdf-parse');
  return (p.PDFParse || p.default || p);
}

// NarPOS "Ürün Satış Raporu" PDF ayrıştırıcısı.
// PDF yapısı: her ürün için "Ürün Adı: X Satış Adeti:Q, Toplam Tutar:T" başlığı,
// ardından satırlar (her satır bir satış kaydı, sonunda Adisyon Tarihi GG.AA.HH:).
// Suna: satış kaydı başına tutar başlıktan netmdür (kşçimali satır tutarı satırda değil),
// dolayısıyla ürün toplamı, o ürünün gövdesindeki tarihli satır sayısına eşit dağıtılır.

function num(s) {
  if (s == null) return 0;
  const str = String(s).trim();
  let neg = false;
  if (str.startsWith('-')) { neg = true; }
  const v = parseFloat(str.replace(/\./g, '').replace(/,/g, '.')) || 0;
  return neg ? -v : v;
}

export async function parseNarposUrun(pdfBuffer) {
  const PDFParse = getPdf();
  const parser = new PDFParse({ data: pdfBuffer });
  const parsed = await parser.getText();
  const text = parsed.text || parsed;

  const dosyaAy = detectAy(text);       // '2026-02'
  const yil = dosyaAy ? dosyaAy.slice(0, 4) : '2026';

  // Ürün başlıkları: ad + toplam tutar
  const heads = [];
  const reHead = /Ürün Adı:\s*(.+?)\s*Satış Adeti:\s*[\d.,]+\s*,\s*Toplam Tutar:\s*([\d.,]+)/g;
  let m;
  while ((m = reHead.exec(text)) !== null) {
    heads.push({ ad: m[1].trim(), tutar: num(m[2]) });
  }

  // Başlık pozisyonlarını bul (satır bazında)
  const satirlar = text.split('\n').map((l) => l.trim()).filter(Boolean);
  const headIdx = satirlar.map((l, i) => (/^Ürün Adı:/.test(l) ? i : -1)).filter((i) => i >= 0);

  const gunler = new Map(); // tarih → kuruş

  for (let hi = 0; hi < heads.length; hi++) {
    const basIdx = headIdx[hi];
    const bitIdx = (hi + 1) < headIdx.length ? headIdx[hi + 1] : satirlar.length;
    const body = satirlar.slice(basIdx + 1, bitIdx);
    // gövdedeki tarihli satırlar (GG.AA. HH:)
    const tarihler = [];
    for (const l of body) {
      const tm = l.match(/(\d{1,2})\.(\d{1,2})\.\s*\d{1,2}:/);
      if (tm) {
        const [, g, ay] = tm;
        tarihler.push(`${yil}-${String(ay).padStart(2, '0')}-${String(g).padStart(2, '0')}`);
      }
    }
    if (!tarihler.length) continue;
    const tutarK = Math.round(heads[hi].tutar * 100);
    const pay = Math.floor(tutarK / tarihler.length);
    const rem = tutarK % tarihler.length;
    tarihler.forEach((t, k) => {
      gunler.set(t, (gunler.get(t) || 0) + pay + (k < rem ? 1 : 0));
    });
  }

  const gunluk = [...gunler.entries()].map(([tarih, kurus]) => ({
    tarih, kurus, tutar: kurus / 100,
  })).sort((a, b) => a.tarih.localeCompare(b.tarih));

  const toplam = gunluk.reduce((s, g) => s + g.kurus, 0) / 100;
  return { gunluk, toplam, urunSayisi: heads.length, dosyaAy };
}

function detectAy(text) {
  const m = text.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return `${m[3]}-${m[2]}`;
  return null;
}