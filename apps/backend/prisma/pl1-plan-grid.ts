// PL-1 (D-OR-30) — aducerea functiilor planurilor SILVER / GOLD / PLATINUM la grila noua, pe o baza EXISTENTA
// (productia). Seed-ul scrie grila doar pe o baza noua; aici:
//  - functiile fiecarui plan (QUOTING_TOOL, AI_SKETCH_READS, AI_3D_CHAT, PORTFOLIO_INSPIRATION, BRANDED_REQUEST_FORM,
//    MARKETPLACE_ACCESS) devin cele din grila;
//  - numele Silver / Gold / Platinum se pun doar unde lipsesc;
//  - preturile si creditele NU se ating (le pune PO din Admin → Setari → Planuri, cu jurnal de audit).
// Idempotent: o a doua rulare nu mai schimba nimic. Fara argument = doar lista schimbarilor; `--apply` = le scrie,
// intr-o singura tranzactie, cu un rand in jurnalul de audit (PLAN_GRID_ALIGNED).
// Rulare (de PO, o singura data), cu DATABASE_URL-ul bazei tinta in mediu (fara el, Prisma ia apps/backend/.env, adica
// baza locala): pnpm -F backend exec tsx prisma/pl1-plan-grid.ts [--apply]
import { PrismaClient } from '@prisma/client';
import { alignPlanGridFeatures } from '../src/modules/billing/plan-grid';

const prisma = new PrismaClient();

async function main() {
  const apply = process.argv.includes('--apply');
  // ca PO sa vada pe ce baza ruleaza, inainte de orice: doar serverul si numele bazei (fara utilizator / parola)
  try {
    const target = new URL(process.env.DATABASE_URL ?? '');
    console.log(`Baza tinta: ${target.hostname}${target.port ? `:${target.port}` : ''}${target.pathname} (${apply ? 'SCRIE' : 'doar lista'})`);
  } catch {
    console.log(`Baza tinta: necunoscuta (DATABASE_URL lipsa sau invalid) (${apply ? 'SCRIE' : 'doar lista'})`);
  }
  const result = await prisma.$transaction(async (tx) => {
    const r = await alignPlanGridFeatures(tx, { apply });
    if (apply && r.changes.length) {
      await tx.auditLog.create({
        data: { action: 'PLAN_GRID_ALIGNED', role: 'SYSTEM', entityType: 'subscription_plan', after: { changes: r.changes } as never },
      });
    }
    return r;
    // cateva zeci de interogari pe o retea lenta (proxy Railway): limita implicita de 5 s ar fi prea stransa
  }, { timeout: 60_000, maxWait: 10_000 });
  for (const c of result.changes) console.log(`${c.code} ${c.field}: ${JSON.stringify(c.from)} -> ${JSON.stringify(c.to)}`);
  if (result.missingPlans.length) console.log(`Planuri lipsa (sarite): ${result.missingPlans.join(', ')}`);
  console.log(
    result.changes.length === 0
      ? 'Nimic de schimbat: functiile sunt deja ca in grila.'
      : apply
        ? `Scrise: ${result.changes.length} schimbari.`
        : `De scris: ${result.changes.length} schimbari. Ruleaza din nou cu --apply.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
