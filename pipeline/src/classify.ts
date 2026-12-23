// Rule-based classification (no paid AI). Every value here is derived from text the source
// actually contains; when the text says nothing, the result is null / "nepoznato".
import type { AgeGroupId, CategoryId, RawEvent, UnconfirmedField } from '../../shared/types';
import { ageGroupsFor } from '../../shared/taxonomy';
import { isValidDate, isValidTime } from '../../shared/dates';
import { fold } from './text';

type Rule = [RegExp, number];

// Patterns run on fold()-ed text: lowercase, no diacritics, đ→dj.
const KIDS_POSITIVE: Rule[] = [
  [/\bdjec\w*|\bdjecj\w*|\bdijete\b|\bdjetet\w*/, 3],
  [/najmladj\w*|malisan\w*|klinc\w*|\bmalci\b|malim[a]? i velikim[a]?/, 3],
  [/\bvrtic\w*|predskol\w*|osnovnoskol\w*|\bucenic\w*|\bucenik\w*|nizi razred\w*/, 2],
  [/obitelj\w*|roditelj\w* (i|s|sa) (djec|dje)|za cijelu obitelj/, 2],
  [/lutk\w*|bajk\w*|pricaonic\w*|price za|slikovnic\w*|crtic\w*|animiran\w*/, 2.5],
  [/igraonic\w*|animator\w*|maskenbal|maskar\w*|grinch\w*|djed bozicnjak|sveti nikola|sv\.? nikola|djed mraz/, 2.5],
  [/\blego\b|robot\w*|programiranj\w*|\bstem\b|eksperiment\w*|mali inzenjer\w*|3d olovk\w*|scratch|micro ?bit/, 2],
  [/radionic\w*/, 1],
  [/kreativn\w*|izrad\w* (ukras|cestitk|vijen|jaslic|kucic)|bojanj\w*|crtanj\w*/, 1],
  [/escape igr\w*|potrag\w* za blagom|kviz za djecu/, 1],
  [/(od|za)\s+\d{1,2}\s*(do|-)\s*\d{1,2}\s*god/, 2],
  [/djecji zbor|djecji vrtic|djecjeg vrtica|djecja predstava/, 2],
  [/film za djecu|kino za djecu|sinkroniz\w*/, 2],
];

const KIDS_NEGATIVE: Rule[] = [
  [/\bdj\b|vinyl|disco|party|\bbar\b|cocktail|koktel|degustacij\w*|vino\b|vina\b|wine|pivo|gastro\w*|bakalar/, -3],
  [/\b18\s*\+|samo za odrasle|za odrasle|umirovljenic\w*|senior\w*|treca zivotna/, -4],
  [/okrugli stol|konferencij\w*|simpozij\w*|tribin\w*|sjednic\w*|predstavljanje knjige|predavanj\w*/, -2],
  [/koncert\w*/, -1],
  [/izlozb\w*/, -1],
  [/srednjoskol\w*|studen\w*|\bmladi\b|mladih|tinejdzer\w*|maturant\w*/, -1],
  [/za roditelje|roditeljstv\w*|psiholosk\w*|savjetovanj\w*/, -1.5],
  [/natjecanj\w* za (natjecanja|drzavno)|pripremna radionica/, -1],
  [/misa\b|sveta misa|liturgij\w*|procesij\w*/, -1.5],
  [/nogometna utakmica|prvenstvo hnl|vaterpolo utakmica/, -1],
];

const TITLE_FOR_KIDS = /\bdjec\w*|\bdjecj\w*|za najmladj\w*|za malisan\w*|za klinc\w*|obiteljsk\w*/;

/** Morning carolling through town is a family tradition, though listings never say it is for children. */
const TITLE_KOLENDA = /\bkolend\w*/;
export const isKolenda = (title: string) => TITLE_KOLENDA.test(fold(title));

export function kidsKeywordScore(text: string): number {
  const t = fold(text);
  let s = 0;
  for (const [re, w] of KIDS_POSITIVE) if (re.test(t)) s += w;
  for (const [re, w] of KIDS_NEGATIVE) if (re.test(t)) s += w;
  return s;
}

const CATEGORY_RULES: [CategoryId, RegExp][] = [
  ['robotika', /robot\w*|programiranj\w*|informati\w*|racunal\w*|\blego\b|scratch|micro ?bit|umjetn\w* inteligencij\w*|\bweb\b|kodiranj\w*|3d (olovk|print)\w*/],
  ['stem', /\bstem\b|znanost\w*|znanstven\w*|eksperiment\w*|inzenjer\w*|fizik\w*|kemij\w*|astronom\w*|prirodoslov\w*|tehnick\w* kultur\w*|brodomaket\w*|brodomodel\w*|arhitektur\w*|matematik\w*/],
  ['kreativno', /kreativn\w*|likovn\w*|slikar\w*|crtanj\w*|bojanj\w*|keramik\w*|glin\w*|izrad\w*|ukras\w*|cestitk\w*|vijen\w*|jaslic\w*|art lab|art studio|rucni rad|medenjak\w*|kolaz\w*/],
  ['sport', /sport\w*|nogomet\w*|kosark\w*|plivanj\w*|vaterpol\w*|atleti\w*|trcanj\w*|\butrk\w*|\brun\b|ples\w*|gimnasti\w*|joga|planinar\w*|biciklizm\w*|tenis\w*|odbojk\w*|rukomet\w*|natjecanj\w*|turnir\w*/],
  ['kazaliste', /kazalist\w*|predstav\w*|lutk\w*|mjuzikl\w*|balet\w*|scensk\w*|orasar/],
  ['kino', /\bkino\b|film\w*|projekcij\w*/],
  ['kultura', /muzej\w*|galerij\w*|izlozb\w*|koncert\w*|zbor\w*|glazb\w*|folklor\w*|klap\w*|kolend\w*|bastin\w*|knjizevn\w*|knjig\w*|citaonic\w*|pricaonic\w*|slikovnic\w*/],
  ['edukacija', /edukacij\w*|edukativn\w*|predavanj\w*|tecaj\w*|ucenj\w*|skol\w* |bonton|emocij\w*|prometn\w*|ekolosk\w*|recikl\w*|knjiznic\w*|citanj\w*/],
  ['obitelj', /obitelj\w*|roditelj\w* i djec\w*|za cijelu obitelj|malim[a]? i velikim[a]?|svi uzrast\w*|sve dobi/],
  ['sezonsko', /advent\w*|bozic\w*|bozicn\w*|blagdan\w*|nova godin\w*|novogodisnj\w*|docek\w*|uskrs\w*|maskenbal\w*|karneval\w*|maskar\w*|halloween|nocna muzej\w*|ljetn\w* (program|skol|kamp)\w*|zimsk\w* (program|skol|kamp)\w*|grinch\w*|sveti nikola|djed bozicnjak|kolend\w*/],
];

export function categorize(text: string): CategoryId[] {
  const t = fold(text);
  const out = CATEGORY_RULES.filter(([, re]) => re.test(t)).map(([id]) => id);
  return out.length ? out : ['ostalo'];
}

/** Explicit ages only. Returns null when the text doesn't state an age. */
export function extractAge(text: string): { min: number | null; max: number | null; allAges: boolean; text: string | null } {
  // keep punctuation ("5.-8. razred", "6-9 god.") but drop case/diacritics
  const t = text.toLowerCase().replace(/đ/g, 'dj').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[–—]/g, '-').replace(/\s+/g, ' ');
  const none = { min: null, max: null, allAges: false, text: null };
  let m =
    /(?:od|za|uzrast\w*|dob\w*|djec\w*)\s*(?:od\s*)?(\d{1,2})\s*(?:\.|god\w*)?\s*(?:do|-)\s*(\d{1,2})\s*(?:god|g\b|\+)/.exec(t) ??
    /\b(\d{1,2})\s*-\s*(\d{1,2})\s*god/.exec(t);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a >= 1 && b <= 18 && a <= b) return { min: a, max: b, allAges: false, text: `${a}–${b} god.` };
  }
  const g = /\b([1-8])\.?\s*(?:-|do)\s*([1-8])\.?\s*razred\w*/.exec(t);
  if (g) {
    const a = Number(g[1]);
    const b = Number(g[2]);
    if (a <= b) return { min: a + 6, max: b + 7, allAges: false, text: `${a}.–${b}. razred OŠ` };
  }
  m = /(?:od|iznad|starij\w* od)\s*(\d{1,2})\s*(?:\.\s*)?(?:god\w*|g\b)(?:\s*(?:pa\s*)?(?:na\s*)?vis\w*|\s*i\s*starij\w*)?/.exec(t) ?? /\b(\d{1,2})\s*\+\s*(?:god|g\b)?/.exec(t);
  if (m) {
    const a = Number(m[1]);
    if (a >= 1 && a <= 16) return { min: a, max: null, allAges: false, text: `${a}+ god.` };
  }
  if (/za sve (uzraste|dobi|generacij)|sve dobne skupine|za cijelu obitelj|malim[a]? i velikim[a]?/.test(fold(text))) {
    return { min: null, max: null, allAges: true, text: 'Sve dobi' };
  }
  return none;
}

export function extractPrice(text: string): { isFree: boolean | null; priceText: string | null } {
  const t = fold(text);
  if (/ulaz (je )?(slobodan|besplatan)|besplatn\w*|bez kotizacij\w*|bez naknad\w*|ne naplacuje|sudjelovanje je besplatno/.test(t)) {
    return { isFree: true, priceText: 'Besplatno' };
  }
  const m = /(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:€|eur(?:a|o)?\b)/i.exec(text) ?? /(?:€|eur)\s*(\d{1,3}(?:[.,]\d{1,2})?)/i.exec(text);
  if (m) {
    const v = Number(m[1].replace(',', '.'));
    if (v > 0) return { isFree: false, priceText: `${m[1].replace('.', ',')} €` };
  }
  return { isFree: null, priceText: null };
}

export function extractRegistration(text: string) {
  const t = fold(text);
  const noReg = /prijave (nisu|ni su) potrebne|bez (prethodne )?prijav\w*|nije potrebna (prethodna )?prijava|ne treba se prijaviti|nema prijav\w*|slobodan ulaz bez prijav/.test(t);
  const required =
    /besplatn\w* prijav\w*|prijav\w* (su )?(dostupn\w*|obavezn\w*|na link\w*|putem|na broj|na e ?mail|na mail|uz ogranicen\w*|se primaju|primamo|zaprimamo|su otvorene|otvorene)|uz (prethodnu |obaveznu )?(prijav\w*|rezervacij\w*)|(obavezn\w*|potrebn\w*|nuzn\w*) (je )?(prethodna )?(prijav\w*|rezervacij\w*|se prijaviti)|rezervacij\w* (na|putem|mjesta)|prijaviti se (na|putem|mailom|e ?mailom|telefonom)|kupi ulaznic\w*|ulaznice:/.test(t);
  const limited = /ogranicen\w* broj|broj mjesta (je )?ogranicen|broj (sudionika|polaznika) (je )?ogranicen|do \d+ (polaznik|sudionik|djec)\w*|maksimalno \d+ (polaznik|sudionik|djec)\w*/.test(t);
  const full = /popunjen\w*|rasprodan\w*|nema (vise )?slobodnih mjesta|prijave su zatvorene/.test(t);
  return { required: noReg ? false : required ? true : null, limited: limited ? true : null, full };
}

export interface Classified {
  kidsScore: number;
  categories: CategoryId[];
  ageMin: number | null;
  ageMax: number | null;
  ageText: string | null;
  ageGroups: AgeGroupId[];
  isFree: boolean | null;
  priceText: string | null;
  registrationRequired: boolean | null;
  limitedSpots: boolean | null;
  registrationFull: boolean;
  unconfirmed: UnconfirmedField[];
  warnings: string[];
}

export function classify(ev: RawEvent, opts: { kidsPrior: number; aggregator?: boolean }): Classified {
  const visible = [ev.title, ev.description ?? '', ev.ageText ?? '', ev.registrationText ?? '', ev.priceText ?? ''].join('\n');
  const ctxText = `${visible}\n${ev.location ?? ''}\n${(ev.sourceCategories ?? []).join(' ')}\n${ev.classifyContext ?? ''}`;
  const warnings: string[] = [];
  const unconfirmed: UnconfirmedField[] = [];

  let kidsScore = kidsKeywordScore(ctxText) + opts.kidsPrior;
  // A title that itself says "for children" outweighs a general calendar's context (e.g. TZ's "Dječji doček Nove godine" listed under concerts).
  if (TITLE_FOR_KIDS.test(fold(ev.title))) kidsScore += 1.5;
  // Title only: a description mentioning kolenda is usually a concert or a restaurant offer.
  if (isKolenda(ev.title)) kidsScore += 3.5;
  // late-evening events are rarely for 5–10 year olds
  if (ev.startTime && ev.startTime >= '20:00') kidsScore -= 1.5;

  const age = extractAge(`${ev.ageText ?? ''}\n${visible}\n${ev.classifyContext ?? ''}`);
  if (age.min != null && age.min >= 13) kidsScore -= 3;

  const price = extractPrice(visible);
  let isFree = ev.isFree ?? price.isFree;
  let priceText = ev.priceText ?? price.priceText;
  if (priceText && /^0([.,]0+)?\s*(€|eur)?$/i.test(priceText.trim())) {
    isFree = true;
    priceText = 'Besplatno';
  }
  if (isFree === true && opts.aggregator && price.isFree !== true) unconfirmed.push('price');

  const reg = extractRegistration(`${visible}\n${ev.registrationText ?? ''}`);

  // Sanity rules: implausible values are shown as unconfirmed rather than as facts.
  if (!isValidDate(ev.startDate)) warnings.push('neispravan datum');
  if (ev.startTime && (!isValidTime(ev.startTime) || ev.startTime < '07:00' || ev.startTime > '23:00')) {
    unconfirmed.push('time');
    warnings.push(`neuobičajeno vrijeme početka ${ev.startTime}`);
  }
  if (ev.timeDisputed) unconfirmed.push('time');
  if (ev.startTime && ev.endTime && (!ev.endDate || ev.endDate === ev.startDate)) {
    const dur = toMin(ev.endTime) - toMin(ev.startTime);
    if (dur < 0 || dur > 10 * 60) {
      unconfirmed.push('time');
      warnings.push(`neuobičajeno trajanje ${ev.startTime}–${ev.endTime}`);
    }
  }

  return {
    kidsScore: Math.round(kidsScore * 10) / 10,
    categories: ev.categories?.length ? ev.categories : categorize(`${ev.title}\n${ev.description ?? ''}\n${(ev.sourceCategories ?? []).join(' ')}`),
    ageMin: age.min,
    ageMax: age.max,
    ageText: ev.ageText ?? age.text,
    ageGroups: ageGroupsFor(age.min, age.max, age.allAges),
    isFree: isFree ?? null,
    priceText: priceText ?? null,
    registrationRequired: reg.required,
    limitedSpots: reg.limited,
    registrationFull: reg.full,
    unconfirmed: [...new Set(unconfirmed)],
    warnings,
  };
}

const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Score thresholds: ≥ PUBLISH → public, ≥ REVIEW → kept but not shown, below → dropped. */
export const PUBLISH_THRESHOLD = 3;
export const REVIEW_THRESHOLD = 1.5;
