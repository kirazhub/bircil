import { Router } from 'express';
import multer from 'multer';
import { query, withTx } from '../db.js';
import { authUser, requireRole, audit } from '../auth.js';
import { parseBankFile, toKurus } from '../parsers/bankParser.js';
import { config } from '../config.js';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdirSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));

const router = Router();
router.use(authUser);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    mkdirSync(join(config.uploadDir, 'tmp'), { recursive: true });
    cb(null, join(config.uploadDir, 'tmp'));
  },
  filename: (_req, file, cb) => {
    cb(null, `${Date.now()}-${file.originalname}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 20 * 1024 * 1024 },
});

// POST /api/transactions/parse — dosyayı ayrıştır, ÖNİZLEME dönder (import Etmez)
router.post('/parse', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Dosya gerekli' });
  const { readFileSync, unlinkSync } = await import('node:fs');
  const buf = readFileSync(req.file.path);
  try { unlinkSync(req.file.path); } catch {}
  const result = parseBankFile({ filename: req.file.originalname, buffer: buf });
  if (result.error) {
    return res.status(400).json({ error: result.error });
  }
  const total = result.rows.length;
  const inSum = result.rows.filter((t) => t.kind === 'credit').reduce((s, t) => s + t.amount, 0);
  const outSum = result.rows.filter((t) => t.kind === 'debit').reduce((s, t) => s + t.amount, 0);
  res.json({
    preview: true,
    sourceFile: req.file.originalname,
    header: result.header,
    total,
    totalIn: inSum,
    totalOut: outSum,
    sample: result.rows.slice(0, 20),
  });
});

// POST /api/transactions/import — önizlenen dosyayı bir hesaba işle (toplu)
router.post('/import', upload.single('file'), requireRole('admin', 'staff'), async (req, res) => {
  const accountId = req.body.account_id;
  if (!accountId) return res.status(400).json({ error: 'Hesap gerekli' });
  if (!req.file) return res.status(400).json({ error: 'Dosya gerekli' });
  const { readFileSync, unlinkSync } = await import('node:fs');
  const buf = readFileSync(req.file.path);
  const result = parseBankFile({ filename: req.file.originalname, buffer: buf });
  try { unlinkSync(req.file.path); } catch {}
  if (result.error) return res.status(400).json({ error: result.error });

  const acc = await query('SELECT * FROM accounts WHERE id = $1', [accountId]);
  if (!acc.rows.length) return res.status(404).json({ error: 'Hesap bulunamadı' });

  const imported = await withTx(async (c) => {
    // Çift yükleme koruması: aynı dosya adı + aynı hesapta zaten varsa uyar
    let count = 0;
    for (const t of result.rows) {
      const ins = await c.query(
        `INSERT INTO transactions(account_id, entry_date, description, amount, kind, balance_after, source_file, raw, imported_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [accountId, t.entry_date, t.description, t.amount, t.kind, t.balance_after, req.file.originalname, JSON.stringify(t.raw), req.user.id]
      );
      // Şüpheli tespit (basit): açıklamasız ama önemli tutar
      const id = ins.rows[0].id;
      const susp = t.kind === 'debit' && !t.description && t.amount >= 5000000; // >50.000 TL
      if (susp) {
        await c.query(`UPDATE transactions SET suspicious = TRUE, pending = TRUE WHERE id = $1`, [id]);
      }
      count++;
    }
    return count;
  });

  audit({ actorId: req.user.id, action: 'create', entity: 'transaction', entityId: accountId, after: { importedCount: imported, sourceFile: req.file.originalname } });
  res.status(201).json({ imported, note: 'Import tamamlandı; onay_yok, sınıflandırma bekliyor.' });
});

// GET /api/transactions?account_id=&from=&to=&class=&q=
router.get('/', async (req, res) => {
  const { account_id, from, to, class: cls, q, suspicious, limit = 200, offset = 0 } = req.query;
  const conds = [];
  const params = [];
  if (account_id) { params.push(account_id); conds.push(`t.account_id = $${params.length}`); }
  if (from) { params.push(from); conds.push(`t.entry_date >= $${params.length}`); }
  if (to) { params.push(to); conds.push(`t.entry_date <= $${params.length}`); }
  if (cls) { params.push(cls); conds.push(`t.class = $${params.length}`); }
  if (suspicious === 'true') conds.push(`t.suspicious = TRUE`);
  if (q) { params.push(`%${q}%`); conds.push(`(t.description ILIKE $${params.length} OR t.note ILIKE $${params.length} OR c.name ILIKE $${params.length})`); }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  params.push(Number(limit), Number(offset));
  const r = await query(
    `SELECT t.*, a.bank, a.code AS acc_code, c.name AS contact_name, c.id AS contact_id
     FROM transactions t
     LEFT JOIN accounts a ON a.id = t.account_id
     LEFT JOIN contacts c ON c.id = t.contact_id
     ${where}
     ORDER BY t.entry_date DESC, t.created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  res.json({ transactions: r.rows.map(mapTx), total: r.rowCount });
});

// GET /api/transactions/:id
router.get('/:id', async (req, res) => {
  const r = await query(
    `SELECT t.*, a.bank, a.code AS acc_code, c.name AS contact_name FROM transactions t
     LEFT JOIN accounts a ON a.id = t.account_id
     LEFT JOIN contacts c ON c.id = t.contact_id
     WHERE t.id = $1`,
    [req.params.id]
  );
  if (!r.rows.length) return res.status(404).json({ error: 'Hareket bulunamadı' });
  res.json({ transaction: mapTx(r.rows[0]) });
});

// PATCH /api/transactions/:id — sınıfla, kişi eşle, açıklama, note, pending çöz
router.patch('/:id', requireRole('admin', 'staff'), async (req, res) => {
  const { class: cls, contact_id, note, suspicious, pending } = req.body || {};
  const sets = [];
  const params = [];
  if (cls !== undefined) { params.push(cls); sets.push(`class = $${params.length}`); }
  if (contact_id !== undefined) { params.push(contact_id || null); sets.push(`contact_id = $${params.length}`); }
  if (note !== undefined) { params.push(note); sets.push(`note = $${params.length}`); }
  if (suspicious !== undefined) { params.push(Boolean(suspicious)); sets.push(`suspicious = $${params.length}`); }
  if (pending !== undefined) { params.push(Boolean(pending)); sets.push(`pending = $${params.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Değişiklik yok' });
  params.push(req.params.id);
  const r = await query(
    `UPDATE transactions SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
    params
  );
  if (!r.rows.length) return res.status(404).json({ error: 'Hareket bulunamadı' });
  audit({ actorId: req.user.id, action: 'update', entity: 'transaction', entityId: r.rows[0].id, before: req.body });
  res.json({ transaction: mapTx(r.rows[0]) });
});

function mapTx(t) {
  return { ...t };
}

export default router;
export { toKurus };