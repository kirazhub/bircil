import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { login } from '../auth.js';

export default function Login() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if (!email || !password) { setErr('E-posta ve şifre gerekli'); return; }
    setBusy(true);
    try {
      await login(email, password);
      window.dispatchEvent(new Event('bircil-login'));
      nav('/');
    } catch (ex) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <h1 className="brand">🐟 Birçil Finans</h1>
        <p className="login-sub">Kaçak önleme ve hesap yönetim sistemi</p>
        {err && <div className="err">{err}</div>}
        <input
          type="email" placeholder="E-posta" value={email} autoCapitalize="none"
          onChange={(e) => setEmail(e.target.value)} required
        />
        <input
          type="password" placeholder="Şifre" value={password}
          onChange={(e) => setPassword(e.target.value)} required
        />
        <button type="submit" disabled={busy}>{busy ? 'Giriş...' : 'Giriş Yap'}</button>
      </form>
    </div>
  );
}