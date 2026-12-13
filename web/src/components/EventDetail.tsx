import { useEffect } from 'preact/hooks';
import type { PublicEvent } from '../../../shared/types';
import { categoryEmoji, categoryLabel } from '../../../shared/taxonomy';
import { downloadIcs } from '../lib/ics';
import { ageLabelFor, dateRange, hostOf, priceLabel, relativeTime, timeRange } from '../lib/format';
import { toggleFavorite, useSettings } from '../lib/store';
import { Badges } from './EventCard';
import { Calendar, Clock, Euro, External, Heart, Pin, Share, Ticket, Users, X } from './icons';

export function EventDetail({ e, loading, onClose }: { e: PublicEvent | undefined; loading: boolean; onClose: () => void }) {
  const s = useSettings();
  useEffect(() => {
    const k = (ev: KeyboardEvent) => ev.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    document.body.classList.add('no-scroll');
    return () => {
      removeEventListener('keydown', k);
      document.body.classList.remove('no-scroll');
    };
  }, []);

  if (!e && loading) {
    return (
      <div class="sheet-wrap" onClick={onClose}>
        <div class="sheet" onClick={(x) => x.stopPropagation()} aria-busy="true">
          <div class="sheet-grip" />
          <div class="skeleton sk-line sk-title" />
          <div class="skeleton sk-line" />
          <div class="skeleton sk-line short" />
          <div class="skeleton sk-block" />
        </div>
      </div>
    );
  }
  if (!e) {
    return (
      <div class="sheet-wrap" onClick={onClose}>
        <div class="sheet" onClick={(x) => x.stopPropagation()}>
          <button class="sheet-close icon-btn" onClick={onClose} aria-label="Zatvori">
            <X />
          </button>
          <h2>Događanje nije pronađeno</h2>
          <p class="muted">Možda je već prošlo ili je uklonjeno s izvora.</p>
        </div>
      </div>
    );
  }

  const fav = s.favorites.includes(e.id);
  const share = async () => {
    const url = `${location.origin}/e/${e.id}`;
    const text = `${e.title} – ${dateRange(e)}${e.startTime ? ' u ' + e.startTime : ''}`;
    if (navigator.share) await navigator.share({ title: e.title, text, url }).catch(() => {});
    else {
      await navigator.clipboard?.writeText(`${text}\n${url}`);
      alertToast('Poveznica kopirana');
    }
  };
  const time = timeRange(e);
  const reg =
    e.registrationFull ? 'Mjesta su popunjena' :
    e.registrationRequired === true ? 'Potrebna je prijava' :
    e.registrationRequired === false ? 'Prijava nije potrebna' : 'Nije navedeno';

  return (
    <div class="sheet-wrap" onClick={onClose}>
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="ev-title" onClick={(x) => x.stopPropagation()}>
        <div class="sheet-grip" />
        <button class="sheet-close icon-btn" onClick={onClose} aria-label="Zatvori">
          <X />
        </button>
        {e.status === 'cancelled' && <div class="banner banner-cancel">Ovo događanje je otkazano prema izvoru.</div>}
        {e.unconfirmed.includes('removed') && (
          <div class="banner banner-warn">Događanje je uklonjeno s izvorne stranice. Moguće je da je otkazano – provjerite kod organizatora.</div>
        )}
        {e.unconfirmed.includes('date') && <div class="banner banner-warn">Izvori navode različite termine – provjerite kod organizatora.</div>}
        <h2 id="ev-title" class="sheet-title">{e.title}</h2>
        <Badges e={e} compact /> {/* the facts table below already says "Dob nije navedena" */}

        <dl class="facts">
          <div>
            <dt><Calendar size={18} /> Datum</dt>
            <dd>{dateRange(e)}</dd>
          </div>
          <div>
            <dt><Clock size={18} /> Vrijeme</dt>
            <dd>
              {time ?? 'Vrijeme nije navedeno'}
              {e.unconfirmed.includes('time') && <span class="unconf"> · nepotvrđeno, provjerite kod organizatora</span>}
            </dd>
          </div>
          <div>
            <dt><Pin size={18} /> Lokacija</dt>
            <dd>{e.location ?? 'Lokacija nije navedena'}</dd>
          </div>
          <div>
            <dt><Users size={18} /> Dob</dt>
            <dd>{ageLabelFor(e)}</dd>
          </div>
          <div>
            <dt><Euro size={18} /> Cijena</dt>
            <dd>
              {priceLabel(e)}
              {e.unconfirmed.includes('price') && <span class="unconf"> · nepotvrđeno (podatak agregatora)</span>}
            </dd>
          </div>
          <div>
            <dt><Ticket size={18} /> Prijava</dt>
            <dd>
              {reg}
              {e.limitedSpots && !e.registrationFull ? ' · ograničen broj mjesta' : ''}
              {e.registrationText && <div class="muted small">{e.registrationText}</div>}
            </dd>
          </div>
          {e.organizer && (
            <div>
              <dt><Users size={18} /> Organizator</dt>
              <dd>{e.organizer}</dd>
            </div>
          )}
        </dl>

        <div class="cats-row">
          {e.categories.map((c) => (
            <span class="chip static">
              {categoryEmoji(c)} {categoryLabel(c)}
            </span>
          ))}
        </div>

        {e.description && <p class="desc">{e.description}</p>}
        {e.sources[0] && (
          <a class="more-link" href={e.sources[0].url} target="_blank" rel="noopener">
            Cijeli opis na stranici organizatora <External size={14} />
          </a>
        )}

        <div class="actions">
          <button class={`btn ${fav ? 'btn-fav-on' : 'btn-ghost'}`} onClick={() => toggleFavorite(e.id)}>
            <Heart filled={fav} size={18} /> {fav ? 'Spremljeno' : 'Spremi'}
          </button>
          <button class="btn btn-ghost" onClick={() => downloadIcs(e)}>
            <Calendar size={18} /> U kalendar
          </button>
          <button class="btn btn-ghost" onClick={share}>
            <Share size={18} /> Podijeli
          </button>
        </div>

        <h3 class="h-small">Izvorne objave</h3>
        <ul class="sources">
          {e.sources.map((src) => (
            <li>
              <a href={src.url} target="_blank" rel="noopener">
                <span>
                  <strong>{src.name}</strong>
                  <span class="muted small"> · {hostOf(src.url)}</span>
                </span>
                <External size={16} />
              </a>
            </li>
          ))}
        </ul>
        <p class="muted small">
          Podaci su automatski preuzeti s izvora i mogu se promijeniti. Prije dolaska provjerite izvornu objavu.
          <br />
          Prvi put pronađeno {relativeTime(e.firstSeenAt)} · zadnja provjera {relativeTime(e.lastCheckedAt)}.
        </p>
      </div>
    </div>
  );
}

export function alertToast(msg: string) {
  dispatchEvent(new CustomEvent('djk-toast', { detail: { msg } }));
}
