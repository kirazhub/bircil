import React, { useState, useEffect } from 'react';
import { api, fmtTL } from '../api.js';
import { isAdmin } from '../auth.js';

const severBtn = { yuksek: 'hk', orta: 'md', dusuk: 'lw' };

function tipLabel(t) {
  return ({ person: 'Kişi', firm: 'Firma', supplier: 'Tedarik', employee: 'Çalışan' }[t] || t);
}

export default function Reconcile() {
  const today = new Date().toISOString().slice(0, 10);
  const first = new Date();
  first.setDate(1);
  const [from, setFrom] = useState(first.toISOString().slice(0, 10));
  const [to, setTo] = useState(today);
  const [result, setResult] = useState(null);
  const [uyarilar, setUyarilar] = useState([]);
  const [supheliKisi, setSupheliKisi] = useState([]);
  const [kisiErr, setKisiErr] = useState('');
  const [err, setErr] = useState('');
  const canClose = isAdmin();

  useEffect(() => {
    api.get('/reconcile/supheli-kisi?min=100000')
      .then((d) => setSupheliKisi(d.kontaklar))
      .catch((e) => setKisiErr(e.message));
  }, []);

  async function run() {
    setErr('');
    try {
      const r = await api.post('/reconcile/run', { from, to });
      setResult(r);
      loadUyarilar();
    } catch (e) { setErr(e.message); }
  }
  async function loadUyarilar() {
    try {
      const r = await api.get('/reconcile/uyarilar?status=acik');
      setUyarilar(r.uyarilar);
    } catch (e) { setErr(e.message); }
  }

  return (
    <div className="page">
      <h2>Mutabakat &amp; Kaçak Tespiti</h2>
      <div className="filters">
        <label>Başlangıç <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Bitiş <input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button className="btn primary" onClick={run}>⚖️ Mutabakatı Çalıştır</button>
      </div>
      {err && <div className="err">{err}</div>}

      {result && (
        <div className="section">
          <h3>Mutabakat Sonucu ({result.period.from} → {result.period.to})</h3>
          <div className="cards">
            <div className="card">
              <div className="card-label">Kartlı Satış (Adisyon)</div>
              <div className="card-value">{fmtTL(result.kart.expected)}</div>
            </div>
            <div className="card">
              <div className="card-label">Bankaya Gelen Kart</div>
              <div className="card-value">{fmtTL(result.kart.actual)}</div>
            </div>
            <div className="card {delta?'warn':''}">
              <div className="card-label">Kart Fark</div>
              <div className="card-value">{result.kart.delta >= 0 ? '+' : ''}{fmtTL(result.kart.delta)}</div>
              <div className="muted">Oran: {result.summary.kartFarkiOrani}</div>
            </div>
            <div className="card">
              <div className="card-label">Nakit Satış → Yatırılan</div>
              <div className="card-value">{fmtTL(result.nakit.actual)}</div>
              <div className="muted">Satış: {fmtTL(result.nakit.expected)}</div>
            </div>
          </div>
          <p className="muted">
            Fark büyük oranda komisyon/Jok sayımı olabilir; %3 üstü incele. Yeni şüpheli uyarı sayısı: <strong>{result.newUyarilar.length}</strong>
          </p>
        </div>
      )}

      <div className="section">
        <h3>Kişi Bazlı Şüpheli Çıkış (&gt; 100 bin TL)</h3>
        {kisiErr && <div className="err">{kisiErr}</div>}
        {supheliKisi.length === 0 && <div className="muted">Şüpheli kişi verisi yok.</div>}
        <div className="list">
          {supheliKisi.map((k) => (
            <div key={k.name + k.type} className={'row ' + (k.supheli_cikis > 0 ? 'suspicious' : '')}>
              <div>
                <strong>{k.name}</strong>
                <span className="tag">{tipLabel(k.type)}</span>
                <div className="muted">{k.islem} işlem</div>
              </div>
              <div className="tx-right">
                <div className="tx-amt debit">−{fmtTL(k.cikis)}</div>
                {k.supheli_cikis > 0 && <div className="muted" style={{ color: 'var(--red)' }}>⚠ {fmtTL(k.supheli_cikis)}</div>}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="section">
        <h3>Açık Uyarılar</h3>
        {uyarilar.length === 0 && <div className="muted">Açık uyarı yok.</div>}
        {uyarilar.map((u) => (
          <div key={u.id} className={'row ' + (u.severity === 'yuksek' ? 'suspicious' : '')}>
            <div>
              <span className={'sev ' + severBtn[u.severity]}>{u.severity}</span>
              <strong>{u.title}</strong>
              {u.detail && <div className="muted">{u.detail}</div>}
            </div>
            {canClose && <button className="btn small" onClick={() => close(u.id)}>Kapat</button>}
          </div>
        ))}
      </div>
    </div>
  );

  async function close(id) {
    try {
      await api.post('/reconcile/uyarilar/' + id + '/kapat');
      loadUyarilar();
    } catch (e) { alert(e.message); }
  }
}