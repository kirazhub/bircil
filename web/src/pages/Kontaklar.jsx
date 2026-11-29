import React, { useEffect, useState } from 'react';
import { api, fmtTL } from '../api.js';

const tip = { person: 'Kişi', firm: 'Firma', supplier: 'Tedarikçi', employee: 'Çalışan' };

export default function Kontaklar() {
  const [list, setList] = useState([]);
  const [detay, setDetay] = useState(null);   // açık kontağın detayı
  const [hepsiAcik, setHepsiAcik] = useState(false);
  const [aciklar, setAciklar] = useState({});   // hepsi beraber için toggle seti
  const [err, setErr] = useState('');
  const [toplam, setToplam] = useState({ cikis: 0, supheli: 0 });

  async function loadRapor() {
    const d = await api.get('/accounts/contacts/rapor');
    setList(d.kontaklar);
    setToplam({
      cikis: d.kontaklar.reduce((s, k) => s + k.toplam_cikis, 0),
      supheli: d.kontaklar.reduce((s, k) => s + k.supheli_cikis, 0),
    });
  }
  useEffect(() => { loadRapor().catch((e) => setErr(e.message)); }, []);

  async function acDetay(id) {
    if (detay && detay.contact.id === id) { setDetay(null); return; }
    setErr('');
    try {
      const d = await api.get('/accounts/contacts/' + id);
      setDetay(d);
    } catch (e) { setErr(e.message); }
  }

  // "Hepsi beraber": tüm kontak detaylarını paralel yükle
  async function hepsiniYukle() {
    if (!hepsiAcik) {
      setErr('');
      try {
        const sonuclar = await Promise.all(
          list.slice(0, 40).map((k) => api.get('/accounts/contacts/' + k.id).catch(() => null))
        );
        const m = {};
        sonuclar.forEach((d, i) => { if (d && d.contact) m[d.contact.id] = d; });
        setAciklar(m);
        setHepsiAcik(true);
      } catch (e) { setErr(e.message); }
    } else {
      setAciklar({});
      setHepsiAcik(false);
    }
  }

  return (
    <div className="page">
      <h2>Kontak / Mutabakat Raporu</h2>
      <p className="muted">Tek tek detay için dokunun · "Hepsi beraber" düğmesi toplu açar</p>
      <div className="quick2">
        <button className="btn small" onClick={hepsiniYukle}>{hepsiAcik ? 'Kapat' : 'Hepsi Beraber'}</button>
      </div>
      {err && <div className="err">{err}</div>}
      {list.length > 0 && (
        <div className="cards small">
          <div className="card warn"><div className="card-label">Toplam Çıkış</div><div className="card-value">{fmtTL(toplam.cikis)}</div></div>
          <div className="card warn"><div className="card-label">Şüpheli Çıkış</div><div className="card-value">{fmtTL(toplam.supheli)}</div></div>
        </div>
      )}

      <div className="list">
        {list.length === 0 && <div className="muted">Henüz kontak verisi yok.</div>}
        {list.map((k) => (
          <KontakSatir key={k.id} k={k}
            open={!!((detay && detay.contact.id === k.id) || aciklar[k.id])}
            onToggle={() => acDetay(k.id)}
            detay={detay || aciklar[k.id] || null} />
        ))}
      </div>
    </div>
  );
}

function KontakSatir({ k, open, onToggle, detay }) {
  return (
    <div className={'kontak ' + (k.supheli_cikis > 0 ? 'suspicious' : '')}>
      <div className="row clickable" onClick={onToggle}>
        <div>
          <strong>{k.name}</strong>
          <span className="tag">{tip[k.type] || k.type}</span>
          {k.iban && <span className="muted"> · {k.iban}</span>}
          <div className="muted">{k.islem} işlem · {k.ilk} → {k.son}</div>
        </div>
        <div className="tx-right">
          <div className="tx-amt debit">−{fmtTL(k.toplam_cikis)}</div>
          {k.supheli_cikis > 0 && (
            <div className="muted" style={{ color: 'var(--red)' }}>⚠ {k.supheli_islem} şüpheli {fmtTL(k.supheli_cikis)}</div>
          )}
        </div>
      </div>

      {open && detay && (
        <div className="kontak-detay">
          <div className="cards small detay-kart">
            <div className="card"><div className="card-label">Toplam Çıkış</div><div className="card-value">{fmtTL(detay.toplam.cikis)}</div></div>
            <div className="card"><div className="card-label">Toplam Giriş</div><div className="card-value">+{fmtTL(detay.toplam.giris)}</div></div>
            <div className="card warn"><div className="card-label">Şüpheli Çıkış</div><div className="card-value">{fmtTL(detay.toplam.supheli)}</div></div>
          </div>

          <div className="section">
            <h4>Kanal Dağılımı</h4>
            <div className="kanal">
              <span>Havale/EFT {fmtTL(detay.kanal.havale)}</span>
              <span>Nakit Çekim {fmtTL(detay.kanal.nakit_cek)}</span>
              <span>Kart Ödeme {fmtTL(detay.kanal.kart_odeme)}</span>
            </div>
          </div>

          <div className="section">
            <h4>Yıllık Dağılım</h4>
            {detay.yillik.map((y) => (
              <div key={y.yil} className="row yil">
                <strong>{y.yil}</strong>
                <span className="muted">{y.islem} işlem</span>
                <span>−{fmtTL(y.cikis)}</span>
              </div>
            ))}
          </div>

          <div className="section">
            <h4>Hareket Dökümü ({detay.hareketler.length})</h4>
            <div className="list tiny">
              {detay.hareketler.map((t) => (
                <div key={t.id} className={'row tiny-row ' + (t.suspicious ? 'suspicious' : '')}>
                  <div>
                    <div className="tx-date">{String(t.entry_date).slice(0, 10)} · {t.bank} {t.acc_code}</div>
                    <div className="tx-desc">{t.description || <i>Açıklama yok</i>}</div>
                    <div className="tx-meta">{t.class}{t.note ? ' · ' + t.note : ''}</div>
                  </div>
                  <div className={'tx-amt ' + t.kind}>{t.kind === 'credit' ? '+' : '−'}{fmtTL(t.amount)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}