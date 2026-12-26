# Dječji kalendar Dubrovnik

Javna adresa: **https://djecji-kalendar-dubrovnik.pages.dev**

Javni, besplatni kalendar dječjih događanja u Dubrovniku. Aplikacija svaki dan automatski pregledava web-stranice ustanova i organizatora, prepoznaje događanja za djecu, spaja duplikate i prikazuje ih na jednom mjestu. Po želji šalje web push obavijesti o novim događanjima, planu za vikend i spremljenim događanjima.

- Nema registracije, računa, reklama ni praćenja.
- Radi kao PWA: može se instalirati na početni zaslon (Android i iOS), a bez interneta prikazuje zadnje učitane podatke.
- Ne ovisi o Facebooku ni Instagramu.

## Arhitektura

```
            ┌──────────────── Cloudflare (besplatno) ────────────────┐
 korisnik ─▶│ Pages (pages/): statični frontend (PWA), /api/* ──┐    │
            │ Worker (worker/, bez javne adrese): /api + D1  ◀──┘    │
            │ Cron u Workeru: pokreće GitHub poslove na vrijeme      │
            └──────────────────────────────────────────────▲─────────┘
                                                           │ /api/admin/* (token)
            ┌──────────────── GitHub Actions (besplatno) ──┴─────────┐
            │ scrape.yml (svaki dan): adapteri → klasifikacija →     │
            │   spajanje → POST /api/admin/apply                     │
            │ notify.yml (ujutro i navečer): obavijesti → web-push   │
            └────────────────────────────────────────────────────────┘
```

| Dio | Rješenje | Zašto |
|---|---|---|
| Frontend | Preact + Vite, oko 23 KB sažeto, na Cloudflare Pages | brzo i na slabom mobilnom signalu; statične datoteke su besplatne i bez ograničenja |
| API | Cloudflare Worker iza Pages (service binding) | jedan javni host, bez CORS-a; Worker sam nema javnu adresu |
| Baza | Cloudflare D1 (SQLite), obični SQL | besplatno, a lako se prebaci na SQLite ili Postgres |
| Prikupljanje | Node u GitHub Actions | besplatni Worker ima samo 10 ms CPU-a po pozivu, što nije dovoljno za parsiranje HTML-a od 1,3 MB |
| Push | biblioteka `web-push` (VAPID) u GitHub Actions | enkripcija za tisuće pretplata ne stane u 10 ms CPU-a |
| Raspored | cron u Workeru pokreće GitHub poslove (`worker/src/timer.ts`); `schedule` u GitHub Actions je rezerva | GitHubov raspored kasni satima, a pokretanje preko API-ja kreće odmah; u javnom repozitoriju GitHub gasi rasporede nakon 60 dana bez commita, pa scrape job tada napravi prazan commit (vidi Održavanje) |

**Razmotrene alternative.**
- **Supabase**: besplatni projekti se pauziraju nakon tjedan dana neaktivnosti.
- **Vercel Hobby**: cron samo jednom dnevno i neprecizan; uz njega bi trebala i zasebna baza.
- **Samo GitHub Pages i JSON**: nema gdje spremiti push pretplate.
- **Sve unutar Workera**: ne stane u CPU limit besplatnog paketa.

### Besplatni limiti i mogući troškovi (provjereno prosinac 2026.)

| Servis | Besplatni limit | Naša potrošnja |
|---|---|---|
| Workers zahtjevi (zajedno s Pages Functions) | 100.000 dnevno; statične datoteke ne ulaze u to | jedno otvaranje aplikacije = jedan `/api/events` poziv, koji pokrene Pages Function i Worker; računamo konzervativno 2 zahtjeva, pa limit nosi oko 50.000 otvaranja dnevno |
| Workers CPU | 10 ms po zahtjevu | API samo čita i piše SQL |
| D1 | 5 GB ukupno (500 MB po bazi), 5 M pročitanih i 100 k zapisanih redaka dnevno | oko 300 zapisa po prikupljanju; jedno otvaranje aplikacije čita najviše nekoliko stotina redaka, pa limit nosi desetke tisuća otvaranja dnevno |
| GitHub Actions | neograničeno za javne repozitorije (privatni: 2.000 min/mj.) | oko 2 min dnevno |
| Web push (FCM, Mozilla, Apple) | besplatno | — |

**Predmemorija.** Popis događanja drži se 60 s u memoriji Workera i do 5 minuta u Cloudflareovom edge cacheu (provjereno: `cf-cache-status: HIT`), pa se novi podaci na stranici vide najkasnije 5 minuta nakon prikupljanja. To štedi D1 čitanja, ali ne i zahtjeve: Worker se pokrene i kad je odgovor iz cachea. Statične datoteke (`/assets/*`) preglednik čuva godinu dana (`web/public/_headers`), a `web/public/_routes.json` osigurava da samo `/api/*` troši zahtjeve.

**Ako aplikacija jako naraste:** prikupljanje može nakon svakog pokretanja objaviti događanja kao statičnu datoteku na Pages. Tada otvaranje aplikacije ne troši nijedan Workers zahtjev. Dok je promet daleko ispod limita, to nije potrebno.

**CPU limit nije provjeren lokalno.** `wrangler dev` ne provodi limit od 10 ms. Ako se pojave greške, pratite `npx wrangler tail --config worker/wrangler.toml` tijekom prikupljanja i slanja obavijesti. Rute za GitHub Actions (`/api/admin/*`) su zato namjerno lagane: samo nadolazeća događanja, JSON se prosljeđuje kao tekst, pretplate se dohvaćaju u stranicama po 500.

Od 1. 9. 2026. D1 na besplatnom paketu odbija upite iznad dnevnog limita. Ako servis postane jako popularan, sljedeći korak je Workers Paid za 5 USD mjesečno. Vlastita domena (npr. `djecjikalendardubrovnik.hr`) je opcionalna, oko 10–20 € godišnje; bez nje adresa je `djecji-kalendar-dubrovnik.pages.dev`.

**Migracija.** Adapteri, klasifikacija i spajanje su čisti Node/TypeScript bez ovisnosti o Cloudflareu. Shema je običan SQL (`worker/migrations`). Bazu izvozite naredbom `wrangler d1 export djecji-kalendar-dubrovnik --remote --output backup.sql`.

## Izvori

| Izvor | Metoda | Napomena |
|---|---|---|
| Centar za djecu, mlade i obitelj (cdmodubrovnik.hr) | WordPress *The Events Calendar* REST API | glavni izvor; dob i prijave piše u opisu |
| Zajednica tehničke kulture (ztk-du.hr), uključuje i Futuru | isti REST API | Crawl-delay 30 s, pa jedan zahtjev; gostujuće radionice u školama se izuzimaju |
| Advent u Gradu – Dječji program (adventugradu.com) | HTML i endpoint gumba „Učitaj još” | sezonski; „radionice zatvorenog tipa” se izuzimaju |
| Dubrovačke knjižnice (dkd.hr) | HTML popis i stranice detalja | vlastiti kalendar knjižnice je oskudan (provjereno i po danima); adventske knjižnične radionice stižu preko Advent programa |
| Kazalište Marina Držića (kmd.hr) | raspored i stranica predstave | stara domena kazaliste-dubrovnik.hr više nije kazališna; izvedbe bez online prodaje (npr. jutarnje za škole) se ne prikazuju |
| Dubrovački kinematografi (kinematografi.org) | „Filmovi za djecu” × dnevni program | 7 dana unaprijed |
| CineStar Dvori Lapad (cinestarcinemas.hr) | jedna HTML stranica s programom | animirani filmovi sa sinkroniziranim projekcijama; jedno događanje po filmu i danu |
| TZ grada Dubrovnika (kalendar.dubrovnik.hr) | HTML kartice (sve, ne samo prvih 100 iz JSON-LD-a) | većina je za odrasle i filtrira se |
| Dubrovačke ljetne igre (dubrovnik-festival.hr) | HTML programa i stranica predstave | samo ljeti; godina se ne piše, pa se zaključuje iz dana u tjednu; od 40-ak izvedbi za djecu je tek pokoja |
| TZ Konavala (visit.cavtat-konavle.com) | HTML kartice i stranica detalja | samo **Cavtat i Čilipi**; ostatak Konavala je predaleko |
| TZ Župe dubrovačke (dubrovnik-riviera.hr) | RSS vijesti | nema kalendar: datum se čita iz rečenice („u nedjelju, 13. prosinca 2026., s početkom u 14:00”); objava se uzima samo ako navodi točno jedan dan |
| Dubrovački dnevnik, rubrika „Najave” (dubrovackidnevnik.net.hr) | HTML popis i članci | vijesti, ne kalendar: članak se uzima samo ako navodi jasan dan, vrijeme početka, jedno poznato mjesto (popis `VENUES` u adapteru) i sadržaj za djecu; noviji članak o istom događanju zamjenjuje stari termin, ali samo dok su oba u rubrici (oko tjedan dana) |
| radionice.com.hr | JSON-LD | agregator: služi kao potvrda; njegov „besplatno” i datumi ne smatraju se pouzdanima |

Ocijenjeno i izostavljeno:
- **visitdubrovnik.hr**: samo 3 velika županijska događanja, a API nema datume.
- **Prirodoslovni muzej, Tinker Labs**: nemaju datirane objave na webu.
- **futura.com.hr**: stranica ne radi, a događanja objavljuje ZTK.
- **Mokošica, knjižnica u Župi**: već pokriveni (gradski kalendar, Dubrovačke knjižnice).
- **experiencedubrovnik.com iCal/JSON API**: isti podaci kao kalendar TZ grada.
- **Dubrovački muzeji, Lazareti, karneval, Festa sv. Vlaha**: njihova događanja objavljuje TZ grada.
- **Dubrovački simfonijski orkestar**: datumi bez godine i samo u tekstu.
- **Općine Župa i Konavle, dubrovnik.hr vijesti**: uglavnom izvještaji nakon događanja.
- **Entrio**: zaštita od botova (Cloudflare izazov).
- **Sportski klubovi, Linđo, izviđači**: objavljuju samo na Facebooku; dio stiže preko „Najava” Dubrovačkog dnevnika.
- **DubrovnikNet**: API radi, ali su članci o djeci uglavnom vijesti, a ne najave.
- **Jednokratna godišnja događanja** (dječja utrka Du Motion u travnju, Festival znanosti, čilipski folklor ljeti): bez administracije se ne unose ručno.

### Autorska prava

Javno se prikazuju samo činjenice o događanju (naziv, termin, mjesto, cijena, dob, prijave), koje nisu autorsko djelo, i kratak izvadak opisa (do 220 znakova, `shared/excerpt.ts`) uz poveznicu na izvornu objavu. Puni tekst opisa ostaje samo u bazi, za klasifikaciju. Plakati i slike organizatora se ne prikazuju. Aplikacija nema administraciju ni kontakt za ispravke: sve je automatsko. Ako bi neki organizator ipak zatražio uklanjanje, izvor se isključuje brisanjem adaptera iz `pipeline/src/adapters/index.ts`. Uvjete korištenja pojedinih stranica nismo pravno provjeravali; preporuka je glavnim organizatorima nakon objave poslati kratku obavijest.

Svaki izvor ima svoj adapter u `pipeline/src/adapters/`. Greška jednog adaptera ne prekida ostale. Svi zahtjevi poštuju robots.txt, idu najviše jedan u 1,2 s po hostu, ponavljaju se kod privremenih grešaka i šalju jasan User-Agent.

## Pouzdanost podataka

- **Ništa se ne izmišlja.** Dob, cijena i prijava uzimaju se samo iz teksta izvora. Kad nedostaju, aplikacija piše „Dob nije navedena”, „Cijena nije navedena” ili „Vrijeme nije navedeno”.
- **Relevantnost za djecu** procjenjuje se pravilima (ključne riječi i težina izvora), bez plaćenog AI-ja. Objavljuje se samo ono što je dovoljno sigurno (prag `PUBLISH_THRESHOLD`). Granični slučajevi (npr. izvedbe bez prodaje ulaznica, datum agregatora koji se ne slaže s organizatorom) spremaju se u bazu, ali se ne prikazuju. Naslov koji sam kaže da je događanje za djecu („dječji”, „za najmlađe”…) dobiva dodatne bodove.
- **Duplikati** se spajaju ako imaju isti datum, odgovarajući naslov (korjenovanje, ijekavske varijante) i isto mjesto. Događanja s različitim vremenom početka nikad se ne spajaju. Izvor organizatora ima prednost, a sve izvorne poveznice ostaju vidljive.
- **Oznake nepouzdanosti**:
  - *vrijeme*: nemoguća vremena, npr. 05:00 kad opis kaže „od 17h do 18h”;
  - *cijena*: „besplatno” koje navodi samo agregator;
  - *datum*: agregator se ne slaže s organizatorom;
  - *uklonjeno*: događanje je nestalo s izvora.
- **Promjene** (novi termin, otkazivanje, nestanak s izvora) prepoznaju se pri svakom prikupljanju i vide u logu GitHub joba; korisnicima se zasebno ne javljaju.

## Lokalni razvoj

```bash
npm install
npm run db:migrate:local
npm run build                 # frontend → web/dist (Worker ga poslužuje)
npm run dev:api               # http://localhost:8787 (API + aplikacija, lokalni D1)
# drugi terminal:
cp .env.example .env          # upišite lokalne vrijednosti
set -a; . ./.env; set +a
npm run scrape                # stvarno prikupljanje u lokalnu bazu
npm run scrape -- --dry       # samo ispis klasifikacije, bez baze
npm run notify -- --slot=morning --preview   # koje bi jutarnje obavijesti otišle (evening = podsjetnik)
npm run notify -- --preview                  # isto, ali vrsta prema trenutačnom satu (kao zakazano pokretanje)
npm test                      # klasifikacija, spajanje, obavijesti; testovi adaptera samo ako postoji pipeline/fixtures
```

Za frontend s hot reloadom: `npm run dev:web` (http://localhost:5173, `/api` se proslijeđuje na 8787). Token za lokalni upis podataka je u `worker/.dev.vars`.

## Postavljanje (jednokratno)

1. **Cloudflare**: `npx wrangler login`, zatim `npx wrangler d1 create djecji-kalendar-dubrovnik`. Dobiveni `database_id` upišite u `worker/wrangler.toml`.
2. **VAPID ključevi**: `npm run vapid`. Javni ključ ide u `wrangler.toml` (`VAPID_PUBLIC_KEY`), a privatni samo u GitHub secrets.
3. **Tajna Workera**: `npx wrangler secret put ADMIN_TOKEN --config worker/wrangler.toml` (dugačak nasumični niz; isti ide u GitHub secrets). Za raspored treba i `GITHUB_TOKEN`: fine-grained GitHub token samo za ovaj repozitorij, s dozvolom **Actions: Read and write**.
4. **Prvi deploy**: `npm run db:migrate:remote && npm run deploy`. Zatim javna stranica na Cloudflare Pages: `cd pages && ../node_modules/.bin/wrangler pages project create djecji-kalendar-dubrovnik --production-branch main && ../node_modules/.bin/wrangler pages deploy --branch main` (pokrenuti iz `pages/`, ne iz korijena: u korijenu wrangler pokreće automatsko podešavanje koje mijenja `package.json`). Pages poslužuje frontend i `/api/*` prosljeđuje Workeru preko service bindinga, pa Worker nema javnu adresu (`workers_dev = false`).
5. **GitHub secrets**: `API_BASE`, `SITE_URL` (oboje adresa Pages stranice), `ADMIN_TOKEN`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (https URL stranice ili `mailto:`), `CLOUDFLARE_API_TOKEN` (predložak „Edit Cloudflare Workers” + dozvole D1: Edit i Cloudflare Pages: Edit) i `CLOUDFLARE_ACCOUNT_ID` (za automatski deploy). Na kraju postavite variable `LIVE=true` (pokreće dnevno prikupljanje i obavijesti) i, kad postoji `CLOUDFLARE_API_TOKEN`, `DEPLOY=true` (automatski deploy nakon pusha na main; dotad CI samo testira, a deploy se radi ručno).
6. Pokrenite prvo prikupljanje: GitHub → Actions → „Dnevno prikupljanje” → *Run workflow*.

## Održavanje

- **Nema administracije.** Stanje izvora (zadnja uspješna provjera, broj događanja) vidi se na stranici „O projektu”. Ako svi izvori padnu ili neki ne radi 3 dana zaredom, GitHub job završi greškom i GitHub pošalje e-mail vlasniku repozitorija.
- **Promjena strukture stranice nekog izvora**: adapter će javiti 0 događanja ili grešku, a ostali izvori rade dalje. Popravak je obično jedan selektor u odgovarajućem adapteru.
- **Novi izvor**: dodajte datoteku u `pipeline/src/adapters/` i registrirajte je u `adapters/index.ts`.
- **Testovi adaptera** rade na spremljenim kopijama stranica izvora u `pipeline/fixtures/`. To je tuđi sadržaj, pa nije u repozitoriju (`.gitignore`); bez te mape se testovi adaptera preskaču. Kopiju napravite sami, npr. `curl -o pipeline/fixtures/kmd.html https://www.kmd.hr/...` (imena datoteka su u `pipeline/test/adapters.test.ts`), a očekivane vrijednosti u testu prilagodite sadržaju.
- **Raspored**: Worker pokreće prikupljanje u 06:40 te obavijesti u 08:10 i 18:10 (ljeti sat kasnije, jer je cron u UTC-u). Ako prestane, vjerojatno je opozvan `GITHUB_TOKEN`; tada rade samo GitHubovi rasporedi, uz kašnjenje. Rezervno prikupljanje se preskače ako je ono tog dana već uspjelo.
- **Rasporedi u javnom repozitoriju**: GitHub gasi zakazane workflowe nakon 60 dana bez commita. Podaci su u D1, ne u gitu, pa scrape job sam ne commita: kad je zadnji commit stariji od 50 dana, napravi prazan commit `chore: keep-alive [skip ci]`. Uz to svaki dan ponovno uključi rasporede (`gh workflow enable`), za slučaj da su već ugašeni. Prije lokalnog rada napravite `git pull`, jer bot može dodati commit.

## Web push i iOS

- **Android, Windows, macOS, Linux** (Chrome, Edge, Firefox, Safari 16+): obavijesti rade izravno iz preglednika.
- **iPhone/iPad** (iOS/iPadOS 16.4+): obavijesti rade samo ako je aplikacija dodana na početni zaslon (Safari → Dijeli → Dodaj na početni zaslon). Aplikacija to objašnjava korak po korak.
- **Dopuštenje** se traži tek kad korisnik dodirne „Uključi obavijesti”, nikad automatski.
- **Vrste obavijesti** (korisnik bira, `pipeline/src/notify.ts`):
  - *Nova događanja*: ujutro, kad je od zadnje obavijesti pronađeno nešto novo u odabranim vrstama.
  - *Plan za vikend*: petkom ujutro, ako za subotu i nedjelju ima događanja.
  - *Pregled idućih 14 dana*: ponedjeljkom ujutro, samo ako je nešto novo.
  - *Podsjetnik za spremljeno*: večer prije spremljenog događanja.
- **Najviše jedna obavijest ujutro (08–11 h) i jedna navečer (18–21 h)** po pretplati. Petkom ima prednost plan za vikend, ponedjeljkom pregled, a ostalim danima nova događanja. Ako nema ničeg za javiti, ništa se ne šalje.
- **Nevažeće pretplate** (404/410) brišu se automatski, kao i pretplate s 5 uzastopnih grešaka.

### Ručni test pusha nakon deploya

Automatski testovi provjeravaju spremanje pretplate, sastavljanje poruka i brisanje nevažećih pretplata, ali ne i isporuku na stvarni uređaj. Nakon većih promjena obavijesti:

1. Na Androidu (Chrome) otvorite stranicu, idite na Obavijesti i uključite ih.
2. U GitHubu otvorite Actions → „Obavijesti (push)” → *Run workflow* sa `slot` i `force = true`. Obavijest treba stići za nekoliko sekundi, a dodir na nju otvara aplikaciju.
3. Ponovite na iPhoneu, ali tek nakon „Dodaj na početni zaslon”.

## Privatnost

- Spremljena događanja čuvaju se u pregledniku (`localStorage`).
- Poslužitelj za push pretplatu sprema samo anonimni endpoint i postavke. Oznake spremljenih događanja šalju se samo dok je uključen podsjetnik.
- Nema kolačića za praćenje ni analitike.

## Licenca

Kod je pod MIT licencom (`LICENSE`). Podaci o događanjima pripadaju organizatorima; aplikacija prenosi samo činjenice i kratak izvadak uz poveznicu na izvor.
