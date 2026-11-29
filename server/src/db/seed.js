import { query, pool, withTx } from '../db.js';
import { hashPassword, audit } from '../auth.js';
import { config } from '../config.js';

// Seed: yönetici (admin) kullanıcısını oluşturur. İdempotent.
async function seed() {
  await withTx(async (c) => {
    const email = config.admin.email;
    const exist = await c.query('SELECT 1 FROM users WHERE email = $1', [email]);
    if (!exist.rows.length) {
      await c.query(
        `INSERT INTO users(email, name, password_hash, role) VALUES ($1,$2,$3,'admin')`,
        [email, config.admin.name, await hashPassword(config.admin.password)]
      );
      console.log(`✔ Yönetici oluşturuldu: ${email}`);
    } else {
      console.log(`Yönetici zaten var: ${email}`);
    }
  });
  await pool.end();
}

seed().catch((e) => {
  console.error('Seed hatası:', e.message);
  process.exit(1);
});