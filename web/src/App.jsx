import React, { useState, useEffect, createContext } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login.jsx';
import Layout from './components/Layout.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Accounts from './pages/Accounts.jsx';
import Transactions from './pages/Transactions.jsx';
import ImportBank from './pages/ImportBank.jsx';
import Adisyonlar from './pages/Adisyonlar.jsx';
import Reconcile from './pages/Reconcile.jsx';
import Kontaklikler from './pages/Kontaklar.jsx';
import Users from './pages/Users.jsx';
import Belgeler from './pages/Belgeler.jsx';
import { getUser } from './auth.js';

export const AuthContext = createContext(null);

function Protected({ children }) {
  const user = getUser();
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function RedirectIfAuth({ children }) {
  const user = getUser();
  if (user) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const [user, setUser] = useState(() => getUser());

  useEffect(() => {
    const onAuth = () => setUser(getUser());
    window.addEventListener('bircil-login', onAuth);
    return () => window.removeEventListener('bircil-login', onAuth);
  }, []);

  return (
    <AuthContext.Provider value={{ user, setUser }}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={
            <RedirectIfAuth><Login /></RedirectIfAuth>
          } />
          <Route path="/" element={
            <Protected><Layout /></Protected>
          }>
            <Route index element={<Dashboard />} />
            <Route path="hesaplar" element={<Accounts />} />
            <Route path="hareketler" element={<Transactions />} />
            <Route path="kontaklar" element={<Kontaklikler />} />
            <Route path="yukle" element={<ImportBank />} />
            <Route path="adisyonlar" element={<Adisyonlar />} />
            <Route path="mutabakat" element={<Reconcile />} />
            <Route path="kullanicilar" element={<Users />} />
            <Route path="belgeler" element={<Belgeler />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthContext.Provider>
  );
}