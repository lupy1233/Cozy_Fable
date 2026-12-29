// d5 (revizie m3 / m4): "Continua" din fila "Ciorne" deschide formularul pe ciorna aleasa.
// Intrebarea despre ciorna din acest browser s-a pus deja in lista (o singura intrebare), deci
// formularul sare peste dialogul "Continui sau incepi din nou?" o data, la sosire.
const CONTINUE_FLAG_KEY = 'mm_draft_continue';
// browserul care nu lasa nimic salvat: semnul ramane in memoria paginii, de unde se deschide formularul
let kept = false;

export function markDraftContinue(): void {
  try {
    sessionStorage.setItem(CONTINUE_FLAG_KEY, '1');
  } catch {
    kept = true;
  }
}

// Citeste si sterge semnul (o singura folosire).
export function takeDraftContinue(): boolean {
  const own = kept;
  kept = false;
  try {
    const set = sessionStorage.getItem(CONTINUE_FLAG_KEY) === '1';
    sessionStorage.removeItem(CONTINUE_FLAG_KEY);
    return set || own;
  } catch {
    return own;
  }
}
