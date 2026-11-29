import { Router } from 'express';
import PDFDocument from 'pdfkit';
import { query } from '../db.js';
import { authUser, requireRole } from '../auth.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FONT = join(__dirname, '..', 'assets', 'ArialUnicode.ttf');

const router = Router();
router.use(authUser, requireRole('admin', 'staff'));

const f2 = (n) => Number(n || 0).toLocaleString('tr-TR', { maximumFractionDigits: 0 });
const rtlSafe = (s) => String(s || '');

// Yıllık kârlılık verisini çek (kümülatif + aylık)
async function karlilikVerisi() {
  const satirlar = await query(
    `SELECT n.ay, n.toplam/100 AS satis, COALESCE(m.malzeme/100,0) AS malzeme,
            COALESCE(s.personel/100,0) AS personel, COALESCE(s.sgk/100,0) AS sgk,
            COALESCE(s.kira/100,0) AS kira, COALESCE(s.elektrik_su_gaz/100,0) AS elektrik,
            COALESCE(s.kdv_orani,0.10) AS kdv_orani
     FROM narpos_aylik n
     LEFT JOIN malzeme_tahmini m ON m.ay = n.ay
     CROSS JOIN LATERAL (SELECT * FROM sabit_giderler ORDER BY updated_at DESC LIMIT 1) s
     WHERE n.ay BETWEEN $1 AND $2
     ORDER BY n.ay`,
    [new Date().getFullYear() + '-01', new Date().toISOString().slice(0, 7)]
  );
  const rows = satirlar.rows.map((r) => {
    const satis = Number(r.satis || 0);
    const gider = (Number(r.malzeme||0) + Number(r.personel||0) + Number(r.sgk||0) + Number(r.kira||0) + Number(r.elektrik||0));
    const kdv = satis * (Number(r.kdv_orani) || 0.10);
    const net = satis - gider - kdv;
    return { ay: r.ay, satis, malzeme: Number(r.malzeme||0), personel: Number(r.personel||0), sgk: Number(r.sgk||0), kira: Number(r.kira||0), elektrik: Number(r.elektrik||0), gider, kdv, net, oran: satis ? (net/satis*100) : 0 };
  });
  const top = rows.reduce((a, r) => {
    a.satis += r.satis; a.gider += r.gider; a.kdv += r.kdv; a.net += r.net; return a;
  }, { satis: 0, gider: 0, kdv: 0, net: 0 });
  return { rows, top };
}

// GET /api/rapor/yillik-karlilik.pdf
router.get('/yillik-karlilik.pdf', async (_req, res) => {
  const { rows, top } = await karlilikVerisi();
  const yil = new Date().getFullYear();

  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="bircil-karlilik-${yil}.pdf"`);
  doc.pipe(res);

  // Türkçe karakter desteği için gömülü Unicode font
  doc.registerFont('tr', FONT);
  doc.font('tr');

  // Başlık
  doc.fontSize(16).fillColor('#0f766e').text(`BİRÇİL TURİZM — KÂRLILIK RAPORU ${yil}`, { align: 'center' });
  doc.fontSize(10).fillColor('#475569').text(`Yıl başından ${rows.length} ay · Net kâr (KDV düşülmüş)`, { align: 'center' });
  doc.moveDown();

  // Kümülatif özet
  doc.fontSize(12).fillColor('#111827').text('Yıl Başından Kümülatif');
  doc.fontSize(10).fillColor('#334155');
  doc.text(`Toplam Satış:  ${f2(top.satis)} TL`);
  doc.text(`Toplam Gider:  ${f2(top.gider)} TL`);
  doc.text(`KDV (satış %): ${f2(top.kdv)} TL`);
  doc.text(`NET KÂR (KDV düş.) : ${f2(top.net)} TL  →  %${top.satis ? (top.net/top.satis*100).toFixed(1) : 0}`);
  doc.moveDown();

  // Aylık tablo
  doc.fontSize(12).fillColor('#111827').text('Aylık Döküm (TL)');
  const head = doc.fontSize(8).fillColor('#0f172a');
  const col = [0, 70, 150, 215, 285, 350, 415, 470, 520];
  const labels = ['Ay', 'Satış', 'Malzeme', 'Personel', 'SGK', 'Kira', 'Elek.', 'Net Kâr', 'Oran'];
  labels.forEach((l, i) => doc.text(rtlSafe(l), col[i], doc.y, { width: 60, lineBreak: false }));
  doc.moveDown(0.4);
  rows.forEach((r) => {
    const y = doc.y;
    doc.fontSize(8);
    doc.text(r.ay, col[0], y, { width: 60, lineBreak: false });
    doc.text(f2(r.satis), col[1], y, { width: 80, lineBreak: false });
    doc.text(f2(r.malzeme), col[2], y, { width: 65, lineBreak: false });
    doc.text(f2(r.personel), col[3], y, { width: 70, lineBreak: false });
    doc.text(f2(r.sgk), col[4], y, { width: 65, lineBreak: false });
    doc.text(f2(r.kira), col[5], y, { width: 55, lineBreak: false });
    doc.text(f2(r.elektrik), col[6], y, { width: 55, lineBreak: false });
    doc.text(f2(r.net), col[7], y, { width: 50, lineBreak: false });
    doc.text((r.oran.toFixed(1)) + '%', col[8], y, { width: 50, lineBreak: false });
    doc.moveDown(0.25);
  });

  doc.moveDown();
  doc.fontSize(9).fillColor('#64748b').text('Malzeme = tahmin; giderler işletme bildirimi. Net kâr = satış − gider − satış×KDV.', 40);
  doc.end();
});

export default router;