import React, { useEffect, useRef, useState } from 'react';
import { api, fmtTL } from '../api.js';
import { isStaff, getUser } from '../auth.js';

const HEDEFLER = [
  { k: 'bankad', l: '🏦 Banka / Dekont' },
  { k: 'adisyon', l: '🖩 Adisyon' },
  { k: 'gider', l: '🧾 Gider / Fatura' },
  { k: 'balikci', l: '🛶 Balıkçı' },
  { k: 'kontak', l: '👤 Kontak / Kişi' },
  { k: 'vergi', l: '📊 Vergi' },
  { k: 'diger', l: '📎 Diğer' },
];
const hedefLabel = Object.fromEntries(HEDEFLER.map((h) => [h.k, h.l]));

export default function Belgeler() {
  const [list, setList] = useState([]);
  const [hedef, setHedef] = useState('diger');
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
  }
  useEffect(() => { load().catch((e) => setMsg('✖ ' + e.message)); }, []);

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
      setMsg(`✔ "${file.name}" yüklendi → ${hedefLabel[hedef] || hedef}`);
      if (fileRef.current) fileRef.current.value = '';
      setAciklama('');
      await load();
    } catch (ex) { setMsg('✖ ' + ex.message); }
    finally { setBusy(false); }
  }

  async function sil(id) {
    if (!window.confirm('Bu belgeyi silmek istediğine emin misin?')) return;
    try { await api.del('/belgeler/' + id); await load(); }
    catch (ex) { alert(ex.message); }
  }

  return (
    <div className="page">
      <h2>📁 Belgeler</h2>
      <p className="muted">Her türlü dokümanı yükle — nereye gideceğini sen seç.</p>

      {canEdit && (
        <div className="section yukle-box">
          <h3>📤 Yeni Belge Yükle</h3>
          <form className="form" onSubmit={yukle}>
            <select value={hedef} onChange={(e) => setHedef(e.target.value)}>
              {HEDEFLER.map((h) => <option key={h.k} value={h.k}>{h.l}</option>)}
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
        <h3>Yüklenenler</h3>
        <div className="filters">
          <select value={hedef} onChange={(e) => { setHedef(e.target.value); load(e.target.value).catch((x) => setMsg('✖ ' + x.message)); }}>
            <option value="">Tümü</option>
            {HEDEFLER.map((h) => <option key={h.k} value={h.k}>{h.l}</option>)}
          </select>
        </div>
        <div className="list">
          {list.length === 0 && <div className="muted">Henüz belge yok.</div>}
          {list.map((b) => (
            <div key={b.id} className="row">
              <div>
                <strong>{b.filename}</strong>
                <div className="muted">
                  {hedefLabel[b.entity] || b.entity} · {b.ay_str ? b.ay_str + ' · ' : ''}{fmtTL(b.size || 0).replace(' TL', '')} · {b.yukleyen || ''}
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