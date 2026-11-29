import { Router } from 'express';
import { query } from '../db.js';
import { authUser, requireRole, audit } from '../auth.js';

const router = Router();

// Tüm rotalar oturum ister; yazma işlemleri admin
router.use(authUser);

// GET /api/accounts
router.get('/', async (_req, res) => {
  const r = await query('SELECT * FROM accounts ORDER BY bank, code');
  res.json({ accounts: r.rows });
});

// GET /api/accounts/:id/summary — hesap özeti (son bakiye, hareket sayısı)
router.get('/:id/summary', async (req, res) => {
  const r = await query('SELECT * FROM accounts WHERE id = $1', [req.params.id]);
  if (!r.rows.length) return res.status(404).json({ error: 'Hesap bulunamadı' });
  const acc = r.rows[0];
  const s = await query(
    `SELECT
       COUNT(*)::int AS txn_count,
       COALESCE(SUM(CASE WHEN kind='credit' THEN amount ELSE 0 END),0) AS total_in,
       COALESCE(SUM(CASE WHEN kind='debit' THEN amount ELSE 0 END),0) AS total_out
     FROM transactions WHERE account_id = $1`,
    [acc.id]
  );
  res.json({ account: acc, summary: s.rows[0] });
});

// POST /api/accounts
router.post('/', requireRole('admin'), async (req, res) => {
  const { code, bank, branch, iban, account_type, opening_balance } = req.body || {};
  if (!bank) return res.status(400).json({ error: 'Banka adı gerekli' });
  const r = await query(
    `INSERT INTO accounts(code, bank, branch, iban, account_type, opening_balance)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING *`,
    [
      code || null,
      bank,
      branch || null,
      iban || null,
      account_type || 'vadesiz',
      Math.round(Number(opening_balance || 0) * 100),
    ]
  );
  audit({ actorId: req.user.id, action: 'create', entity: 'account', entityId: r.rows[0].id, after: r.rows[0] });
  res.status(201).json({ account: r.rows[0] });
});

// PATCH /api/accounts/:id
router.patch('/:id', requireRole('admin'), async (req, res) => {
  const { code, bank, branch, iban, account_type, opening_balance, is_active } = req.body || {};
  const sets = [];
  const params = [];
  if (code !== undefined) { params.push(code); sets.push(`code = $${params.length}`); }
  if (bank !== undefined) { params.push(bank); sets.push(`bank = $${params.length}`); }
  if (branch !== undefined) { params.push(branch); sets.push(`branch = $${params.length}`); }
  if (iban !== undefined) { params.push(iban); sets.push(`iban = $${params.length}`); }
  if (account_type !== undefined) { params.push(account_type); sets.push(`account_type = $${params.length}`); }
  if (opening_balance !== undefined) { params.push(Math.round(Number(opening_balance) * 100)); sets.push(`opening_balance = $${params.length}`); }
  if (is_active !== undefined) { params.push(Boolean(is_active)); sets.push(`is_active = $${params.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Değişiklik yok' });
  params.push(req.params.id);
  const r = await query(
    `UPDATE accounts SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`,
    params
  );
  if (!r.rows.length) return res.status(404).json({ error: 'Hesap bulunamadı' });
  audit({ actorId: req.user.id, action: 'update', entity: 'account', entityId: r.rows[0].id, after: r.rows[0] });
  res.json({ account: r.rows[0] });
});

// ---- Kontaklar ----

// GET /api/contacts
router.get('/contacts', async (_req, res) => {
  const r = await query(
    `SELECT c.*, (SELECT COUNT(*) FROM transactions t WHERE t.contact_id = c.id)::int AS txn_count
     FROM contacts c ORDER BY c.name`
  );
  res.json({ contacts: r.rows });
});

// GET /api/contacts/rapor — kişi/firma bazlı mutabakat özeti (kaçak takibi)
router.get('/contacts/rapor', async (_req, res) => {
  const r = await query(
    `SELECT c.id, c.name, c.type, c.iban, c.is_active,
            COUNT(t.id)::int AS islem,
            COALESCE(SUM(t.amount) FILTER (WHERE t.kind='debit'),0)::bigint AS toplam_cikis,
            COALESCE(SUM(t.amount) FILTER (WHERE t.kind='credit'),0)::bigint AS toplam_giris,
            COALESCE(SUM(t.amount) FILTER (WHERE t.kind='debit' AND t.suspicious),0)::bigint AS supheli_cikis,
            COUNT(t.id) FILTER (WHERE t.kind='debit' AND t.suspicious)::int AS supheli_islem,
            MIN(t.entry_date) AS ilk,
            MAX(t.entry_date) AS son
     FROM contacts c
     LEFT JOIN transactions t ON t.contact_id = c.id
     GROUP BY c.id
     ORDER BY toplam_cikis DESC NULLS LAST`
  );
  res.json({ kontaklar: r.rows.map((k) => ({
    ...k,
    toplam_cikis: Number(k.toplam_cikis || 0),
    toplam_giris: Number(k.toplam_giris || 0),
    supheli_cikis: Number(k.supheli_cikis || 0),
    net: Number(k.toplam_cikis || 0) - Number(k.toplam_giris || 0),
  })) });
});

// GET /api/contacts/:id — tek kontak detayı + hareketleri + kanal dağılımı
router.get('/contacts/:id', async (req, res) => {
  const contact = await query('SELECT * FROM contacts WHERE id=$1', [req.params.id]);
  if (!contact.rows.length) return res.status(404).json({ error: 'Kontak bulunamadı' });
  const c = contact.rows[0];

  const yillik = await query(
    `SELECT EXTRACT(YEAR FROM entry_date)::int AS yil,
            COALESCE(SUM(amount) FILTER (WHERE t.kind='debit'),0)::bigint AS cikis,
            COALESCE(SUM(amount) FILTER (WHERE t.kind='credit'),0)::bigint AS giris,
            COUNT(*)::int AS islem
     FROM transactions t WHERE t.contact_id=$1
     GROUP BY 1 ORDER BY 1`,
    [c.id]
  );

  const kanal = await query(
    `SELECT
       COALESCE(SUM(amount) FILTER (WHERE kind='debit' AND raw->>'kind' IN ('HVL','EFT_OUT','FAST_OUT')),0)::bigint AS havale,
       COALESCE(SUM(amount) FILTER (WHERE kind='debit' AND raw->>'kind' LIKE 'CASH%'),0)::bigint AS nakit_cek,
       COALESCE(SUM(amount) FILTER (WHERE kind='debit' AND class='kart_ödeme'),0)::bigint AS kart_odeme
     FROM transactions WHERE contact_id=$1`,
    [c.id]
  );

  const hareketler = await query(
    `SELECT t.id, t.entry_date, t.amount, t.kind, t.description, t.class, t.note,
            t.suspicious, t.pending, a.bank, a.code AS acc_code
     FROM transactions t LEFT JOIN accounts a ON a.id=t.account_id
     WHERE t.contact_id=$1
     ORDER BY t.entry_date DESC, t.created_at DESC
     LIMIT 500`,
    [c.id]
  );

  const toplam = hareketler.rows.reduce(
    (s, t) => {
      if (t.kind === 'debit') s.cikis += Number(t.amount);
      else s.giris += Number(t.amount);
      if (t.kind === 'debit' && t.suspicious) s.supheli += Number(t.amount);
      return s;
    },
    { cikis: 0, giris: 0, supheli: 0 }
  );

  res.json({
    contact: c,
    toplam,
    yillik: yillik.rows.map((y) => ({ ...y, cikis: Number(y.cikis), giris: Number(y.giris) })),
    kanal: { havale: Number(kanal.rows[0].havale), nakit_cek: Number(kanal.rows[0].nakit_cek), kart_odeme: Number(kanal.rows[0].kart_odeme) },
    hareketler: hareketler.rows.map((t) => ({ ...t, amount: Number(t.amount) })),
  });
});

// POST /api/contacts
router.post('/contacts', requireRole('admin', 'staff'), async (req, res) => {
  const { type, name, iban, note } = req.body || {};
  if (!name) return res.status(400).json({ error: 'İsim gerekli' });
  const r = await query(
    `INSERT INTO contacts(type, name, normalized, iban, note)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [type || 'person', name, normalizeName(name), iban || null, note || null]
  );
  audit({ actorId: req.user.id, action: 'create', entity: 'contact', entityId: r.rows[0].id, after: r.rows[0] });
  res.status(201).json({ contact: r.rows[0] });
});

export function normalizeName(name) {
  return String(name)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export default router;