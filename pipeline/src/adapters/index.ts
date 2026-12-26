import type { Adapter } from './types';
import { cdmo } from './cdmo';
import { dkd } from './dkd';
import { tz } from './tz';
import { advent } from './advent';
import { radionice } from './radionice';
import { ztk } from './ztk';
import { kino } from './kino';
import { kmd } from './kmd';
import { konavle } from './konavle';
import { zupa } from './zupa';
import { dlji } from './dlji';
import { cinestar } from './cinestar';
import { najave } from './najave';

/** Order matters only for logs; priority decides conflicts. */
export const ADAPTERS: Adapter[] = [cdmo, ztk, dkd, advent, kino, cinestar, kmd, dlji, tz, konavle, zupa, najave, radionice];
