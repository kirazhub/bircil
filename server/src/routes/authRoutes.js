import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { query } from '../db.js';
import {
  hashPassword,
  verifyPassword,
  signToken,
  authUser,
  requireRole,
  audit,
} from '../auth.js';

const router = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Çok fazla deneme. 15 dk sonra tekrar deneyin.' },
});

// POST /api/auth/login
router.post('/login', loginLimiter, async (req, res) => {
  const email = (req.body?.email || '').toLowerCase().trim();
  const password = req.body?.password || '';
  if (!email || !password) {
    return res.status(400).json({ error: 'E-posta ve şifre gerekli' });
  }
  const row = await query('SELECT * FROM users WHERE email = $1', [email]);
  const user = row.rows[0];
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    return res.status(401).json({ error: 'E-posta veya şifre hatalı' });
  }
  if (!user.is_active) {
    return res.status(403).json({ error: 'Hesap pasif' });
  }
  const token = signToken(user);
  audit({ actorId: user.id, action: 'login', entity: 'user', entityId: user.id });
  res.json({ token, user: publicUser(user) });
});

// GET /api/auth/me
router.get('/me', authUser, async (req, res) => {
  res.json({ user: req.user });
});

// POST /api/auth/change-password
router.post('/change-password', authUser, async (req, res) => {
  const { current, next: nextPass } = req.body || {};
  if (!current || !nextPass || nextPass.length < 8) {
    return res.status(400).json({ error: 'Güncel şifre ve en az 8 karakterlik yeni şifre gerekli' });
  }
  const row = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
  const user = row.rows[0];
  if (!(await verifyPassword(current, user.password_hash))) {
    return res.status(400).json({ error: 'Güncel şifre hatalı' });
  }
  await query('UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2', [
    await hashPassword(nextPass),
    req.user.id,
  ]);
  audit({ actorId: req.user.id, action: 'update', entity: 'user', entityId: req.user.id, after: { passwordChanged: true } });
  res.json({ ok: true });
});

// ---- Kullanıcı yönetimi (yalnız admin) ----

// GET /api/users
router.get('/', authUser, requireRole('admin'), async (_req, res) => {
  const r = await query(
    `SELECT id, email, name, role, is_active, created_at FROM users ORDER BY created_at`
  );
  res.json({ users: r.rows });
});

// POST /api/users
router.post('/', authUser, requireRole('admin'), async (req, res) => {
  const { email, name, password, role } = req.body || {};
  if (!email || !name || !password || !role) {
    return res.status(400).json({ error: 'E-posta, ad, şifre ve rol gerekli' });
  }
  const validRoles = ['admin', 'staff', 'readonly'];
  if (!validRoles.includes(role)) {
    return res.status(400).json({ error: 'Geçersiz rol' });
  }
  const emailNorm = email.toLowerCase().trim();
  const exists = await query('SELECT 1 FROM users WHERE email = $1', [emailNorm]);
  if (exists.rows.length) {
    return res.status(409).json({ error: 'Bu e-posta zaten kayıtlı' });
  }
  const r = await query(
    `INSERT INTO users(email, name, password_hash, role)
     VALUES ($1,$2,$3,$4) RETURNING id, email, name, role, is_active, created_at`,
    [emailNorm, name, await hashPassword(password), role]
  );
  const u = r.rows[0];
  audit({ actorId: req.user.id, action: 'create', entity: 'user', entityId: u.id, after: { email: u.email, role: u.role } });
  res.status(201).json({ user: u });
});

// PATCH /api/users/:id — rol / aktiflik / ad
router.patch('/:id', authUser, requireRole('admin'), async (req, res) => {
  const { name, role, is_active } = req.body || {};
  const sets = [];
  const params = [];
  const id = req.params.id;
  if (name !== undefined) { params.push(name); sets.push(`name = $${params.length}`); }
  if (role !== undefined) {
    if (!['admin', 'staff', 'readonly'].includes(role)) return res.status(400).json({ error: 'Geçersiz rol' });
    params.push(role); sets.push(`role = $${params.length}`);
  }
  if (is_active !== undefined) { params.push(Boolean(is_active)); sets.push(`is_active = $${params.length}`); }
  if (!sets.length) return res.status(400).json({ error: 'Değişiklik yok' });
  params.push(id);
  const r = await query(
    `UPDATE users SET ${sets.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING id, email, name, role, is_active, created_at`,
    params
  );
  if (!r.rows.length) return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
  audit({ actorId: req.user.id, action: 'update', entity: 'user', entityId: id, after: { ...req.body } });
  res.json({ user: r.rows[0] });
});

function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    is_active: u.is_active,
  };
}

export default router;