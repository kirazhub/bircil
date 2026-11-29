import { pool } from '../db.js';

const r = await pool.query(
  `SELECT a.id ida, a.name ada, b.id idb, b.name adb FROM contacts a JOIN contacts b ON b.id<>a.id
    WHERE translate(lower(a.name),'-_. ','') = translate(lower(b.name),'-_. ','') AND a.name<>b.name`
);
const dildi = new Set();
for (const c of r.rows) {
  if (dildi.has(c.ida) || dildi.has(c.idb)) continue;
  const hedef = c.ada.length >= c.adb.length ? c.ida : c.idb;
  const kisa = hedef === c.ida ? c.idb : c.ida;
  await pool.query('UPDATE transactions SET contact_id=$1 WHERE contact_id=$2', [hedef, kisa]);
  await pool.query('DELETE FROM contacts WHERE id=$1', [kisa]);
  dildi.add(hedef); dildi.add(kisa);
}
console.log('birleştirilen çift:', dildi.size / 2);
await pool.end();