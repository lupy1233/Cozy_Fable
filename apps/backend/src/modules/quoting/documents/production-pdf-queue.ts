import { EngineBusyError } from '../engine/engine-pool';

/* docs/23 — PDF-urile de productie pot avea sute de pagini (minute in Chrome). Se fac pe rand, unul odata pe server si in
   Chrome-ul lor: un document greu sau ratat nu tine pe loc si nu strica ofertele celorlalte firme.
   O firma are cel mult `perKeyMax` documente (in lucru si la rand), randul are cel mult `waitingMax`, iar cine asteapta
   peste `waitMs` primeste acelasi raspuns ca la calcule (EngineBusyError → 503, se poate reincerca). */
export interface PdfQueueOptions {
  waitingMax: number;
  perKeyMax: number;
  waitMs: number;
}
export const PRODUCTION_PDF_QUEUE: PdfQueueOptions = { waitingMax: 8, perKeyMax: 2, waitMs: 120_000 };

export class PdfQueue {
  private active: string | null = null;
  private readonly waiting: { key: string; go: () => void }[] = [];

  constructor(private readonly options: PdfQueueOptions = PRODUCTION_PDF_QUEUE) {}

  get idle(): boolean {
    return this.active === null && !this.waiting.length;
  }

  async run<T>(key: string, job: () => Promise<T>): Promise<T> {
    const own = (this.active === key ? 1 : 0) + this.waiting.filter((w) => w.key === key).length;
    if (own >= this.options.perKeyMax) throw new EngineBusyError('KEY_LIMIT');
    if (this.active === null) this.active = key;
    else await this.turn(key);
    try {
      return await job();
    } finally {
      // locul trece pe data la urmatorul (nu cand ii vine randul la executie), ca o cerere noua sa nu intre in fata lui
      const next = this.waiting.shift();
      this.active = next?.key ?? null;
      next?.go();
    }
  }

  private turn(key: string): Promise<void> {
    if (this.waiting.length >= this.options.waitingMax) throw new EngineBusyError('QUEUE_FULL');
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.splice(this.waiting.indexOf(entry), 1);
        reject(new EngineBusyError('WAITED_TOO_LONG'));
      }, this.options.waitMs);
      const entry = { key, go: () => { clearTimeout(timer); resolve(); } };
      this.waiting.push(entry);
    });
  }
}
