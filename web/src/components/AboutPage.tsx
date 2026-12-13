import { useSources } from '../lib/data';
import { hostOf, relativeTime } from '../lib/format';
import { InstallHelp } from './NotifyPage';
import { External, Info } from './icons';

export function AboutPage() {
  const sources = useSources();
  return (
    <main class="page">
      <h1 class="page-title">
        <Info /> O projektu
      </h1>
      <div class="panel">
        <p>
          <strong>Dječji kalendar Dubrovnik</strong> svaki dan automatski pregledava web-stranice dubrovačkih ustanova i organizatora i na jednom mjestu
          prikazuje radionice, predstave i druga događanja za djecu (prvenstveno 5–10 godina).
        </p>
        <p>
          Besplatan je, bez reklama i bez registracije. Podaci se ne izmišljaju: ako izvor ne navodi dob, cijenu ili vrijeme, to piše i ovdje.
          Nesigurni podaci posebno su označeni, a događanja za koja nije sigurno da su za djecu ne prikazuju se. Uvijek provjerite izvornu
          objavu prije dolaska.
        </p>
        <p>
          Od svakog događanja prenosimo samo osnovne podatke (naziv, termin, mjesto, cijenu, dob) i kratak izvadak opisa, uz poveznicu na
          izvornu objavu organizatora.
        </p>
      </div>
      <InstallHelp />
      <div class="panel">
        <h3>Izvori</h3>
        {!sources && <p class="muted">Učitavam…</p>}
        <ul class="source-status">
          {sources?.map((s) => (
            <li>
              <a href={s.url} target="_blank" rel="noopener">
                <span class={`dot ${s.consecutiveFailures ? (s.consecutiveFailures > 2 ? 'bad' : 'warn') : 'ok'}`} />
                <span class="grow">
                  <strong>{s.name}</strong>
                  <span class="muted small block">
                    {hostOf(s.url)} · provjereno {relativeTime(s.lastSuccessAt)}
                    {` · ${s.lastKids} za djecu`}
                  </span>
                </span>
                <External size={16} />
              </a>
            </li>
          ))}
        </ul>
      </div>
      <div class="panel">
        <h3>Privatnost</h3>
        <ul>
          <li>Nema korisničkih računa, kolačića za praćenje ni analitike.</li>
          <li>Spremljena događanja spremaju se u vašem pregledniku. Ako uključite podsjetnik, poslužitelj uz anonimnu pretplatu dobiva i oznake spremljenih događanja, da bi znao na što vas podsjetiti.</li>
          <li>
            Ako uključite obavijesti, poslužitelj sprema samo anonimnu adresu za obavijesti koju izdaje vaš preglednik i odabrane postavke.
          </li>
        </ul>
      </div>
      <div class="panel">
        <h3>Otvoreni kod</h3>
        <p>
          Aplikacija je otvorenog koda (MIT licenca):{' '}
          <a href="https://github.com/mardesnic/djecji-kalendar-dubrovnik" target="_blank" rel="noopener">
            github.com/mardesnic/djecji-kalendar-dubrovnik
          </a>
        </p>
      </div>
    </main>
  );
}
