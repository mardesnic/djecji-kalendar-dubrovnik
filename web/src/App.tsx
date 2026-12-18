import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { applyFilters, EMPTY_FILTERS, groupByDay, useEvents, type Filters } from './lib/data';
import { dayLabel, relativeTime } from './lib/format';
import { getSettings, update, useSettings, type Settings } from './lib/store';
import { navigate, usePath } from './lib/router';
import { EventCard } from './components/EventCard';
import { EventDetail } from './components/EventDetail';
import { CalendarView } from './components/CalendarView';
import { FilterSheet } from './components/FilterSheet';
import { NotifyPage } from './components/NotifyPage';
import { AboutPage } from './components/AboutPage';
import { Bell, Calendar, Heart, Info, List, Logo, Search, Sliders, X } from './components/icons';


function Toasts() {
  const [t, setT] = useState<{ msg: string; undo?: () => void } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const h = (e: Event) => {
      setT((e as CustomEvent).detail);
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setT(null), 4000);
    };
    addEventListener('djk-toast', h);
    return () => removeEventListener('djk-toast', h);
  }, []);
  if (!t) return null;
  return (
    <div class="toast" role="status">
      <span>{t.msg}</span>
      {t.undo && (
        <button
          class="link-btn light"
          onClick={() => {
            t.undo!();
            setT(null);
          }}
        >
          Poništi
        </button>
      )}
    </div>
  );
}

export function App() {
  const path = usePath();
  const s = useSettings();
  const { data, error, loading } = useEvents();
  const [filters, setF] = useState<Filters>(() => ({ ...EMPTY_FILTERS, categories: getSettings().filterCategories }));
  // Remember the chosen categories (not the search text or calendar day) for the next visit.
  useEffect(() => update({ filterCategories: filters.categories as Settings['filterCategories'] }), [filters.categories]);
  const [showFilters, setShowFilters] = useState(false);
  const events = data?.events ?? [];

  const detailId = /^\/e\/([\w-]+)/.exec(path)?.[1];
  const base = path.startsWith('/obavijesti') ? 'notify' : path.startsWith('/o-nama') ? 'about' : /^\/(spremljeno|favoriti)/.test(path) ? 'fav' : 'home';
  // An open event detail keeps the page it was opened from behind it.
  const behind = useRef(base);
  if (!detailId) behind.current = base;
  const page = detailId ? behind.current : base;
  // The saved list is a page of its own (the heart), not a filter that sticks around; the home page's categories do not hide saved events.
  const f: Filters = page === 'fav' ? { ...filters, categories: [], section: 'spremljeno' } : filters;
  useEffect(() => {
    setShowFilters(false);
    scrollTo(0, 0); // a new page starts at the top, not at the previous page's scroll position
  }, [page]);

  const filtered = useMemo(() => applyFilters(events, f, s), [events, filters, page, s]);
  const groups = useMemo(() => groupByDay(filtered), [filtered]);
  // Saved events that are over drop off the list, so they do not count on the heart either.
  const savedCount = useMemo(() => applyFilters(events, { ...EMPTY_FILTERS, section: 'spremljeno' }, s).length, [events, s]);
  const detail = detailId ? events.find((e) => e.id === detailId) : undefined;
  const activeFilters = f.categories.length;

  // If the detail was opened from inside the app, "close" = browser back (so the phone's back button behaves the same).
  const openedInApp = useRef(false);
  const initialPath = useRef(path);
  useEffect(() => {
    if (detailId && path !== initialPath.current) openedInApp.current = true;
  }, [path]);
  const closeDetail = () => {
    if (openedInApp.current) {
      openedInApp.current = false;
      history.back();
    } else navigate(page === 'fav' ? '/spremljeno' : '/');
  };


  return (
    <>
      <header class="topbar">
        {/* Going home keeps the chosen filters; they are cleared in the filter sheet ("Poništi"). */}
        <a class="brand" href="/" onClick={() => page === 'home' && scrollTo(0, 0)}>
          <Logo size={34} />
          <span>
            <strong>Dječji kalendar</strong>
            <small>Dubrovnik</small>
          </span>
        </a>
        <nav class="top-actions">
          <a class={`icon-btn ${page === 'fav' ? 'on' : ''}`} href="/spremljeno" aria-label="Spremljeno">
            <Heart filled={page === 'fav'} />
            {savedCount > 0 && <span class="pill">{savedCount}</span>}
          </a>
          <a class={`icon-btn ${page === 'notify' ? 'on' : ''}`} href="/obavijesti" aria-label="Obavijesti">
            <Bell />
            {s.notify.enabled && <span class="dot-on" />}
          </a>
          <a class={`icon-btn ${page === 'about' ? 'on' : ''}`} href="/o-nama" aria-label="O projektu">
            <Info />
          </a>
        </nav>
      </header>

      {page === 'notify' && <NotifyPage />}
      {page === 'about' && <AboutPage />}

      {(page === 'home' || page === 'fav') && (
        <main class="home">
          {page === 'fav' && <h1 class="page-title list-title"><Heart filled /> Spremljeno</h1>}
          <div class="sticky-tools">
            <div class="searchbar">
              <label class="search">
                <Search size={18} />
                <input type="search" placeholder="Pretraži događanja" aria-label="Pretraži događanja" value={f.q} onInput={(e) => setF({ ...filters, q: (e.target as HTMLInputElement).value })} />
                {f.q && (
                  <button class="icon-btn small" onClick={() => setF({ ...filters, q: '' })} aria-label="Očisti">
                    <X size={16} />
                  </button>
                )}
              </label>
              {page !== 'fav' && (
                <button class={`btn btn-ghost tool ${activeFilters ? 'on' : ''}`} onClick={() => setShowFilters(true)} aria-label="Filteri">
                  <Sliders size={18} />
                  <span class="hide-sm">Filteri</span>
                  {activeFilters > 0 && <span class="badge">{activeFilters}</span>}
                </button>
              )}
              {/* both options always visible, so nothing changes size or meaning when you tap */}
              <div class="seg" role="group" aria-label="Prikaz">
                <button class={s.view === 'list' ? 'on' : ''} aria-pressed={s.view === 'list'} aria-label="Lista" title="Lista" onClick={() => update({ view: 'list' })}>
                  <List size={18} />
                </button>
                <button class={s.view === 'calendar' ? 'on' : ''} aria-pressed={s.view === 'calendar'} aria-label="Kalendar" title="Kalendar" onClick={() => update({ view: 'calendar' })}>
                  <Calendar size={18} />
                </button>
              </div>
            </div>
          </div>

          {data?.offline && (
            <div class="banner banner-warn">
              Nema veze s poslužiteljem – prikazujem posljednje učitane podatke{data.lastUpdated ? ` (ažurirano ${relativeTime(data.lastUpdated)})` : ''}.
            </div>
          )}
          {error && !data && <div class="banner banner-warn">{error}</div>}

          {s.view === 'calendar' && <CalendarView events={applyFilters(events, { ...f, day: null }, s)} day={f.day} onDay={(d) => setF({ ...filters, day: d })} />}

          {loading && groups.length === 0 && (
            <div class="skeletons" aria-busy="true" aria-label="Učitavam događanja">
              {[0, 1, 2, 3].map(() => (
                <div class="card sk-card">
                  <div class="skeleton sk-time" />
                  <div class="sk-body">
                    <div class="skeleton sk-line sk-title" />
                    <div class="skeleton sk-line" />
                    <div class="skeleton sk-line short" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {!loading && data && groups.length === 0 && (
            <div class="empty">
              <p>
                <strong>{f.section === 'spremljeno' ? 'Još niste ništa spremili.' : 'Nema događanja za odabrane filtere.'}</strong>
              </p>
              <p class="muted">
                {f.section === 'spremljeno'
                  ? 'Dodirnite ♡ na kartici događanja da ga spremite ovdje.'
                  : 'Pokušajte ukloniti filter ili promijeniti pretragu.'}
              </p>
              {(activeFilters > 0 || f.q) && f.section !== 'spremljeno' && (
                <button class="btn btn-ghost" onClick={() => setF({ ...EMPTY_FILTERS, section: f.section })}>
                  Poništi filtere
                </button>
              )}
            </div>
          )}

          {groups.map(([day, list]) => (
            <section class="day" aria-label={dayLabel(day)}>
              <h2 class="day-head">{dayLabel(day)}</h2>
              {list.map((e) => (
                <EventCard e={e} fav={s.favorites.includes(e.id)} />
              ))}
            </section>
          ))}

          {data && (
            <footer class="foot muted small">
              {data.lastUpdated ? `Podaci ažurirani ${relativeTime(data.lastUpdated)}.` : ''} Prošla događanja automatski nestaju s popisa.{' '}
              <a href="/o-nama">Izvori i privatnost</a>
            </footer>
          )}
        </main>
      )}

      {detailId && <EventDetail e={detail} loading={loading} onClose={closeDetail} />}
      {showFilters && <FilterSheet f={filters} set={setF} onClose={() => setShowFilters(false)} count={filtered.length} />}
      <Toasts />
    </>
  );
}
