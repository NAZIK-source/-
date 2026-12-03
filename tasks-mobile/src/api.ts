import * as SecureStore from 'expo-secure-store';
import React, { createContext, useContext } from 'react';

// Адрес веб-приложения Apps Script (…/exec). Меняется в экране входа и хранится на устройстве.
export const DEFAULT_URL = '';

export type User = { login: string; name: string; role: 'manager' | 'executor'; email: string; active: boolean };
export type Item = { name: string; type: 'check' | 'number' | 'text' | 'photo'; group?: string; required?: boolean };
export type Answer = { s?: 'ok' | 'bad'; c?: string; v?: string | number; photo?: string };
export type Report = { by: string; at: number; answers: Record<string, Answer>; sign: string };
export type Task = {
  id: string; created: number; createdBy: string; title: string; desc: string;
  assignee: string; assigneeName: string; due: number; status: 'new' | 'in_progress' | 'done' | 'cancelled';
  startedAt: number; doneAt: number; problems: number; items?: Item[]; report?: Report | null; folder?: string;
};
export type Template = { id: string; name: string; items: Item[] };

export const STATUS: Record<string, string> = { new: 'Новая', in_progress: 'В работе', done: 'Выполнена', cancelled: 'Отменена' };

async function get(k: string) { try { return await SecureStore.getItemAsync(k); } catch { return null; } }
async function put(k: string, v: string | null) {
  try { if (v === null) await SecureStore.deleteItemAsync(k); else await SecureStore.setItemAsync(k, v); } catch { /* ignore */ }
}

export const store = {
  url: () => get('url'), token: () => get('token'),
  setUrl: (v: string) => put('url', v), setToken: (v: string | null) => put('token', v),
};

let onAuthLost: (() => void) | null = null;
export function setAuthLostHandler(f: () => void) { onAuthLost = f; }

export async function call<T = any>(action: string, body: Record<string, unknown> = {}): Promise<T> {
  const url = (await store.url()) || DEFAULT_URL;
  if (!url) throw new Error('Не указан адрес сервера');
  const token = await store.token();
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, token, ...body }) });
  } catch {
    throw new Error('Нет связи с сервером. Проверьте интернет.');
  }
  let j: any;
  try { j = await res.json(); } catch { throw new Error('Некорректный ответ сервера (проверьте адрес)'); }
  if (!j.ok) {
    if (/AUTH/.test(String(j.error))) { await store.setToken(null); onAuthLost?.(); throw new Error('Сессия истекла, войдите заново'); }
    throw new Error(String(j.error));
  }
  return j.data as T;
}

export type AuthCtx = { user: User; logout: () => Promise<void> };
export const AuthContext = createContext<AuthCtx | null>(null);
export const useAuth = () => useContext(AuthContext)!;

export function fmtDate(ms: number) {
  if (!ms) return '—';
  const d = new Date(ms), p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function photoUrl(id: string) { return `https://lh3.googleusercontent.com/d/${id}=w900`; }
