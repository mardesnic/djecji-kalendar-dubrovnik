// Web Push subscription management. Permission is only requested after the user taps "Uključi".
import type { NotifyPrefs } from '../../../shared/types';
import { getSettings, update } from './store';

export type PushSupport = 'supported' | 'ios-needs-install' | 'unsupported';

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

export function pushSupport(): PushSupport {
  const hasApi = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  // iOS/iPadOS 16.4+: push works only from a web app added to the Home Screen.
  if (isIos() && !isStandalone()) return 'ios-needs-install';
  return hasApi ? 'supported' : 'unsupported';
}

function urlBase64ToUint8Array(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function registration() {
  return navigator.serviceWorker.ready;
}

export async function currentSubscription() {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await registration();
  return reg.pushManager.getSubscription();
}

/** Remember prefs for the service worker's pushsubscriptionchange handler. */
async function rememberForSw(prefs: NotifyPrefs) {
  const c = await caches.open('data');
  await c.put('/__prefs', new Response(JSON.stringify({ prefs })));
}

async function send(sub: PushSubscription, prefs: NotifyPrefs) {
  const body = { frequency: prefs.frequency, categories: prefs.categories };
  const r = await fetch('/api/subscriptions', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON(), prefs: body }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `HTTP ${r.status}`);
  await rememberForSw(body);
}

export async function enablePush(prefs: NotifyPrefs): Promise<void> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'Obavijesti su blokirane u postavkama preglednika.' : 'Dopuštenje nije dano.');
  const meta = await (await fetch('/api/meta')).json();
  if (!meta.vapidPublicKey) throw new Error('Obavijesti još nisu konfigurirane na poslužitelju.');
  const reg = await registration();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(meta.vapidPublicKey) });
  await send(sub, prefs);
  update((s) => ({ notify: { ...s.notify, ...prefs, enabled: true } }));
}

/** Push preference changes to the server (only if subscribed). */
export async function syncPush(): Promise<void> {
  const s = getSettings();
  if (!s.notify.enabled) return;
  const sub = await currentSubscription();
  if (sub) await send(sub, s.notify);
}

export async function disablePush(): Promise<void> {
  const sub = await currentSubscription();
  if (sub) {
    await fetch('/api/subscriptions', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ endpoint: sub.endpoint }),
    }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  }
  update((s) => ({ notify: { ...s.notify, enabled: false } }));
}
