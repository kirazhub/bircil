import { Router } from 'express';
import { query } from '../db.js';
import { authUser, requireRole, audit } from '../auth.js';

const router = Router();
router.use(authUser);

// ---------- Mutabakat (kaçak tespiti) ----------

// Kartlı satış → banka kart/POS girişi eşleşmesi
async function kartMutabakat({ from, to }) {
  // a) Adisyon (elle girilen) kart satışları
  const ads = await query(
    `SELECT COALESCE(SUM(amount - COALESCE(discount,0) - COALESCE(iptal,0)),0)::bigint AS kart_satis
     FROM adisyonlar WHERE odeme = 'kart' AND tarih BETWEEN $1 AND $2`,
    [from, to]
  );
  // b) NarPOS aylık kart özeti (ay sonu "bit" tarihine göre dönemle çakışan aylar)
  const narpos = await query(
    `SELECT COALESCE(SUM(kart - COALESCE(iptal,0)),0)::bigint AS kart_satis
     FROM narpos_aylik WHERE bas <= $2 AND COALESCE(bit, bas) >= $1`,
    [from, to]
  );
  // Banka: POS/kart girişleri = class 'müşteri_tahsilat' (Garanti) VEYA Denizbank hesabı credit girişleri
  const bank = await query(
    `SELECT COALESCE(SUM(t.amount),0)::bigint AS kart_giris, COUNT(*)::int AS n
     FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE t.kind = 'credit'
       AND (t.post_date BETWEEN $1 AND $2 OR (t.post_date IS NULL AND t.entry_date BETWEEN $1 AND $2))
       AND (t.class = 'müşteri_tahsilat' OR a.code = '25876188')`,
    [from, to]
  );
  const expected = Number(ads.rows[0].kart_satis) + Number(narpos.rows[0].kart_satis);
  const actual = Number(bank.rows[0].kart_giris);
  const delta = actual - expected;
  return { expected, actual, delta, bankCount: bank.rows[0].n, fromAdisyon: Number(ads.rows[0].kart_satis), fromNarpos: Number(narpos.rows[0].kart_satis) };
}

// Nakit satış vs bankaya yatan nakit
async function nakitMutabakat({ from, to }) {
  const ads = await query(
    `SELECT COALESCE(SUM(amount - COALESCE(discount,0) - COALESCE(iptal,0)),0)::bigint AS nakit_satis
     FROM adisyonlar WHERE odeme = 'nakit' AND tarih BETWEEN $1 AND $2`,
    [from, to]
  );
  const narpos = await query(
    `SELECT COALESCE(SUM(nakit),0)::bigint AS nakit_satis
     FROM narpos_aylik WHERE bas <= $2 AND COALESCE(bit, bas) >= $1`,
    [from, to]
  );
  const bank = await query(
    `SELECT COALESCE(SUM(amount),0)::bigint AS nakit_giris
     FROM transactions
     WHERE kind = 'credit' AND entry_date BETWEEN $1 AND $2
       AND (class = 'nakit' OR description ILIKE '%nakit yat%' OR description ILIKE '%tediye%')`,
    [from, to]
  );
  const expected = Number(ads.rows[0].nakit_satis) + Number(narpos.rows[0].nakit_satis);
  const actual = Number(bank.rows[0].nakit_giris);
  return { expected, actual, delta: actual - expected, fromAdisyon: Number(ads.rows[0].nakit_satis), fromNarpos: Number(narpos.rows[0].nakit_satis) };
}

// Desen algılama: şüpheli işlemleri topla
async function desenTara({ from, to }) {
  const suspicious = [];
  // 1) Açıklamasız dikkat çekici çıkışlar (yuvarlak + büyük)
  const yuvarlak = await query(
    `SELECT id, amount, description, entry_date, account_id FROM transactions
     WHERE kind='debit' AND entry_date BETWEEN $1 AND $2
       AND (MOD(amount, 100000) = 0)
       AND amount >= 100000
       AND (description IS NULL OR description = '')
     ORDER BY amount DESC LIMIT 100`,
    [from, to]
  );
  yuvarlak.rows.forEach((r) =>
    suspicious.push({
      type: 'yuvarlak_aciklamasiz_cikis',
      severity: 'yuksek',
      ref_type: 'transaction',
      ref_id: r.id,
      title: `Yuvarlak ve açıklamasız çıkış: ${(r.amount / 100).toLocaleString('tr-TR')} TL`,
      detail: r.description || '(açıklama yok)',
    })
  );

  // 2) Açık (pending) kayıtlar — sınıflandırılmamış
  const pending = await query(
    `SELECT t.id, t.amount, t.kind, t.entry_date FROM transactions t
     WHERE t.pending = TRUE AND t.entry_date BETWEEN $1 AND $2 LIMIT 200`,
    [from, to]
  );
  pending.rows.forEach((r) =>
    suspicious.push({
      type: 'bekleyen_kayit',
      severity: 'orta',
      ref_type: 'transaction',
      ref_id: r.id,
      title: `${r.kind === 'debit' ? 'Çıkış' : 'Giriş'}: ${(r.amount / 100).toLocaleString('tr-TR')} TL onay/klas belirleme bekliyor`,
    })
  );

  // 3) Balıkla ilgili çıkışların olağandışı sıklığı / büyüklüğü (basit örnek)
  // İleride: güne göre, aynı kişiye çok ödeme, kanal değişimi vs.

  return suspicious;
}

// POST /api/reconcile/run — belirli bir dönem için mutabakat + uyarı üret
router.post('/reconcile/run', requireRole('admin'), async (req, res) => {
  const from = req.body?.from;
  const to = req.body?.to;
  if (!from || !to) return res.status(400).json({ error: 'from ve to tarihleri gerekli' });
  const kart = await kartMutabakat({ from, to });
  const nakit = await nakitMutabakat({ from, to });
  const desen = await desenTara({ from, to });

  // Özet + uyarılar
  const uyarilar = [];
  for (const d of desen) {
    const r = await query(
      `INSERT INTO uyarilar(type, severity, ref_type, ref_id, title, detail)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [d.type, d.severity, d.ref_type, d.ref_id, d.title, d.detail || null]
    );
    uyarilar.push(r.rows[0]);
  }

  res.json({
    period: { from, to },
    kart,
    nakit,
    newUyarilar: uyarilar,
    summary: {
      // kart farkı (>%3 komisyon eşiği aşarsa şüphe) — sadece bilgi
      kartFarkiOrani: kart.expected ? ((kart.delta / kart.expected) * 100).toFixed(2) + '%' : null,
    },
  });
});

// GET /api/reconcile/narpos — NarPOS aylık satış özeti
router.get('/reconcile/narpos', async (_req, res) => {
  const r = await query('SELECT * FROM narpos_aylik ORDER BY ay');
  res.json({ aylar: r.rows });
});

// GET /api/reconcile/supheli-kisi — kişi bazlı şüpheli çıkış özeti (kaçak takibi)
router.get('/reconcile/supheli-kisi', async (req, res) => {
  const { min = 0, from, to, limit = 20 } = req.query;
  const conds = [];
  const params = [];
  if (from) { params.push(from); conds.push(`t.entry_date >= $${params.length}`); }
  if (to) { params.push(to); conds.push(`t.entry_date <= $${params.length}`); }
  const where = conds.length ? ' AND ' + conds.join(' AND ') : '';
  params.push(Number(min) * 100, Number(limit));
  const r = await query(
    `SELECT c.name, c.type,
            COUNT(t.id)::int AS islem,
            COALESCE(SUM(t.amount) FILTER (WHERE t.kind='debit'),0)::bigint AS cikis,
            COALESCE(SUM(t.amount) FILTER (WHERE t.kind='debit' AND t.suspicious),0)::bigint AS supheli_cikis
     FROM contacts c JOIN transactions t ON t.contact_id = c.id
     WHERE 1=1 ${where}
     GROUP BY c.id
     HAVING COALESCE(SUM(t.amount) FILTER (WHERE t.kind='debit'),0) >= $${params.length - 1}
     ORDER BY cikis DESC
     LIMIT $${params.length}`,
    params
  );
  res.json({ kontaklar: r.rows.map((k) => ({
    ...k,
    cikis: Number(k.cikis), supheli_cikis: Number(k.supheli_cikis),
  })) });
});

// GET /api/reconcile/uyarilar?status=acik
router.get('/reconcile/uyarilar', async (req, res) => {
  const { status, severity, limit = 200, offset = 0 } = req.query;
  const conds = [];
  const params = [];
  if (status) { params.push(status); conds.push(`status = $${params.length}`); }
  if (severity) { params.push(severity); conds.push(`severity = $${params.length}`); }
  const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
  params.push(Number(limit), Number(offset));
  const r = await query(
    `SELECT * FROM uyarilar ${where} ORDER BY
       CASE severity WHEN 'yuksek' THEN 0 WHEN 'orta' THEN 1 ELSE 2 END,
       created_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  res.json({ uyarilar: r.rows, total: r.rowCount });
});

// POST /api/reconcile/uyarilar/:id/kapat
router.post('/reconcile/uyarilar/:id/kapat', requireRole('admin'), async (req, res) => {
  const r = await query(
    `UPDATE uyarilar SET status = 'kapatildi', closed_by = $1, closed_at = now()
     WHERE id = $2 RETURNING *`,
    [req.user.id, req.params.id]
  );
  if (!r.rows.length) return res.status(404).json({ error: 'Uyarı bulunamadı' });
  audit({ actorId: req.user.id, action: 'approve', entity: 'uyari', entityId: r.rows[0].id, after: { status: 'kapatildi' } });
  res.json({ uyari: r.rows[0] });
});

// GET /api/reconcile/dashboard — ana panel özeti
router.get('/dashboard', async (_req, res) => {
  const accounts = await query('SELECT id, bank, code, opening_balance FROM accounts WHERE is_active');
  const acik = await query(`SELECT COUNT(*)::int AS n FROM uyarilar WHERE status = 'acik'`);
  const bekleyen = await query(`SELECT COUNT(*)::int AS n FROM transactions WHERE pending = TRUE`);
  // bugünün adisyon toplamı (elle girilen + narpos yok günlük → adisyon tablosundan)
  const bugun = await query(
    `SELECT COALESCE(SUM(amount - COALESCE(discount,0) - COALESCE(iptal,0)),0)::bigint AS ciro FROM adisyonlar WHERE tarih = CURRENT_DATE`
  );
  // Net kârlılık (KDV düşülmüş): satış − (malzeme tahmini + sabit giderler) − satış×KDV
  // Yıl başından (Ocak) bugüne kümülatif kârlılık
  const yilbas = await query(
    `SELECT n.ay, n.toplam/100 AS satis, COALESCE(m.malzeme/100,0) AS malzeme,
            COALESCE(s.personel/100,0) AS personel, COALESCE(s.sgk/100,0) AS sgk,
            COALESCE(s.kira/100,0) AS kira, COALESCE(s.elektrik_su_gaz/100,0) AS elektrik,
            COALESCE(s.kdv_orani,0.10) AS kdv_orani
     FROM narpos_aylik n
     LEFT JOIN malzeme_tahmini m ON m.ay = n.ay
     CROSS JOIN LATERAL (SELECT * FROM sabit_giderler ORDER BY updated_at DESC LIMIT 1) s
     WHERE n.ay BETWEEN $1 AND $2
     ORDER BY n.ay`,
    [new Date().getFullYear() + '-01', new Date().toISOString().slice(0, 7)]
  );

  const karlilik = await query(
    `SELECT n.ay, n.toplam/100 AS satis,
            COALESCE(m.malzeme/100, 0) AS malzeme,
            COALESCE(s.personel/100, 0) AS personel,
            COALESCE(s.sgk/100, 0) AS sgk,
            COALESCE(s.kira/100, 0) AS kira,
            COALESCE(s.elektrik_su_gaz/100, 0) AS elektrik,
            COALESCE(s.kdv_orani, 0.10) AS kdv_orani
     FROM narpos_aylik n
     LEFT JOIN malzeme_tahmini m ON m.ay = n.ay
     CROSS JOIN LATERAL (SELECT * FROM sabit_giderler ORDER BY updated_at DESC LIMIT 1) s
     ORDER BY n.ay DESC LIMIT 13`
  );
  // Her hesabın son bakiyesi (en son balance_after)
  const sonBakiye = await query(
    `SELECT DISTINCT ON (account_id) account_id, balance_after
     FROM transactions
     ORDER BY account_id, entry_date DESC, created_at DESC`
  );
  const bakiyeMap = {};
  sonBakiye.rows.forEach((r) => { bakiyeMap[r.account_id] = r.balance_after; });

  // Yıl-başı kümülatif hesap
  const yb = yilbas.rows.reduce((acc, r) => {
    acc.satis += Number(r.satis) || 0;
    acc.malzeme += Number(r.malzeme) || 0;
    acc.gider += (Number(r.malzeme)||0) + (Number(r.personel)||0) + (Number(r.sgk)||0) + (Number(r.kira)||0) + (Number(r.elektrik)||0);
    const kdvOr = Number(r.kdv_orani)||0.10;
    acc.kdv += (Number(r.satis)||0) * kdvOr;
    return acc;
  }, { satis: 0, malzeme: 0, gider: 0, kdv: 0 });

  // Balıkçı operasyonu özetleri (ayrı kanat — ana kârlılığa karışmaz)
  const balikci = await query(
    `SELECT ay, kart_ciro, nakit_ciro, harcamalar, gelen_para FROM balikci_raporlar ORDER BY ay`
  );

  res.json({
    accounts: accounts.rows.map((a) => ({ ...a, son_bakiye: bakiyeMap[a.id] ?? a.opening_balance })),
    acikUyari: acik.rows[0].n,
    bekleyenKayit: bekleyen.rows[0].n,
    bugunCiro: bugun.rows[0].ciro / 100,
    balikci: balikci.rows.map((b) => ({
      ay: b.ay,
      ciro: (Number(b.kart_ciro) + Number(b.nakit_ciro)) / 100,
      kart: Number(b.kart_ciro) / 100,
      nakit: Number(b.nakit_ciro) / 100,
      harcamalar: Number(b.harcamalar) / 100,
      gelenPara: Number(b.gelen_para) / 100,
      net: (Number(b.kart_ciro) + Number(b.nakit_ciro) - Number(b.harcamalar)) / 100,
    })),
    yilbas: {
      satis: yb.satis,
      malzeme: yb.malzeme,
      gider: yb.gider,
      kdv: yb.kdv,
      netKar: yb.satis - yb.gider - yb.kdv,
      oran: yb.satis ? ((yb.satis - yb.gider - yb.kdv) / yb.satis * 100) : 0,
      malzemeOran: yb.satis ? ((yb.malzeme / yb.satis) * 100) : 0,
    },
    karlilik: karlilik.rows.map((r) => {
      const satis = Number(r.satis);
      const malzeme = Number(r.malzeme || 0);
      const gider = malzeme + Number(r.personel || 0) + Number(r.sgk || 0) + Number(r.kira || 0) + Number(r.elektrik || 0);
      const kdvOrani = Number(r.kdv_orani) || 0;
      const kdv = satis * kdvOrani;                       // satışın içindeki KDV
      const kar = satis - gider - kdv;                    // KDV düşülmüş net kâr
      return {
        ay: r.ay,
        satis,
        gider,
        kdv,
        kdvOrani,
        malzeme: malzeme,
        malzemeOran: satis ? ((malzeme / satis) * 100) : 0,
        personel: Number(r.personel || 0),
        sgk: Number(r.sgk || 0),
        kira: Number(r.kira || 0),
        elektrik: Number(r.elektrik || 0),
        brutKar: kar,        // net kâr (KDV düşülmüş)
        oran: satis ? (kar / satis * 100) : 0,
        // KDV hariç satış üzerinden de / hizmet sonrası göstermek istenirse:
        kdvSizSatis: satis - kdv,
      };
    }),
  });
});

export default router;