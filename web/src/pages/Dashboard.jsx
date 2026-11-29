import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fmtTL, fmtTLDiren } from '../api.js';

function hesapBakiyesi(a) {
  const b = a.son_bakiye ?? a.opening_balance;
  return (Number(b) / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
}

async function raporIndir() {
  // Aynı sekmede yıllık kârlılık PDF'ini göster (token header → fetch blob)
  try {
    const token = localStorage.getItem('bircil_token');
    const resp = await fetch('/api/rapor/yillik-karlilik.pdf', {
      headers: { Authorization: 'Bearer ' + token },
    });
    if (!resp.ok) throw new Error('Rapor üretilemedi');
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    window.open(url, '_self');
  } catch (e) {
    alert('Rapor hatası: ' + e.message);
  }
}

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
          <div className="card-label">Hesap</div>
          <div className="card-value">{dash.accounts.length}</div>
        </div>
      </div>

      {dash.accounts.length > 0 && (
        <div className="section">
          <h3>Hesaplar ve Bakiyeler</h3>
          <div className="list">
            {dash.accounts.map((a) => (
              <div key={a.id} className="row">
                <div>
                  <strong>{a.bank}</strong> <span className="muted"> · {a.code}</span>
                  {a.account_type === 'pos_bloke' && <span className="tag">POS</span>}
                </div>
                <div className="bal">{a.son_bakiye == null ? '—' : hesapBakiyesi(a) + ' TL'}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {dash.balikci && dash.balikci.length > 0 && (
        <div className="section">
          <h3>🛶 Balıkçı Operasyonu <span className="muted">· ayrı kanat</span></h3>
          <div className="list">
            {dash.balikci.map((b) => (
              <div key={b.ay} className="row kar">
                <div>
                  <strong>{b.ay.replace('-', ' ')}</strong>
                  <div className="muted">Ciro {fmtTLDiren(b.ciro)} · Harcama {fmtTLDiren(b.harcamalar)}</div>
                </div>
                <div className="kar-right">
                  <div className={'kar-oran ' + (b.net >= 0 ? 'pos' : 'neg')}>{fmtTLDiren(b.net)}</div>
                  <div className="muted">net</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="section">
        <h3>Kârlılık — Net (KDV düşülmüş) <span className="muted">· tüm yıl</span></h3>
        <div className="section-actions">
          <button className="btn primary small" onClick={raporIndir}>📄 Yıllık Rapor (PDF)</button>
        </div>
        <KarlilikGrafik veri={dash.karlilik} />
        {dash.yilbas && (
          <div className="yilbas-kart">
            <div><strong>Yıl Başından ({dash.yilbas.satis ? '2026' : 'Bugün'})</strong></div>
            <div className="karlilik-row">
              <div>Satış <strong>{fmtTLDiren(dash.yilbas.satis)}</strong></div>
              {dash.yilbas.malzeme != null && <div>Malzeme <strong>{fmtTLDiren(dash.yilbas.malzeme)}</strong></div>}
              <div className="malzeme-oran">Malzeme Oranı <strong>%{dash.yilbas.malzemeOran.toFixed(1)}</strong></div>
              <div>Gider <strong>{fmtTLDiren(dash.yilbas.gider)}</strong></div>
              <div>KDV <strong>{fmtTLDiren(dash.yilbas.kdv)}</strong></div>
            </div>
            <div className="karlilik-net">
              <span>
                Net Kâr <strong>{fmtTLDiren(dash.yilbas.netKar)}</strong>
                <span className="muted"> · gerçek satış + rapor malzeme</span>
              </span>
              <span className={'kar-oran ' + (dash.yilbas.oran >= 0 ? 'pos' : 'neg')}>
                %{dash.yilbas.oran.toFixed(1)}
              </span>
            </div>
          </div>
        )}
        <div className="list">
          {dash.karlilik.map((k) => (
            <AySatir key={k.ay} k={k} />
          ))}
        </div>
      </div>

      <div className="quick">
        <Link className="btn" to="/mutabakat">⚖️ Mutabakat&nbsp;Çalıştır</Link>
      </div>
    </div>
  );
}

// Kârlılık grafiği (mobil uyumlu, saf CSS bar) — her ay: net kâr + malzeme oranı
function KarlilikGrafik({ veri }) {
  if (!veri || !veri.length) return null;
  const veriler = [...veri].sort((a, b) => a.ay.localeCompare(b.ay)); // Ocak'tan →
  const maxOran = Math.max(...veriler.map((k) => k.oran), 1);
  return (
    <div className="kar-grafik">
      <div className="bar-row">
        {veriler.map((k) => {
          const netYuk = Math.max(6, (Math.max(k.oran, 0) / maxOran) * 100);
          const malzYuk = Math.max(4, (Math.min(k.malzemeOran, maxOran) / maxOran) * 100);
          return (
            <div key={k.ay} className="bar-col">
              <div className="bar-top">
                <span className="bar-net pos">{k.oran.toFixed(0)}%</span>
              </div>
              <div className="bar-track">
                <div className="bar-fill bar-malzeme" style={{ height: malzYuk + '%' }} title={`${k.ay} malzeme %${k.malzemeOran.toFixed(1)}`} />
                <div className="bar-fill bar-netbar" style={{ height: netYuk + '%' }} title={`${k.ay} net %${k.oran.toFixed(1)}`} />
              </div>
              <div className="bar-ay">{k.ay.slice(5)}</div>
            </div>
          );
        })}
      </div>
      <div className="bar-legend">
        <span><i className="dot net"></i> Net kâr</span>
        <span><i className="dot malz"></i> Malzeme oranı</span>
      </div>
    </div>
  );
}

// Ay satırı — tıklayınca detay açılır
function AySatir({ k }) {
  const [acik, setAcik] = useState(false);
  return (
    <>
      <div className="row kar clickable" onClick={() => setAcik(!acik)}>
        <div>
          <strong>{k.ay.replace('-', ' ')}</strong>
          <div className="muted">Satış {fmtTLDiren(k.satis)} · malzeme %{k.malzemeOran.toFixed(1)}</div>
        </div>
        <div className="kar-right">
          <div className={'kar-oran ' + (k.oran >= 0 ? 'pos' : 'neg')}>%{k.oran.toFixed(1)}</div>
          <div className="muted">{fmtTLDiren(k.brutKar)} net · {acik ? '▴' : '▾'}</div>
        </div>
      </div>
      {acik && (
        <div className="ay-detay">
          <div className="detay-grid">
            <span>Satış</span><b>{fmtTLDiren(k.satis)}</b>
            <span>Malzeme</span><b>{fmtTLDiren(k.malzeme)} ({k.malzemeOran.toFixed(1)}%)</b>
            <span>Personel</span><b>{fmtTLDiren(k.personel)}</b>
            <span>SGK</span><b>{fmtTLDiren(k.sgk)}</b>
            <span>Kira</span><b>{fmtTLDiren(k.kira)}</b>
            <span>Elektrik/SUVoca</span><b>{fmtTLDiren(k.elektrik)}</b>
            <span>KDV</span><b>{fmtTLDiren(k.kdv)}</b>
            <span>Toplam Gider</span><b>{fmtTLDiren(k.gider)}</b>
            <span>NET KÂR</span><b className={k.oran >= 0 ? 'pos' : 'neg'}>{fmtTLDiren(k.brutKar)} (%{k.oran.toFixed(1)})</b>
          </div>
        </div>
      )}
    </>
  );
}