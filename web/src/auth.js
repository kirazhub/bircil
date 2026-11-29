import { api } from './api.js';

const TOKEN_KEY = 'bircil_token';
const USER_KEY = 'bircil_user';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem(USER_KEY)) || null;
  } catch {
    return null;
  }
}

export function saveSession(token, user) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export async function login(email, password) {
  const res = await api.post('/auth/login', { email, password });
  saveSession(res.token, res.user);
  return res.user;
}

export function logout() {
  clearSession();
  window.location.href = '/login';
}

export function isAdmin(user) {
  return user?.role === 'admin';
}
export function isStaff(user) {
  return user?.role === 'admin' || user?.role === 'staff';
}