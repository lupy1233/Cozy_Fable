// Drumul de la „Da, accept oferta” la pagina comenzii. Fereastra de acceptare si pagina noua nu se vad niciodata in
// acelasi timp (cererea isi schimba starea, deci pagina ofertelor dispare cu tot cu fereastra), asa ca semnul trece prin
// modulul acesta: comanda il citeste o singura data, chiar la venire. O vizita de mai tarziu, o reincarcare sau schimbarea
// limbii nu il mai gasesc. Fara memoria browserului.
const FRESH_MS = 60_000;

let mark: { requestId: string; company: string; at: number } | null = null;

/** clientul tocmai accepta oferta firmei; numele ei e titlul comenzii inca din prima clipa, inainte de datele proaspete */
export function markOrderArrival(requestId: string, company: string): void {
  mark = { requestId, company, at: Date.now() };
}

export function clearOrderArrival(): void {
  mark = null;
}

/** tocmai a acceptat? firma aleasa, altfel null. Doar citeste: semnul se sterge cu clearOrderArrival, dupa ce pagina a aparut */
export function orderArrival(requestId: string): string | null {
  return mark !== null && mark.requestId === requestId && Date.now() - mark.at < FRESH_MS ? mark.company : null;
}
