import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const p2 = require('pdf-parse');
const PDFParse = p2.PDFParse || p2.default || p2;

// NarPOS "Ürün Satış Raporu" PDF ayrıştırıcısı (pdf-parse 2.x).
//
// PDF satır yapısı (getText sonrası, satırlar \n ile ayrık):
//   Ürün Adı: X Satış Adeti:Q, Toplam Tutar:T  (başlık)
//   Boş Boş GRUP POR 370 1,000 0 1,000 370,00 Rest BAYRAM 15.02. 20: SA
//                                           ↑net tutar  ↑dep ↑kullanıcı ↑tarih ↑saat ↑masa
// Her satırda Adisyon Tarihi GG.AA. formatında (yıl yok). Yıl başlıktaki dosya ayından gelir.
// Çıktı: günlük satış toplamları (kuruş).

function numTl(s) {
  // "1.234,56" → 1234.56 | "11645,00" → 11645
  if (s == null) return 0;
  const str = String(s).trim();
  const neg = str.startsWith('-');
  const clean = str.replace(/^-/, '').replace(/\./g, '').replace(/,/g, '.');
  const v = parseFloat(clean) || 0;
  return neg ? -v : v;
}

export async function parseNarposUrun(pdfBuffer) {
  const parser = new PDFParse({ data: pdfBuffer });
  const parsed = await parser.getText();
  const text = parsed.text || parsed;
  const satirlar = text.split('\n').map((l) => l.trim()).filter(Boolean);

  const dosyaAy = detectAy(text);          // '2026-02'
  const yil = dosyaAy ? dosyaAy.slice(0, 4) : '2026';
  const ayNum = dosyaAy ? dosyaAy.slice(5) : null;

  const birim = 100; // kuruş
  const gunler = new Map(); // 'YYYY-MM-DD' → kuruş

  for (let raw of satirlar) {
    // Tarih deseni: GG.AA. + saat (GG.AA. HH:)
    const tm = raw.match(/(\d{1,2})\.(\d{1,2})\.\s+(\d{1,2}):/);
    if (!tm) continue;
    const [, g, ay, saat] = tm;
    // Başlık satırına denk gelirse atla (gün+sıklık kurallı değil) — sadece satır içinde saat var
    const tarih = `${yil}-${String(ay).padStart(2, '0')}-${String(g).padStart(2, '0')}`;

    // Net tutar: departman etiketinden (Rest/Resto/PAKE) hemen önceki son sayı
    const depM = raw.match(/[^\w](Rest|Resto|PAKE)\b/);
    if (!depM) continue;
    const oncesi = raw.slice(0, depM.index);
    const nums = oncesi.match(/[\d][\d.,]*/g);
    if (!nums || !nums.length) continue;
    // son virgüllü değer = TL tutar (kuruş ondalığı)
    let net = 0;
    for (let i = nums.length - 1; i >= 0; i--) {
      const c = numTl(nums[i]);
      if (c >= 1) { net = Math.abs(c); break; }
    }
    if (!net) continue;
    const kurus = Math.round(net * birim);
    gunler.set(tarih, (gunler.get(tarih) || 0) + kurus);
  }

  const gunluk = [...gunler.entries()].map(([tarih, kurus]) => ({
    tarih, kurus, tutar: kurus / 100,
  })).sort((a, b) => a.tarih.localeCompare(b.tarih));

  const toplam = gunluk.reduce((s, g) => s + g.kurus, 0) / 100;
  const urunSayisi = (text.match(/Ürün Adı:/g) || []).length;

  return { gunluk, toplam, urunSayisi, dosyaAy };
}

function detectAy(text) {
  // En sık geçen GG.AA. → ay, yıl dosya başlığından (1.02.2026 ...)
  const m = text.match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (m) return `${m[3]}-${m[2]}`;
  return null;
}