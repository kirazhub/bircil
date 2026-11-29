import React from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { getUser, logout, isAdmin } from '../auth.js';

const tabs = [
  { to: '/', label: 'Panel', icon: '📊', end: true },
  { to: '/hesaplar', label: 'Hesaplar', icon: '🏦' },
  { to: '/hareketler', label: 'Hareket', icon: '🧾' },
  { to: '/yukle', label: 'Yükle', icon: '📥' },
  { to: '/adisyonlar', label: 'Adisyon', icon: '🖩' },
  { to: '/mutabakat', label: 'Mutabakat', icon: '⚖️' },
  { to: '/kontaklar', label: 'Kontak', icon: '👤' },
  { to: '/belgeler', label: 'Belgeler', icon: '📁' },
];

export default function Layout() {
  const user = getUser();
  const nav = useNavigate();
  const fullTabs = isAdmin(user) ? [...tabs, { to: '/kullanicilar', label: 'Kullanıcı', icon: '👥' }] : tabs;

  return (
    <div className="app">
      <header className="topbar">
        <span className="topbar-title">🐟 Birçil</span>
        <span className="topbar-user">{user?.name}</span>
        <button className="logout" onClick={logout} title="Çıkış">⏻</button>
      </header>
      <main className="content">
        <Outlet />
      </main>
      <nav className="bottombar">
        {fullTabs.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end}
            className={({ isActive }) => 'tab' + (isActive ? ' active' : '')}>
            <span className="tab-icon">{t.icon}</span>
            <span className="tab-label">{t.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}