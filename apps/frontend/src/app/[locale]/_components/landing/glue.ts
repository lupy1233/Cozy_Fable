// Niciun cuvant scurt singur la capat de rand: „o”, „și”, „ce” se lipesc de cuvantul urmator cu un spatiu care nu se rupe.
// Se aplica la afisare, nu in fisierele de texte: glosarul, cautarea si datele structurate lucreaza cu spatii obisnuite.
const SHORT = new Set(
  'a al an and at by ca ce cu de din e ea in îl în is it la le noi nu o of on or pe sau să se și te the to un we'.split(' '),
);

export function glue(text: string): string {
  let previous = '';
  return text
    .split(' ')
    .map((word, i) => {
      const space = i === 0 ? '' : SHORT.has(previous) ? '\u00a0' : ' ';
      previous = word.toLowerCase();
      return space + word;
    })
    .join('');
}
