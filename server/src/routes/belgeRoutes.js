import { Router } from 'express';
import multer from 'multer';
import { readFileSync, mkdirSync, writeFileSync, unlinkSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { query } from '../db.js';
import { authUser, requireRole, audit } from '../auth.js';
import { config } from '../config.js';

const router = Router();
router.use(authUser, requireRole('admin', 'staff'));

const storage = multer.diskStorage({
  destination: (_r, _f, cb) => { const d = join(config.uploadDir, 'dokuman'); mkdirSync(d, { recursive: true }); cb(null, d); },
  filename: (_r, f, cb) => cb(null, `${Date.now()}-${f.originalname.replace(/[^\w.\-çğıöşüÇĞİÖŞÜ ]/g, '_')}`),
});
const upload = multer({ storage, limits: { fileSize: 60 * 1024 * 1024 } });

// POST /api/belgeler/yukle — her türlü dosya. hedef + açıklama istemci seçer.
router.post('/yukle', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Dosya gerekli' });
  const hedef = req.body?.hedef || 'diger';          // banka|adisyon|gider|balikci|kontak|vergi|diger
  const aciklama = req.body?.aciklama || '';
  const ay = req.body?.ay || null;                    // isteğe bağlı '2026-10'
  try {
    const ins = await query(
      `INSERT INTO belgeler(entity, entity_id, filename, stored, mime, size, note, ay_str, uploaded_by)
       VALUES ($1, NULL, $2, $3, $4, $5, $6, $7, $8) RETURNING id, filename, mime, size, note, ay_str, entity`,
      [hedef, req.file.originalname, req.file.path, req.file.mimetype, req.file.size, aciklama, ay, req.user.id]
    );
    audit({ actorId: req.user.id, action: 'create', entity: 'belge', entityId: ins.rows[0].id, after: { hedef, dosya: req.file.originalname } });
    res.status(201).json({ belge: ins.rows[0] });
  } catch (e) {
    try { unlinkSync(req.file.path); } catch {}
    console.error('Belge yükleme hatası:', e);
    res.status(500).json({ error: 'Belge yüklenemedi: ' + e.message });
  }
});

// GET /api/belgeler?hedef=&ay=
router.get('/', async (req, res) => {
  const { hedef, ay, q, limit = 300, offset = 0 } = req.query;
  const conds = []; const params = [];
  if (hedef) { params.push(hedef); conds.push(`entity = $${params.length}`); }
  if (ay) { params.push(ay); conds.push(`ay_str = $${params.length}`); }
  if (q) { params.push(`%${q}%`); conds.push(`(filename ILIKE $${params.length} OR note ILIKE $${params.length})`); }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  params.push(Number(limit), Number(offset));
  const r = await query(
    `SELECT b.*, u.name AS yukleyen FROM belgeler b
     LEFT JOIN users u ON u.id = b.uploaded_by
     ${where} ORDER BY b.uploaded_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  res.json({ belgeler: r.rows, total: r.rowCount });
});

// GET /api/belgeler/:id/indir — dosya içeriği
router.get('/:id/indir', async (req, res) => {
  const r = await query('SELECT * FROM belgeler WHERE id=$1', [req.params.id]);
  if (!r.rows.length) return res.status(404).json({ error: 'Belge yok' });
  const b = r.rows[0];
  try {
    const data = readFileSync(b.stored);
    res.setHeader('Content-Type', b.mime || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(b.filename)}"`);
    res.end(data);
  } catch (e) {
    res.status(404).json({ error: 'Dosya bulunamadı (sunucuda silinmiş olabilir)' });
  }
});

// DELETE /api/belgeler/:id
router.delete('/:id', requireRole('admin'), async (req, res) => {
  const r = await query('SELECT * FROM belgeler WHERE id=$1', [req.params.id]);
  if (!r.rows.length) return res.status(404).json({ error: 'Belge yok' });
  await query('DELETE FROM belgeler WHERE id=$1', [req.params.id]);
  try { unlinkSync(r.rows[0].stored); } catch {}
  audit({ actorId: req.user.id, action: 'delete', entity: 'belge', entityId: req.params.id, before: { filename: r.rows[0].filename } });
  res.json({ ok: true });
});

export default router;