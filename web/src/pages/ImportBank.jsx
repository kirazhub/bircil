import React, { useEffect, useRef, useState } from 'react';
import { api, fmtTL } from '../api.js';
import { isStaff, getUser } from '../auth.js';

export default function ImportBank() {
  const [accounts, setAccounts] = useState([]);
  const [accountId, setAccountId] = useState('');
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef();
  const me = getUser();
  const canEdit = isStaff(me);

  useEffect(() => {
    api.get('/accounts').then((r) => { setAccounts(r.accounts); if (r.accounts.length) setAccountId(r.accounts[0].id); }).catch((e) => setErr(e.message));
  }, []);

  async function doParse(e) {
    e.preventDefault();
    const file = fileRef.current.files[0];
    if (!file) { setErr('Dosya seçin'); return; }
    setErr(''); setBusy(true);
    const fd = new FormData();
    fd.append('file', file);
    try {
      const r = await api.upload('/transactions/parse', fd);
      setPreview(r);
    } catch (ex) { setErr(ex.message); setPreview(null); }
    finally { setBusy(false); }
  }

  async function doImport() {
    if (!preview) return;
    const file = fileRef.current.files[0];
    if (!file) { setErr('Dosya seçimi silindi, yeniden seçin'); return; }
    setBusy(true); setErr('');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('account_id', accountId);
    try {
      const r = await api.upload('/transactions/import', fd);
      alert(`✔ ${r.imported} hareket içe aktarıldı.`);
      setPreview(null);
      if (fileRef.current) fileRef.current.value = '';
    } catch (ex) { setErr(ex.message); }
    finally { setBusy(false); }
  }

  return (
    <div className="page">
      <h2>Bankad Dekont Yükle</h2>
      <p className="muted">Excel/CSV dosyasını seçin. Önce önizleme görülür, onaylamadan içe aktarılmaz.</p>
      <form className="form" onSubmit={doParse}>
        <select value={accountId} onChange={(e) => setAccountId(e.target.value)} required disabled={!accounts.length}>
          {accounts.length === 0 && <option value="">Önce hesap ekleyin</option>}
          {accounts.map((a) => <option key={a.id} value={a.id}>{a.bank} · {a.code}</option>)}
        </select>
        <input type="file" ref={fileRef} accept=".xlsx,.xls,.csv" required />
        <button className="btn" type="submit" disabled={busy}>{busy ? '...' : 'Önizle'}</button>
      </form>
      {err && <div className="err">{err}</div>}

      {preview && (
        <div className="section">
          <h3>Önizleme: {preview.total} hareket</h3>
          <div className="cards small">
            <div className="card"><div className="card-label">Toplam Giriş</div><div className="card-value">{fmtTL(preview.totalIn)}</div></div>
            <div className="card"><div className="card-label">Toplam Çıkış</div><div className="card-value">{fmtTL(preview.totalOut)}</div></div>
          </div>
          <div className="list">
            {preview.sample.map((t, i) => (
              <div key={i} className={'row tx ' + t.kind}>
                <div className="tx-main">
                  <div className="tx-date">{t.entry_date}</div>
                  <div className="tx-desc">{t.description || <i>Açıklama yok</i>}</div>
                </div>
                <div className="tx-right"><div className={'tx-amt ' + t.kind}>{t.kind === 'credit' ? '+' : '−'}{fmtTL(t.amount)}</div></div>
              </div>
            ))}
          </div>
          {canEdit ? (
            <button className="btn primary" onClick={doImport} disabled={busy}>💾 İçe Aktar ve Kaydet</button>
          ) : (
            <div className="err">Yalnız admin/bir ekip üyesi içe aktarabilir.</div>
          )}
        </div>
      )}
    </div>
  );
}