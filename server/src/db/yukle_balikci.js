import { pool } from '../db.js';

// Ekim 2026 Balıkçı raporu (PDF'ten) yükle.
const KART_CIRO = 11548655;
const NAKIT_CIRO = 284085;
const HARCAMALAR = 2605672;
const GELEN_PARA = 1850825;

await pool.query(
  `INSERT INTO balikci_raporlar(ay, kart_ciro, nakit_ciro, harcamalar, gelen_para, kaynak, meta)
   VALUES ('2026-10', $1, $2, $3, $4, 'pdf', $5)
   ON CONFLICT (ay) DO UPDATE SET
     kart_ciro=EXCLUDED.kart_ciro, nakit_ciro=EXCLUDED.nakit_ciro,
     harcamalar=EXCLUDED.harcamalar, gelen_para=EXCLUDED.gelen_para,
     kaynak='pdf', meta=EXCLUDED.meta`,
  [
    KART_CIRO * 100, NAKIT_CIRO * 100, HARCAMALAR * 100, GELEN_PARA * 100,
    JSON.stringify({
      harcama_kalemleri: {
        personel_elden: 532000, sosyal_medya: 30000, cicek: 8000, tip: 815400,
        saglik_sigorta: 18119, musteri_iade: 13800, havuz_su: 8750, yol_ucreti: 11000,
        prim: 130000, lojman_kira: 144020, balik_hal: 738300, kuru_gida: 43847,
        mazot_hgs: 16000, kaymak: 22836, dondurma: 9720, salgam: 10635,
        kola: 24735, lavabo_kozmetik: 5250, bira: 10610, firin_tamir: 5750, fistik: 6900,
      },
    }),
  ]
);
console.log('✔ Ekim 2026 balıkçı raporu yüklendi.');
await pool.end();