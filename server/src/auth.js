import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomBytes, createHash } from 'node:crypto';
import { config } from '../config.js';
import { query } from '../db.js';

const ROUNDS = 12;

export function hashPassword(plain) {
  return bcrypt.hash(plain, ROUNDS);
}

export function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

export function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, name: user.name },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export function hashToken(plain) {
  return createHash('sha256').update(plain).digest('hex');
}

export async function authUser(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: 'Oturum gerekli' });
  }
  try {
    const payload = jwt.verify(token, config.jwtSecret);
    const row = await query('SELECT id, email, name, role, is_active FROM users WHERE id = $1', [
      payload.sub,
    ]);
    if (!row.rows.length || !row.rows[0].is_active) {
      return res.status(401).json({ error: 'Geçersiz veya pasif kullanıcı' });
    }
    req.user = row.rows[0];
    next();
  } catch {
    return res.status(401).json({ error: 'Geçersiz veya süresi dolmuş oturum' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Oturum gerekli' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Bu işlem için yetkiniz yok' });
    }
    next();
  };
}

// Audit log yardımcısı
export async function audit({ actorId, action, entity, entityId, before, after }) {
  try {
    await query(
      `INSERT INTO audit_log(actor_id, action, entity, entity_id, before, after)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [actorId || null, action, entity, entityId || null, before || null, after || null]
    );
  } catch (err) {
    // Audit hatası işlemi durdurmasın ama logla
    console.error('Audit kaydı yazılamadı:', err.message);
  }
}