import type { FirebaseApp } from 'firebase/app';
import { vapidKey } from './firebase-config';
import type { PushState } from './types';

const KEY = 'fuetter-push-token';
const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const savedToken = saved;

export async function pushState(): Promise<PushState> {
  if (!vapidKey) return 'soon';
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  if (!('PushManager' in window) || !('Notification' in window) || !('serviceWorker' in navigator)) return ios ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && saved() ? 'on' : 'off';
}
/** Holt die Geräteadresse für Push. Fragt beim ersten Mal nach der Erlaubnis. */
export async function fetchToken(app: FirebaseApp) {
  // Muss direkt aus dem Antippen heraus kommen, sonst lehnt das iPhone ab
  if (await Notification.requestPermission() !== 'granted') throw new Error('Du hast Mitteilungen nicht erlaubt. Du kannst das in den Einstellungen des Handys ändern.');
  const { getMessaging, getToken } = await import('firebase/messaging');
  const token = await getToken(getMessaging(app), { vapidKey, serviceWorkerRegistration: await navigator.serviceWorker.ready });
  if (!token) throw new Error('Push ließ sich nicht einschalten. Versuch es noch einmal.');
  localStorage.setItem(KEY, token);
  return token;
}
export async function dropToken(app: FirebaseApp) {
  try { localStorage.removeItem(KEY); const { getMessaging, deleteToken } = await import('firebase/messaging'); await deleteToken(getMessaging(app)); } catch { /* schon weg */ }
}
