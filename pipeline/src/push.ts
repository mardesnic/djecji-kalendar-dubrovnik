import * as webpush from 'web-push';
import type { NotifyPrefs } from '../../shared/types';

export interface Sub {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  prefs: NotifyPrefs;
  lastMorningDate: string | null;
  lastReminderDate: string | null;
  lastSentAt: string | null;
  createdAt: string;
  failCount: number;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

let configured = false;
function configure() {
  if (configured) return;
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) throw new Error('VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY nisu postavljeni');
  // The VAPID "subject" may be an https URL — no personal e-mail needed.
  const site = process.env.SITE_URL ?? '';
  const subject = process.env.VAPID_SUBJECT || (site.startsWith('https://') ? site : '');
  if (!subject) throw new Error('Postavite VAPID_SUBJECT (https URL stranice ili mailto:) ili https SITE_URL');
  webpush.setVapidDetails(subject, pub, priv);
  configured = true;
}

export type SendResult = 'ok' | 'gone' | 'failed';

export async function sendPush(sub: Sub, payload: PushPayload): Promise<SendResult> {
  configure();
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, JSON.stringify(payload), {
      TTL: 60 * 60 * 24 * 2,
      urgency: 'normal',
      topic: payload.tag.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, '_'),
    });
    return 'ok';
  } catch (e) {
    const status = (e as { statusCode?: number }).statusCode;
    // 404/410: subscription expired or user revoked permission → delete it
    if (status === 404 || status === 410) return 'gone';
    console.error(`push ${sub.id}: ${status ?? ''} ${(e as Error).message}`);
    return 'failed';
  }
}

/** Send with limited concurrency (push services are fast; keep it polite). */
export async function sendAll<T>(items: T[], fn: (x: T) => Promise<void>, concurrency = 10) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}
