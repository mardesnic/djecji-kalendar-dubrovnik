import { useEffect, useState } from 'preact/hooks';
import { CATEGORIES } from '../../../shared/taxonomy';
import type { NotifyKind } from '../../../shared/types';
import { disablePush, enablePush, isIos, pushSupport, syncPush } from '../lib/push';
import { toggleIn, update, useSettings } from '../lib/store';
import { alertToast } from './EventDetail';
import { Bell, Share, Plus } from './icons';

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferredInstall: InstallEvent | null = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e as InstallEvent;
});

export function InstallHelp() {
  const [canPrompt, setCanPrompt] = useState(!!deferredInstall);
  useEffect(() => {
    const h = () => setCanPrompt(true);
    addEventListener('beforeinstallprompt', h);
    return () => removeEventListener('beforeinstallprompt', h);
  }, []);
  if (isIos()) {
    return (
      <div class="panel">
        <h3>Dodajte aplikaciju na početni zaslon (iPhone / iPad)</h3>
        <p class="muted">Na iPhoneu obavijesti rade samo kad je aplikacija dodana na početni zaslon (iOS 16.4 ili noviji).</p>
        <ol class="steps">
          <li>
            Otvorite ovu stranicu u <strong>Safariju</strong>.
          </li>
          <li>
            Dodirnite <Share size={16} /> <strong>Dijeli</strong> na dnu zaslona.
          </li>
          <li>
            Odaberite <Plus size={16} /> <strong>Dodaj na početni zaslon</strong>, zatim <strong>Dodaj</strong>.
          </li>
          <li>Otvorite aplikaciju s početnog zaslona i ovdje uključite obavijesti.</li>
        </ol>
      </div>
    );
  }
  if (canPrompt && deferredInstall) {
    return (
      <div class="panel">
        <h3>Instalirajte aplikaciju</h3>
        <p class="muted">Aplikaciju možete dodati na početni zaslon kao aplikaciju – bez trgovine aplikacijama.</p>
        <button
          class="btn btn-ghost"
          onClick={async () => {
            await deferredInstall?.prompt();
            deferredInstall = null;
            setCanPrompt(false);
          }}
        >
          Dodaj na početni zaslon
        </button>
      </div>
    );
  }
  return null;
}

const KINDS: { id: NotifyKind; label: string; hint: string }[] = [
  { id: 'new', label: 'Nova događanja', hint: 'Ujutro oko 8 sati, kad pronađemo nešto novo.' },
  { id: 'weekend', label: 'Plan za vikend', hint: 'Petkom ujutro: što ima u subotu i nedjelju.' },
  { id: 'weekly', label: 'Pregled idućih 14 dana', hint: 'Ponedjeljkom ujutro, s događanjima za koja se treba prijaviti.' },
  { id: 'reminder', label: 'Podsjetnik za spremljeno', hint: 'Večer prije, oko 18 sati, za događanja spremljena srcem. Za to šaljemo i oznake spremljenih događanja.' },
];

export function NotifyPage() {
  const s = useSettings();
  const n = s.notify;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const support = pushSupport();
  const perm = typeof Notification !== 'undefined' ? Notification.permission : 'default';

  const setPrefs = async (patch: Partial<typeof n>) => {
    update((st) => ({ notify: { ...st.notify, ...patch } }));
    if (n.enabled) {
      try {
        await syncPush();
        alertToast('Postavke spremljene');
      } catch (e) {
        setErr((e as Error).message);
      }
    }
  };

  const enable = async () => {
    setBusy(true);
    setErr(null);
    try {
      await enablePush({ kinds: n.kinds, categories: n.categories });
      alertToast('Obavijesti su uključene');
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const disable = async () => {
    setBusy(true);
    await disablePush();
    setBusy(false);
    alertToast('Obavijesti su isključene');
  };

  return (
    <main class="page">
      <h1 class="page-title">
        <Bell /> Obavijesti
      </h1>
      <div class="panel intro">
        <p>Odaberite što vam želimo javiti. Ako nema ničeg novog, ne šaljemo ništa.</p>
        <p class="muted">Ne tražimo ime, e-mail ni broj telefona. Obavijesti možete isključiti jednim dodirom.</p>
      </div>

      {support === 'ios-needs-install' && <InstallHelp />}
      {support === 'unsupported' && (
        <div class="panel warn">Ovaj preglednik ne podržava web obavijesti. Pokušajte s Chromeom, Firefoxom, Edgeom ili Safarijem (iOS 16.4+).</div>
      )}
      {perm === 'denied' && (
        <div class="panel warn">
          Obavijesti su blokirane u postavkama preglednika. Dopustite ih za ovu stranicu (ikona lokota pokraj adrese), pa pokušajte ponovno.
        </div>
      )}

      {support === 'supported' && (
        <div class="panel">
          {n.enabled ? (
            <div class="row-between">
              <span class="status-on">● Obavijesti su uključene</span>
              <button class="btn btn-ghost" disabled={busy} onClick={disable}>
                Isključi
              </button>
            </div>
          ) : (
            <button class="btn btn-primary wide" disabled={busy || perm === 'denied'} onClick={enable}>
              <Bell size={18} /> {busy ? 'Uključujem…' : 'Uključi obavijesti'}
            </button>
          )}
          {err && <p class="error">{err}</p>}
        </div>
      )}

      <div class="panel">
        <h3>Što mi javiti</h3>
        <ul class="opts">
          {KINDS.map((k) => {
            const checked = n.kinds.includes(k.id);
            return (
              <li>
                <label class="opt">
                  <span class="grow">
                    <strong class="block">{k.label}</strong>
                    <span class="muted small">{k.hint}</span>
                  </span>
                  <input
                    type="checkbox"
                    class="switch"
                    checked={checked}
                    onChange={() => setPrefs({ kinds: KINDS.map((x) => x.id).filter((id) => (id === k.id ? !checked : n.kinds.includes(id))) })}
                  />
                </label>
              </li>
            );
          })}
        </ul>
        <p class="muted small">Najviše jedna obavijest ujutro i jedna navečer.</p>

        <h4 class="h-small">Vrste događanja</h4>
        <div class="chips wrap">
          {CATEGORIES.map((c) => (
            <button class={`chip ${n.categories.includes(c.id) ? 'on' : ''}`} onClick={() => setPrefs({ categories: toggleIn(n.categories, c.id) })}>
              {c.emoji} {c.label}
            </button>
          ))}
        </div>
        <p class="muted small">Ništa odabrano = sve vrste. Ne vrijedi za podsjetnik: on stiže za sve što ste spremili.</p>
      </div>
    </main>
  );
}
