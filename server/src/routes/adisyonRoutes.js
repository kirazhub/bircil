import { Router } from 'express';
import { query, withTx } from '../db.js';
import { authUser, requireRole, audit } from '../auth.js';

const router = Router();
router.use(authUser);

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

export default router;