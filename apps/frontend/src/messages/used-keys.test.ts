import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import en from './en.json';
import ro from './ro.json';

/* Fiecare text cerut de pagini cu numele lui intreg (`t('cart.title')`, `t.rich(...)`, `t(piesa ? 'a' : 'b')`) exista in ambele limbi:
   o cheie uitata se vede altfel abia pe ecran, ca nume brut. Cheile compuse (`t(`stadiu.${x}`)`) au testele zonei lor. */
const SRC = join(process.cwd(), 'src');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f) && !/\.(test|spec|d)\.tsx?$/.test(f)).map((f) => join(SRC, f));

/** textele pe care le poate da o expresie; `null` = nu se poate citi din cod */
function literals(e: ts.Expression | undefined): (string | null)[] {
  if (!e) return [];
  if (ts.isStringLiteralLike(e)) return [e.text];
  if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e)) return literals(e.expression);
  if (ts.isConditionalExpression(e)) return [...literals(e.whenTrue), ...literals(e.whenFalse)];
  if (ts.isBinaryExpression(e) && (e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken || e.operatorToken.kind === ts.SyntaxKind.BarBarToken)) return [...literals(e.left), ...literals(e.right)];
  return [null];
}
/** `useTranslations('Quotes')`, `await getTranslations({ locale, namespace: 'Quotes' })` → grupul de texte, altfel `undefined` */
function groupOf(e: ts.Expression | undefined): (string | null)[] | undefined {
  if (e && ts.isAwaitExpression(e)) return groupOf(e.expression);
  if (!e || !ts.isCallExpression(e) || !ts.isIdentifier(e.expression) || !/^(useTranslations|getTranslations)$/.test(e.expression.text)) return undefined;
  const [first] = e.arguments;
  if (!first) return [''];
  if (!ts.isObjectLiteralExpression(first)) return literals(first);
  const named = first.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === 'namespace');
  return named ? literals(named.initializer) : [''];
}
const scopeOf = (n: ts.Node): ts.Node => { let s = n.parent; while (!ts.isBlock(s) && !ts.isSourceFile(s)) s = s.parent; return s; };

function askedIn(file: string): { key: string; line: number }[] {
  const source = readFileSync(file, 'utf8');
  if (!source.includes('Translations')) return [];
  const root = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const groups: { name: string; scope: ts.Node; group: (string | null)[] }[] = [], out: { key: string; line: number }[] = [];
  const add = (name: ts.BindingName, from: ts.Expression | undefined, at: ts.Node) => { const group = groupOf(from); if (group && ts.isIdentifier(name)) groups.push({ name: name.text, scope: scopeOf(at), group }); };
  const declared = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n)) {
      add(n.name, n.initializer, n);
      /* const [t, tn] = await Promise.all([getTranslations('A'), getTranslations('B')]) */
      const call = n.initializer && ts.isAwaitExpression(n.initializer) ? n.initializer.expression : undefined, list = call && ts.isCallExpression(call) ? call.arguments[0] : undefined;
      if (ts.isArrayBindingPattern(n.name) && list && ts.isArrayLiteralExpression(list)) n.name.elements.forEach((el, i) => { if (ts.isBindingElement(el)) add(el.name, list.elements[i], n); });
    }
    ts.forEachChild(n, declared);
  };
  const asked = (n: ts.Node): void => {
    if (ts.isCallExpression(n)) {
      const f = n.expression, name = ts.isIdentifier(f) ? f.text : ts.isPropertyAccessExpression(f) && ts.isIdentifier(f.expression) && /^(rich|raw|markup)$/.test(f.name.text) ? f.expression.text : null;
      if (name) {
        let scope: ts.Node | undefined = n, found: (typeof groups)[number] | undefined;
        while (scope && !found) { const here: ts.Node = scope; found = groups.filter((g) => g.name === name && g.scope === here).pop(); scope = scope.parent; }
        const line = root.getLineAndCharacterOfPosition(n.getStart()).line + 1;
        for (const group of found?.group ?? []) for (const key of literals(n.arguments[0])) if (group !== null && key !== null) out.push({ key: group ? `${group}.${key}` : key, line });
      }
    }
    ts.forEachChild(n, asked);
  };
  declared(root);
  asked(root);
  return out;
}
const lookup = (messages: unknown, key: string): unknown => key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), messages);

describe('textele cerute de pagini', () => {
  it('exista toate, in romana si in engleza', () => {
    const asked = files.flatMap((f) => askedIn(f).map((a) => ({ ...a, file: relative(SRC, f).replace(/\\/g, '/') })));
    /* cititorul chiar gaseste cheile, nu trece pentru ca nu vede nimic */
    expect(asked.length).toBeGreaterThan(5_000);
    const missing = asked.flatMap(({ key, file, line }) => Object.entries({ ro, en }).filter(([, m]) => lookup(m, key) === undefined).map(([locale]) => `${locale} ${key} (${file}:${line})`));
    expect(missing).toEqual([]);
  }, 60_000);
});
