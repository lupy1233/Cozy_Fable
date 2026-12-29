/* „Vezi in camera ta” — munca in felii scurte: fisierul pentru telefon se face pe firul paginii, cat omul roteste corpul.
   Fiecare pas greu e un generator care spune unde se poate opri; intre felii pagina raspunde la deget. */

const SLICE_MS = 6;

/** face toata treaba, cu pauze; se opreste (cu eroare) cand `signal` e anulat */
export async function inSlices<T>(work: Generator<unknown, T>, signal?: AbortSignal, slice = SLICE_MS): Promise<T> {
  for (;;) {
    signal?.throwIfAborted();
    const until = performance.now() + slice;
    do {
      const step = work.next();
      if (step.done) return step.value;
    } while (performance.now() < until);
    await new Promise((go) => { setTimeout(go, 0); });
  }
}

/** aceeasi treaba, dintr-o bucata (teste, scripturi) */
export function atOnce<T>(work: Generator<unknown, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}
