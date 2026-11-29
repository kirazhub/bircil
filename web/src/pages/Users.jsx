import React, { useEffect, useState } from 'react';
import { api } from '../api.js';
import { isAdmin } from '../auth.js';

export default function Users() {
  const [list, setList] = useState([]);
  const [err, setErr] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ email: '', name: '', password: '', role: 'staff' });
  const admin = isAdmin();

  async function load() {
    try {
      const r = await api.get('/users');
      setList(r.users);
    } catch (e) { setErr(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function add(e) {
    e.preventDefault();
    if (!form.email || !form.name || !form.password) { setErr('Tüm alanlar gerekli'); return; }
    try {
      await api.post('/users', form);
      setErr(''); setShowForm(false);
      setForm({ email: '', name: '', password: '', role: 'staff' });
      load();
    } catch (ex) { setErr(ex.message); }
  }

  async function toggle(u, field, value) {
    try {
      const body = { [field]: value };
      await api.patch('/users/' + u.id, body);
      load();
    } catch (e) { alert(e.message); }
  }

  return (
    <div className="page">
      <h2>Kullanıcılar</h2>
      {err && <div className="err">{err}</div>}
      {admin && !showForm && <button className="btn" onClick={() => setShowForm(true)}>+ Kullanıcı</button>}
      {showForm && (
        <form className="form" onSubmit={add}>
          <input placeholder="E-posta" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          <input placeholder="Ad Soyad" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <input placeholder="Şifre (en az 8)" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
            <option value="staff">Güvenilir çalışan</option>
            <option value="admin">Yönetici</option>
            <option value="readonly">Salt okunur</option>
          </select>
          <div className="form-actions">
            <button className="btn" type="submit">Oluştur</button>
            <button className="btn ghost" type="button" onClick={() => setShowForm(false)}>Vazgeç</button>
          </div>
        </form>
      )}
      <div className="list">
        {list.map((u) => (
          <div key={u.id} className="row">
            <div>
              <strong>{u.name}</strong>
              <span className="muted"> · {u.email}</span>
              <span className="tag">{u.role}</span>
              {!u.is_active && <span className="tag off">Pasif</span>}
            </div>
            {admin && (
              <div className="row-actions">
                <select value={u.role} onChange={(e) => toggle(u, 'role', e.target.value)}>
                  <option value="staff">çalışan</option>
                  <option value="admin">yön</option>
                  <option value="readonly">okuma</option>
                </select>
                <button className="btn small" onClick={() => toggle(u, 'is_active', !u.is_active)}>
                  {u.is_active ? 'Deaktif' : 'Aktif'}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}