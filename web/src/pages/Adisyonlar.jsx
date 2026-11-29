import React, { useEffect, useRef, useState } from 'react';
import { api, fmtTL } from '../api.js';
import { isStaff, getUser } from '../auth.js';

export default function Adisyonlar() {
  const [list, setList] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [err, setErr] = useState('');
  const me = getUser();
  const canEdit = isStaff(me);
  const [form, setForm] = useState({ masa: '', tarih: '', odeme: 'kart', amount: '', garson: '' });

  // NarPOS PDF yükleme
  const [narposPeriyot, setNarposPeriyot] = useState('gunluk');
  const [narposMsg, setNarposMsg] = useState('');
  const [narposBusy, setNarposBusy] = useState(false);
  const narposFile = useRef();

  async function load() {
    try {
      const r = await api.get('/adisyonlar?limit=200');
      setList(r.adisyonlar);
    } catch (e) { setErr(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function add(e) {
    e.preventDefault();
    if (!form.tarih || !form.amount) { setErr('Tarih ve tutar gerekli'); return; }
    try {
      await api.post('/adisyonlar', { ...form, amount: parseFloat(form.amount) });
      setErr(''); setShowForm(false);
      setForm({ masa: '', tarih: '', odeme: 'kart', amount: '', garson: '' });
      load();
    } catch (ex) { setErr(ex.message); }
  }

  const odemeLabel = { kart: 'Kart', nakit: 'Nakit', acik_hesap: 'Açık hesap', ikram: 'İkram', cari: 'Cari' };

  async function narposYukle(e) {
    e.preventDefault();
    const file = narposFile.current?.files?.[0];
    if (!file) { setNarposMsg('PDF dosyası seçin'); return; }
    setNarposBusy(true); setNarposMsg('');
    const fd = new FormData();
    fd.append('periyot', narposPeriyot);
    fd.append('file', file);
    try {
      const r = await api.upload('/adisyonlar/narpos-yukle', fd);
      setNarposMsg(`✔ ${file.name}: ${r.gunSayisi} gün → ${r.toplam.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} TL (${r.periyot})`);
      load();
    } catch (ex) { setNarposMsg('✖ ' + ex.message); }
    finally { setNarposBusy(false); if (narposFile.current) narposFile.current.value = ''; }
  }

  return (
    <div className="page">
      <h2>Adisyonlar</h2>
      <p className="muted">{list.length} kayıt · narpos günlük satışlar dahil</p>
      {err && <div className="err">{err}</div>}
      {canEdit && !showForm && <button className="btn" onClick={() => setShowForm(true)}>+ Adisyon</button>}

      {canEdit && (
        <div className="section yukle-box">
          <h3>📥 NarPOS Ürün Satış PDF Yükle</h3>
          <form className="form" onSubmit={narposYukle}>
            <select value={narposPeriyot} onChange={(e) => setNarposPeriyot(e.target.value)}>
              <option value="gunluk">Günlük (her gün için kayıt)</option>
              <option value="aylik">Aylık (tek özet kaydı)</option>
            </select>
            <input type="file" ref={narposFile} accept=".pdf" required />
            <button className="btn primary" type="submit" disabled={narposBusy}>{narposBusy ? 'İşleniyor...' : 'Yükle ve İşle'}</button>
          </form>
          {narposMsg && <div className="narpos-msg">{narposMsg}</div>}
        </div>
      )}
      {showForm && (
        <form className="form" onSubmit={add}>
          <div className="grid2">
            <input placeholder="Masa" value={form.masa} onChange={(e) => setForm({ ...form, masa: e.target.value })} />
            <input placeholder="Garson" value={form.garson} onChange={(e) => setForm({ ...form, garson: e.target.value })} />
          </div>
          <input type="date" value={form.tarih} onChange={(e) => setForm({ ...form, tarih: e.target.value })} required />
          <select value={form.odeme} onChange={(e) => setForm({ ...form, odeme: e.target.value })}>
            <option value="kart">Kart</option>
            <option value="nakit">Nakit</option>
            <option value="acik_hesap">Açık hesap</option>
            <option value="cari">Cari</option>
          </select>
          <input type="number" step="0.01" placeholder="Tutar (TL)" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
          <div className="form-actions">
            <button className="btn" type="submit">Kaydet</button>
            <button className="btn ghost" type="button" onClick={() => setShowForm(false)}>Vazgeç</button>
          </div>
        </form>
      )}
      <div className="list">
        {list.length === 0 && <div className="muted">Adisyon yok.</div>}
        {list.map((a) => (
          <div key={a.id} className="row">
            <div>
              <strong>{a.masa || '—'}</strong>
              <span className="muted"> · {String(a.tarih).slice(0, 10)} · {odemeLabel[a.odeme] || '—'}</span>
              {a.garson && <span className="muted"> · {a.garson}</span>}
              {a.source === 'narpos' && <span className="tag">NarPOS</span>}
            </div>
            <div><strong>{fmtTL(Number(a.amount))}</strong></div>
          </div>
        ))}
      </div>
    </div>
  );
}