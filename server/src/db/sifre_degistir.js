import bcrypt from 'bcryptjs';
import { query, pool } from '../db.js';

// Kullanıcı adını "bircil", şifreyi "123456" yap
const username = 'bircil';
const password = '123456';

const hash = await bcrypt.hash(password, 12);
const r = await query(
  `UPDATE users SET email=$1, password_hash=$2, updated_at=now() WHERE email=$3
   RETURNING email, name, role`,
  [username, hash, 'sahip@bircil.local']
);
if (r.rows.length) console.log('✓ Güncellendi:', JSON.stringify(r.rows[0]));
else console.error('Kullanıcı bulunamadı');
await pool.end();