import React, { useEffect, useRef, useState } from 'react';
import { api, fmtTL } from '../api.js';
import { isStaff, getUser } from '../auth.js';

// Tüm sistem belgelerini kapsayan hedef listesi (diğer modüller de yazabilir)
const HEDEFLER = [
  { k: '', l: '📂 Tümü' },
  { k: 'bankad', l: '🏦 Banka / Dekont' },
  { k: 'adisyon', l: '🖩 Adisyon / NarPOS' },
  { k: 'gider', l: '🧾 Gider / Fatura' },
  { k: 'balikci', l: '🛶 Balıkçı' },
  { k: 'kontak', l: '👤 Kontak / Kişi' },
  { k: 'vergi', l: '📊 Vergi' },
  { k: 'diger', l: '📎 Diğer' },
];
const hedefLabel = Object.fromEntries(HEDEFLER.filter((h) => h.k).map((h) => [h.k, h.l]));

export default function Belgeler() {
  const [list, setList] = useState([]);
  const [filtre, setFiltre] = useState('');       // liste filtresi ('' = tümü)
  const [hedef, setHedef] = useState('diger');     // yükleme hedefi
  const [aciklama, setAciklama] = useState('');
  const [ay, setAy] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef();
  const me = getUser();
  const canEdit = isStaff(me);

  async function load(f) {
    const q = new URLSearchParams({ limit: '500' });
    if (f) q.set('hedef', f);
    const r = await api.get('/belgeler?' + q.toString());
    setList(r.belgeler);
    return r.belgeler;
  }
  useEffect(() => { load('').catch((e) => setMsg('✖ ' + e.message)); }, []);

  async function yukle(e) {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) { setMsg('Dosya seçin'); return; }
    setBusy(true); setMsg('');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('hedef', hedef);
    fd.append('aciklama', aciklama);
    fd.append('ay', ay);
    try {
      await api.upload('/belgeler/yukle', fd);
      setMsg(`✔ "${file.name}" yüklendi → ${hedefLabel[hedef] || 'Diğer'}`);
      if (fileRef.current) fileRef.current.value = '';
      setAciklama('');
      await load(filtre);
    } catch (ex) { setMsg('✖ ' + ex.message); }
    finally { setBusy(false); }
  }

  async function sil(id) {
    if (!window.confirm('Bu belgeyi silmek istediğine emin misin?')) return;
    try { await api.del('/belgeler/' + id); await load(filtre); }
    catch (ex) { alert(ex.message); }
  }

  return (
    <div className="page">
      <h2>📁 Belgeler</h2>
      <p className="muted">Sistemdeki tüm belgeler + yenilerini yükle. Nereye gideceğini seçersin.</p>

      {canEdit && (
        <div className="section yukle-box">
          <h3>📤 Yeni Belge Yükle</h3>
          <form className="form" onSubmit={yukle}>
            <select value={hedef} onChange={(e) => setHedef(e.target.value)}>
              {HEDEFLER.filter((h) => h.k).map((h) => <option key={h.k} value={h.k}>{h.l}</option>)}
            </select>
            <input placeholder="Açıklama (opsiyonel)" value={aciklama} onChange={(e) => setAciklama(e.target.value)} />
            <input placeholder="Ay (opsiyonel, örn. 2026-10)" value={ay} onChange={(e) => setAy(e.target.value)} />
            <input type="file" ref={fileRef} required />
            <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Yükleniyor...' : 'Yükle'}</button>
          </form>
          {msg && <div className="narpos-msg">{msg}</div>}
        </div>
      )}

      <div className="section">
        <div className="filters">
          <select value={filtre} onChange={(e) => { setFiltre(e.target.value); load(e.target.value).catch((x) => setMsg('✖ ' + x.message)); }}>
            {HEDEFLER.map((h) => <option key={h.k} value={h.k}>{h.l}</option>)}
          </select>
        </div>
        <p className="muted">{list.length} belge</p>
        <div className="list">
          {list.length === 0 && <div className="muted">Bu kategoride belge yok.</div>}
          {list.map((b) => (
            <div key={b.id} className="row">
              <div>
                <strong>{b.filename}</strong>
                <div className="muted">
                  {hedefLabel[b.entity] || b.kaynak_turu || b.entity || 'Diğer'} · {b.ay_str ? b.ay_str + ' · ' : ''}{fmtTL(b.size || 0).replace(' TL', '')} · {b.yukleyen || ''}
                </div>
                {b.note && <div className="muted note">{b.note}</div>}
              </div>
              <div className="row-actions">
                <a className="btn small" href={`/api/belgeler/${b.id}/indir`} target="_blank" rel="noreferrer">Gör</a>
                {me?.role === 'admin' && <button className="btn small ghost" onClick={() => sil(b.id)}>Sil</button>}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}