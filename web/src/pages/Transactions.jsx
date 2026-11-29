import React, { useEffect, useState } from 'react';
import { api, fmtTL } from '../api.js';
import { getUser } from '../auth.js';

const classes = ['maaş', 'tedarik', 'vergi', 'müşteri_tahsilat', 'iç_aktarım', 'nakit', 'kart_ödeme', 'kişisel_şüpheli', 'bilinmeyen', 'diğer'];

export default function Transactions() {
  const [txs, setTxs] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [filters, setFilters] = useState({ account_id: '', class: '', q: '' });
  const [err, setErr] = useState('');
  const me = getUser();
  const canEdit = me.role === 'admin' || me.role === 'staff';

  async function load() {
    try {
      const q = new URLSearchParams();
      if (filters.account_id) q.set('account_id', filters.account_id);
      if (filters.class) q.set('class', filters.class);
      if (filters.q) q.set('q', filters.q);
      q.set('limit', '200');
      const r = await api.get('/transactions?' + q.toString());
      setTxs(r.transactions);
    } catch (e) { setErr(e.message); }
  }
  useEffect(() => { load(); }, [filters]);
  useEffect(() => {
    api.get('/accounts').then((r) => setAccounts(r.accounts)).catch(() => {});
    api.get('/contacts').then((r) => setContacts(r.contacts)).catch(() => {});
  }, []);

  async function save(tx, field, value) {
    const patch = {};
    if (field === 'class') patch.class = value;
    if (field === 'not') patch.note = value;
    if (field === 'contact') patch.contact_id = value || null;
    try {
      await api.patch('/transactions/' + tx.id, patch);
      load();
    } catch (e) { alert(e.message); }
  }

  return (
    <div className="page">
      <h2>Banka Hareketleri</h2>
      <div className="filters">
        <select value={filters.account_id} onChange={(e) => setFilters({ ...filters, account_id: e.target.value })}>
          <option value="">Tüm hesaplar</option>
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.bank} · {a.code}</option>)}
        </select>
        <select value={filters.class} onChange={(e) => setFilters({ ...filters, class: e.target.value })}>
          <option value="">Tüm sınıflar</option>
          {classes.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input placeholder="Ara (açıklama/kişi)" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
      </div>
      {err && <div className="err">{err}</div>}
      <div className="list">
        {txs.length === 0 && <div className="muted">Hareket yok. "Yükle" sekmesinden dekont yükleyin.</div>}
        {txs.map((t) => (
          <div key={t.id} className={'row tx ' + t.kind + (t.suspicious ? ' suspicious' : '') + (t.pending ? ' pending' : '')}>
            <div className="tx-main">
              <div className="tx-date">{t.entry_date}</div>
              <div className="tx-desc">{t.description || <i>Açıklama yok</i>} {t.note && <span className="note"> · {t.note}</span>}</div>
              <div className="tx-meta">{t.bank} {t.acc_code}</div>
            </div>
            <div className="tx-right">
              <div className={'tx-amt ' + t.kind}>
                {t.kind === 'credit' ? '+' : '−'}{fmtTL(t.amount)}
              </div>
              {canEdit && (
                <div className="tx-actions">
                  <select defaultValue={t.class || 'bilinmeyen'} onChange={(e) => save(t, 'class', e.target.value)}>
                    {classes.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  <select defaultValue={t.contact_id || ''} onChange={(e) => save(t, 'contact', e.target.value)}>
                    <option value="">Kişi yok</option>
                    {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}