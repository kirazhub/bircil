import React, { useEffect, useState } from 'react';
import { api, fmtTL } from '../api.js';

const tip = { person: 'Kişi', firm: 'Firma', supplier: 'Tedarikçi', employee: 'Çalışan' };

export default function Kontaklar() {
  const [list, setList] = useState([]);
  const [err, setErr] = useState('');
  const [toplam, setToplam] = useState({ cikis: 0, supheli: 0 });

  useEffect(() => {
    api.get('/accounts/contacts/rapor')
      .then((d) => {
        setList(d.kontaklar);
        setToplam({
          cikis: d.kontaklar.reduce((s, k) => s + k.toplam_cikis, 0),
          supheli: d.kontaklar.reduce((s, k) => s + k.supheli_cikis, 0),
        });
      })
      .catch((e) => setErr(e.message));
  }, []);

  if (err) return <div className="page"><div className="err">{err}</div></div>;

  return (
    <div className="page">
      <h2>Kontak / Mutabakat Raporu</h2>
      <p className="muted">Kişi ve firmalara bankadan giden toplamlar (çıkış sırasına göre)</p>
      {list.length > 0 && (
        <div className="cards small">
          <div className="card warn"><div className="card-label">Toplam Çıkış</div><div className="card-value">{fmtTL(toplam.cikis)}</div></div>
          <div className="card warn"><div className="card-label">Şüpheli Çıkış</div><div className="card-value">{fmtTL(toplam.supheli)}</div></div>
        </div>
      )}
      <div className="list">
        {list.length === 0 && <div className="muted">Henüz kontak verisi yok.</div>}
        {list.map((k) => (
          <div key={k.id} className={'row ' + (k.supheli_cikis > 0 ? 'suspicious' : '')}>
            <div>
              <strong>{k.name}</strong>
              <span className="tag">{tip[k.type] || k.type}</span>
              {k.iban && <span className="muted"> · {k.iban}</span>}
              <div className="muted">{k.islem} işlem · {k.ilk} → {k.son}</div>
            </div>
            <div className="tx-right">
              <div className="tx-amt debit">−{fmtTL(k.toplam_cikis)}</div>
              {k.supheli_cikis > 0 && (
                <div className="muted" style={{ color: 'var(--red)' }}>⚠ şüpheli {fmtTL(k.supheli_cikis)}</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}