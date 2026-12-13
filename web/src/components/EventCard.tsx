import type { PublicEvent } from '../../../shared/types';
import { categoryEmoji, categoryLabel } from '../../../shared/taxonomy';
import { todayZagreb } from '../../../shared/dates';
import { toggleFavorite } from '../lib/store';
import { ageLabelFor, shortDate } from '../lib/format';
import { Heart, Pin } from './icons';

interface Props {
  e: PublicEvent;
  fav: boolean;
}

export function Badges({ e, compact = false }: { e: PublicEvent; compact?: boolean }) {
  const b: { cls: string; label: string }[] = [];
  if (e.status === 'cancelled') b.push({ cls: 'b-cancel', label: 'Otkazano' });
  if (e.status === 'postponed') b.push({ cls: 'b-cancel', label: 'Odgođeno' });
  if (e.isFree === true) b.push({ cls: 'b-free', label: e.unconfirmed.includes('price') ? 'Besplatno?' : 'Besplatno' });
  if (e.isFree === false && e.priceText) b.push({ cls: 'b-price', label: e.priceText });
  if (e.registrationFull) b.push({ cls: 'b-full', label: 'Popunjeno' });
  else if (e.registrationRequired) b.push({ cls: 'b-reg', label: 'Prijava' });
  if (e.limitedSpots && !e.registrationFull) b.push({ cls: 'b-limited', label: 'Ograničen broj mjesta' });
  if (e.ageGroups.includes('5-8')) b.push({ cls: 'b-age58', label: e.ageText ?? '5–8 god.' });
  else if (!compact || e.ageText) b.push({ cls: 'b-age', label: ageLabelFor(e) });
  return (
    <div class="badges">
      {b.map((x) => (
        <span class={`badge ${x.cls}`}>{x.label}</span>
      ))}
    </div>
  );
}

export function EventCard({ e, fav }: Props) {
  const today = todayZagreb();
  const ongoing = e.startDate < today;
  const multiDay = e.endDate && e.endDate !== e.startDate;
  const cats = e.categories.filter((c) => c !== 'ostalo').slice(0, 2);
  return (
    <article class={`card ${e.status === 'cancelled' ? 'is-cancelled' : ''}`}>
      <a class="card-link" href={`/e/${e.id}`} aria-label={e.title}>
        <div class="card-time">
          {e.startTime ? (
            <>
              <span class="t-big">{e.startTime}</span>
              {e.unconfirmed.includes('time') && <span class="t-note">nepotvrđeno</span>}
            </>
          ) : (
            <span class="t-none">{multiDay ? 'više dana' : 'vrijeme n/p'}</span>
          )}
        </div>
        <div class="card-body">
          <h3 class="card-title">{e.title}</h3>
          <div class="card-meta">
            {e.location && (
              <span class="meta">
                <Pin size={14} /> {e.location}
              </span>
            )}
            {(multiDay || ongoing) && <span class="meta">do {shortDate(e.endDate ?? e.startDate)}</span>}
          </div>
          {e.description && <p class="card-desc">{e.description}</p>}
          <Badges e={e} compact />
          <div class="card-foot">
            <span class="cats">
              {cats.map((c) => (
                <span class="cat" title={categoryLabel(c)}>
                  {categoryEmoji(c)} {categoryLabel(c)}
                </span>
              ))}
            </span>
          </div>
          <div class="card-source">
            Izvor: {e.sources.map((s) => s.name).join(' · ')}
            {e.unconfirmed.includes('removed') && <span class="warn"> · uklonjeno s izvora, provjerite</span>}
          </div>
        </div>
      </a>
      <div class="card-actions">
        <button class={`icon-btn ${fav ? 'on' : ''}`} onClick={() => toggleFavorite(e.id)} aria-pressed={fav} aria-label={fav ? 'Ukloni iz spremljenih' : 'Spremi'}>
          <Heart filled={fav} />
        </button>
      </div>
    </article>
  );
}
