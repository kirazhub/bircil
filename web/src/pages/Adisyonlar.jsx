import React, { useEffect, useState } from 'react';
import { api, fmtTL } from '../api.js';
import { isStaff, getUser } from '../auth.js';

export default function Adisyonlar() {
  const [list, setList] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [err, setErr] = useState('');
  const me = getUser();
  const canEdit = isStaff(me);
  const [form, setForm] = useState({ masa: '', tarih: '', odeme: 'kart', amount: '', garson: '' });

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

  return (
    <div className="page">
      <h2>Adisyonlar</h2>
      <p className="muted">{list.length} kayıt · narpos günlük satışlar dahil</p>
      {err && <div className="err">{err}</div>}
      {canEdit && !showForm && <button className="btn" onClick={() => setShowForm(true)}>+ Adisyon</button>}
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