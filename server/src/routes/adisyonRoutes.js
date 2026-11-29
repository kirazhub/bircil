import { Router } from 'express';
import multer from 'multer';
import { readFileSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { query, withTx } from '../db.js';
import { authUser, requireRole, audit } from '../auth.js';
import { config } from '../config.js';
import { parseNarposUrun } from '../parsers/narposParser.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const router = Router();
router.use(authUser);

const storage = multer.diskStorage({
  destination: (_r, _f, cb) => { const d = join(config.uploadDir, 'narpos'); mkdirSync(d, { recursive: true }); cb(null, d); },
  filename: (_r, f, cb) => cb(null, `${Date.now()}-${f.originalname.replace(/[^\w.\-çğıöşüÇĞİÖŞÜ ]/g, '_')}`),
});
const upload = multer({ storage, limits: { fileSize: 30 * 1024 * 1024 } });

// GET /api/adisyonlar?from=&to=&odeme=&q=
router.get('/', async (req, res) => {
  const { from, to, odeme, q, limit = 300, offset = 0 } = req.query;
  const conds = [];
  const params = [];
  if (from) { params.push(from); conds.push(`a.tarih >= $${params.length}`); }
  if (to) { params.push(to); conds.push(`a.tarih <= $${params.length}`); }
  if (odeme) { params.push(odeme); conds.push(`a.odeme = $${params.length}`); }
  if (q) { params.push(`%${q}%`); conds.push(`(a.masa ILIKE $${params.length} OR a.garson ILIKE $${params.length} OR a.adisyon_no ILIKE $${params.length})`); }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  params.push(Number(limit), Number(offset));
  const r = await query(
    `SELECT a.*,
       (SELECT SUM(k.amount) FROM adisyon_kalemleri k WHERE k.adisyon_id = a.id)::bigint AS kalem_toplam
     FROM adisyonlar a ${where}
     ORDER BY a.tarih DESC, a.created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  res.json({ adisyonlar: r.rows.map(mapAdisyon), total: r.rowCount });
});

function mapAdisyon(a) {
  return {
    ...a,
    amount: Number(a.amount),
    discount: Number(a.discount ?? 0),
    iptal: Number(a.iptal ?? 0),
    ikram: Number(a.ikram ?? 0),
    kalem_toplam: a.kalem_toplam == null ? null : Number(a.kalem_toplam),
  };
}

// GET /api/adisyonlar/:id (kalemlerle)
router.get('/:id', async (req, res) => {
  const a = await query('SELECT * FROM adisyonlar WHERE id = $1', [req.params.id]);
  if (!a.rows.length) return res.status(404).json({ error: 'Adisyon bulunamadı' });
  const k = await query('SELECT * FROM adisyon_kalemleri WHERE adisyon_id = $1', [req.params.id]);
  res.json({ adisyon: a.rows[0], kalemler: k.rows });
});

// POST /api/adisyonlar (elle giriş)
router.post('/', requireRole('admin', 'staff'), async (req, res) => {
  const { adisyon_no, masa, guest_count, tarih, odeme, amount, discount, iptal, ikram, garson, note, kalemler } = req.body || {};
  if (!tarih || amount === undefined) return res.status(400).json({ error: 'Tarih ve tutar gerekli' });
  const id = await withTx(async (c) => {
    const ins = await c.query(
      `INSERT INTO adisyonlar(adisyon_no, masa, guest_count, tarih, odeme, amount, discount, iptal, ikram, garson, note, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'manual') RETURNING id`,
      [
        adisyon_no || null, masa || null, guest_count || null, tarih, odeme || null,
        Math.round(Number(amount) * 100),
        Math.round(Number(discount || 0) * 100),
        Math.round(Number(iptal || 0) * 100),
        Math.round(Number(ikram || 0) * 100),
        garson || null, note || null,
      ]
    );
    const aid = ins.rows[0].id;
    if (Array.isArray(kalemler)) {
      for (const k of kalemler) {
        if (!k.urun || k.amount === undefined) continue;
        await c.query(
          `INSERT INTO adisyon_kalemleri(adisyon_id, urun, adet, birim, amount) VALUES ($1,$2,$3,$4,$5)`,
          [aid, k.urun, k.adet || 1, k.birim || null, Math.round(Number(k.amount) * 100)]
        );
      }
    }
    return aid;
  });
  audit({ actorId: req.user.id, action: 'create', entity: 'adisyon', entityId: id, after: req.body });
  res.status(201).json({ adisyonId: id });
});

// POST /api/adisyonlar/import — NarPOS raporundan toplu içe aktarım (ayrıştırıcı ayrı modül)
router.post('/import', requireRole('admin', 'staff'), async (req, res) => {
  // Şimdilik yer tutucu: NarPOS ayrıştırıcısı parsers/narposParser.js içinde eklenecek.
  // İstemci, ay_ raporlarını önce parse edip satırları buraya gönderir.
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length) return res.status(400).json({ error: 'İçe aktarılacak satır yok' });
  const imported = await withTx(async (c) => {
    let n = 0;
    for (const it of items) {
      await c.query(
        `INSERT INTO adisyonlar(adisyon_no, tarih, odeme, amount, garson, note, source)
         VALUES ($1,$2,$3,$4,$5,$6,'narpos')`,
        [it.adisyon_no || null, it.tarih, it.odeme || null, Math.round(Number(it.amount) * 100), it.garson || null, it.note || null]
      );
      n++;
    }
    return n;
  });
  audit({ actorId: req.user.id, action: 'create', entity: 'adisyon', entityId: 'import', after: { count: imported } });
  res.status(201).json({ imported });
});

// POST /api/adisyonlar/narpos-yukle — NarPOS ürün satış PDF yükle:
//   periyot='gunluk' (varsayılan) → her gün için adisyon kaydı
//   periyot='aylik'   → tek aylık özet kaydı
// PDF ve ayrıştırma özeti belgeler tablosuna saklanır.
router.post('/narpos-yukle', upload.single('file'), requireRole('admin', 'staff'), async (req, res) => {
  const periyot = req.body?.periyot === 'aylik' ? 'aylik' : 'gunluk';
  if (!req.file) return res.status(400).json({ error: 'PDF dosyası gerekli' });
  try {
    const buf = readFileSync(req.file.path);
    const sonuc = await parseNarposUrun(buf);
    if (!sonuc.gunluk.length) {
      unlinkSync(req.file.path);
      return res.status(400).json({ error: 'PDF ayrıştırılamadı (ürün satış formatı değil?)' });
    }
    const dosyaAy = sonuc.dosyaAy;
    const tarihler = sonuc.gunluk;

    await withTx(async (c) => {
      if (periyot === 'aylik') {
        const kayitler = tarihler.slice(0, 1); // tek kayıt için tarihi baz al
        await c.query(
          `INSERT INTO adisyonlar(adisyon_no, masa, tarih, odeme, amount, note, source)
           VALUES ($1,$2,$3,$4,$5,$6,'narpos_pdf')`,
          [dosyaAy || tarihler[0].tarih, 'NarPOS AYLIK', dosyaAy ? dosyaAy + '-01' : tarihler[0].tarih, null,
           Math.round(sonuc.toplam * 100), `NarPOS ürün satış (${dosyaAy || '?'} — ${sonuc.gunluk.length} gün)`]
        );
      } else {
        for (const g of tarihler) {
          await c.query(
            `INSERT INTO adisyonlar(adisyon_no, masa, tarih, odeme, amount, note, source)
             VALUES ($1,$2,$3,$4,$5,$6,'narpos_pdf')`,
            [`${g.tarih}-gun`, 'GÜNLÜK TOPLAM', g.tarih, null, g.kurus,
             `NarPOS ürün satış (${dosyaAy || '?'})`]
          );
        }
      }
      // PDF + ayrıştırma özetini belgeler'e sakla (entity_id null — toplu import)
      await c.query(
        `INSERT INTO belgeler(entity, entity_id, filename, stored, mime, size, uploaded_by)
         VALUES ('adisyon', NULL, $1,$2,$3,$4,$5)`,
        [req.file.originalname, req.file.path, 'application/pdf', req.file.size, req.user.id]
      );
      await c.query(
        `INSERT INTO belgeler(entity, entity_id, filename, stored, mime, size, uploaded_by)
         VALUES ('adisyon_ozet', NULL, $1,$2,'application/json',$3,$4)`,
        [dosyaAy + '-gunluk.json', join(dirname(req.file.path), dosyaAy + '-gunluk.json'),
         Buffer.byteLength(JSON.stringify(tarihler)), req.user.id]
      );
      writeFileSync(join(dirname(req.file.path), dosyaAy + '-gunluk.json'), JSON.stringify(tarihler));
    });

    audit({ actorId: req.user.id, action: 'create', entity: 'adisyon', entityId: 'narpos_pdf', after: { periyot, toplam: sonuc.toplam, gun: sonuc.gunluk.length } });
    res.status(201).json({
      ok: true, periyot, dosyaAy,
      toplam: sonuc.toplam, gunSayisi: sonuc.gunluk.length, urunSayisi: sonuc.urunSayisi,
      gunluk: tarihler.slice(0, 5),
    });
  } catch (e) {
    try { unlinkSync(req.file.path); } catch {}
    console.error('NarPOS yükleme hatası:', e);
    res.status(500).json({ error: 'Yükleme/ayrıştırma hatası: ' + e.message });
  }
});

export default router;