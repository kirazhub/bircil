import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';

export default function Dashboard() {
  const [dash, setDash] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    api.get('/dashboard').then(setDash).catch((e) => setErr(e.message));
  }, []);

  if (err) return <div className="page"><div className="err">{err}</div></div>;
  if (!dash) return <div className="page"><div className="loading">Yükleniyor...</div></div>;

  return (
    <div className="page">
      <h2>Genel Görünüm</h2>
      <div className="cards">
        <div className="card accent">
          <div className="card-label">Bugünkü Ciro</div>
          <div className="card-value">{dash.bugunCiro.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} TL</div>
        </div>
        <div className="card warn">
          <div className="card-label">Açık Uyarı</div>
          <div className="card-value">{dash.acikUyari}</div>
        </div>
        <div className="card warn">
          <div className="card-label">Onay/Bekleyen</div>
          <div className="card-value">{dash.bekleyenKayit}</div>
        </div>
        <div className="card">
          <div className="card-label">Hesaplar</div>
          <div className="card-value">{dash.accounts.length}</div>
        </div>
      </div>

      {dash.accounts.length > 0 && (
        <div className="section">
          <h3>Hesaplar</h3>
          <div className="list">
            {dash.accounts.map((a) => (
              <div key={a.id} className="row">
                <div>
                  <strong>{a.bank}</strong> <span className="muted">{a.code}</span>
                </div>
                <div className="muted">Açılış: {(a.opening_balance / 100).toLocaleString('tr-TR')} TL</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="quick">
        <Link className="btn" to="/yukle">📥 Banka Dekontu Yükle</Link>
        <Link className="btn" to="/adisyonlar">🖩 Adisyon</Link>
        <Link className="btn" to="/mutabakat">⚖️ Mutabakat&nbsp;Çalıştır</Link>
      </div>
    </div>
  );
}