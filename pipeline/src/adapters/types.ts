import type { RawEvent } from '../../../shared/types';
import type { FetchOpts } from '../http';

export interface AdapterContext {
  text(url: string, opts?: FetchOpts): Promise<string>;
  json<T = unknown>(url: string, opts?: FetchOpts): Promise<T>;
  /** today in Europe/Zagreb, YYYY-MM-DD */
  today: string;
  log(msg: string): void;
}

export interface AdapterResult {
  events: RawEvent[];
  /**
   * Date range the source listing fully covers in this run. Items from this source inside
   * the range that are no longer listed are flagged as "removed from source".
   */
  coverage?: { from: string; to: string };
}

export interface Adapter {
  id: string;
  name: string;
  homepage: string;
  kind: 'api' | 'html' | 'jsonld';
  /** Higher wins when sources disagree. 3 = organizer's own site, 2 = official city/tourist board, 1 = aggregator. */
  priority: 1 | 2 | 3;
  /** Prior for "is this a kids event" (added to the keyword score). */
  kidsPrior: number;
  /** Aggregators are corroboration, not truth (e.g. their "free" is not trusted). */
  aggregator?: boolean;
  /** Seasonal sources may legitimately return nothing outside their season. */
  seasonal?: boolean;
  run(ctx: AdapterContext): Promise<AdapterResult>;
}
