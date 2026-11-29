import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { getUser, isStaff } from '../auth.js';

export default function Accounts() {
  const [accounts, setAccounts] = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [err, setErr] = useState('');
  const me = getUser();
  const canEdit = isStaff(me);
  const [form, setForm] = useState({ bank: '', code: '', iban: '', branch: '', account_type: 'vadesiz', opening_balance: '' });

  async function load() {
    try {
      const r = await Promise.all([api.get('/accounts'), api.get('/dashboard')]);
      // son bakiye haritası dashboard'dan
      const bal = {};
      r[1].accounts.forEach((a) => { bal[a.id] = a.son_bakiye; });
      setAccounts(r[0].accounts.map((a) => ({ ...a, son_bakiye: bal[a.id] })));
    } catch (e) { setErr(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function create(e) {
    e.preventDefault();
    if (!form.bank) { setErr('Banka adı gerekli'); return; }
    try {
      await api.post('/accounts', {
        ...form,
        opening_balance: parseFloat(form.opening_balance) || 0,
      });
      setErr(''); setShowForm(false);
      setForm({ bank: '', code: '', iban: '', branch: '', account_type: 'vadesiz', opening_balance: '' });
      load();
    } catch (ex) { setErr(ex.message); }
  }

  return (
    <div className="page">
      <h2>Hesaplar</h2>
      {err && <div className="err">{err}</div>}
      {canEdit && !showForm && (
        <button className="btn" onClick={() => setShowForm(true)}>+ Hesap Ekle</button>
      )}
      {showForm && (
        <form className="form" onSubmit={create}>
          <input placeholder="Banka (örn. Garanti)" value={form.bank} onChange={(e) => setForm({ ...form, bank: e.target.value })} required />
          <input placeholder="Hesap kodu (örn. 6297047)" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
          <input placeholder="IBAN" value={form.iban} onChange={(e) => setForm({ ...form, iban: e.target.value })} />
          <input placeholder="Şube" value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} />
          <select value={form.account_type} onChange={(e) => setForm({ ...form, account_type: e.target.value })}>
            <option value="vadesiz">Vadesiz</option>
            <option value="pos_bloke">POS bloke</option>
          </select>
          <input placeholder="Açılış bakiyesi (TL)" type="number" step="0.01" value={form.opening_balance} onChange={(e) => setForm({ ...form, opening_balance: e.target.value })} />
          <div className="form-actions">
            <button type="submit" className="btn">Kaydet</button>
            <button type="button" className="btn ghost" onClick={() => setShowForm(false)}>Vazgeç</button>
          </div>
        </form>
      )}
      <div className="list">
        {accounts.length === 0 && <div className="muted">Henüz hesap yok.</div>}
        {accounts.map((a) => (
          <div className="row" key={a.id}>
            <div>
              <strong>{a.bank}</strong>
              {a.code && <span className="muted"> · {a.code}</span>}
              {a.account_type === 'pos_bloke' && <span className="tag">POS</span>}
            </div>
            <div className="bal">
              {a.son_bakiye != null ? (a.son_bakiye / 100).toLocaleString('tr-TR', { maximumFractionDigits: 2 }) + ' TL' : '—'}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}