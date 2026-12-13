import { useEffect } from 'preact/hooks';
import { CATEGORIES } from '../../../shared/taxonomy';
import { type Filters } from '../lib/data';
import { toggleIn } from '../lib/store';
import { X } from './icons';

export function FilterSheet({ f, set, onClose, count }: { f: Filters; set: (f: Filters) => void; onClose: () => void; count: number }) {
  useEffect(() => {
    const k = (ev: KeyboardEvent) => ev.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    document.body.classList.add('no-scroll');
    return () => {
      removeEventListener('keydown', k);
      document.body.classList.remove('no-scroll');
    };
  }, []);
  return (
    <div class="sheet-wrap" onClick={onClose}>
      <div class="sheet filter-sheet" role="dialog" aria-modal="true" aria-label="Vrsta događanja" onClick={(e) => e.stopPropagation()}>
        <div class="sheet-grip" />
        <button class="sheet-close icon-btn" onClick={onClose} aria-label="Zatvori">
          <X />
        </button>
        <h2 class="sheet-title">Vrsta događanja</h2>
        <div class="chips wrap">
          {CATEGORIES.map((c) => (
            <button class={`chip ${f.categories.includes(c.id) ? 'on' : ''}`} onClick={() => set({ ...f, categories: toggleIn(f.categories, c.id) })}>
              {c.emoji} {c.label}
            </button>
          ))}
        </div>
        <div class="sheet-foot">
          <button class="btn btn-ghost" onClick={() => set({ ...f, categories: [] })}>
            Poništi
          </button>
          <button class="btn btn-primary" onClick={onClose}>
            Prikaži {count} {count === 1 ? 'događanje' : 'događanja'}
          </button>
        </div>
      </div>
    </div>
  );
}
