export interface MessageTree {
  [key: string]: string | MessageTree;
}

/**
 * Doar grupurile cerute dintr-un fisier de texte. Un grup poate fi si adanc: 'Legal.footer' ia numai textele notei de
 * subsol, nu si Termenii. Fisierul primit ramane neatins.
 */
export function pickMessages(messages: MessageTree, groups: readonly string[]): MessageTree {
  const out: MessageTree = {};
  const wanted = groups.filter((g) => !groups.some((o) => o !== g && g.startsWith(`${o}.`)));
  for (const group of wanted) {
    const path = group.split('.');
    let found: string | MessageTree | undefined = messages;
    for (const key of path) found = typeof found === 'object' ? found[key] : undefined;
    if (found === undefined) continue;
    let into = out;
    for (const key of path.slice(0, -1)) {
      const next = into[key];
      const branch: MessageTree = typeof next === 'object' ? next : {};
      into[key] = branch;
      into = branch;
    }
    into[path[path.length - 1] ?? group] = found;
  }
  return out;
}
