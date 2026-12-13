import type { PrismaService } from '../../infra/prisma/prisma.service';

// e1-1 / PL-2 (D-OR-34): persoana de contact a firmei pe o preluare, aratata clientului.
// Ordinea: persoana atribuita → cel care a preluat → proprietarul firmei; primul cont activ
// (nesters, neblocat, neanonimizat) care e inca membru al firmei. Folosita de "Ce urmeaza"
// (dupa acceptare) si de cardul "Cine vede cererea" (din momentul in care firma vede datele
// clientului: finalul gratiei sau "Vezi datele acum").
export interface CompanyContactPerson {
  name: string;
  email: string;
  phone: string | null;
}

type ContactUser = { name: string; email: string; phone: string | null; deletedAt: Date | null; blockedAt: Date | null; anonymizedAt: Date | null };
function isActiveUser(u: ContactUser | null | undefined): u is ContactUser {
  return !!u && !u.deletedAt && !u.blockedAt && !u.anonymizedAt;
}

export async function resolveCompanyContactPerson(
  prisma: Pick<PrismaService, 'companyMember'>,
  companyId: string,
  assignedToUserId: string | null,
  claimedByUserId: string,
): Promise<CompanyContactPerson | null> {
  const userSelect = { name: true, email: true, phone: true, deletedAt: true, blockedAt: true, anonymizedAt: true } as const;
  const candidates = [assignedToUserId, claimedByUserId].filter((id): id is string => !!id);
  const members = candidates.length
    ? await prisma.companyMember.findMany({
        where: { companyId, userId: { in: candidates } },
        select: { userId: true, user: { select: userSelect } },
      })
    : [];
  for (const id of candidates) {
    const user = members.find((m) => m.userId === id)?.user;
    if (isActiveUser(user)) return { name: user.name, email: user.email, phone: user.phone || null };
  }
  const owners = await prisma.companyMember.findMany({
    where: { companyId, role: 'OWNER' },
    orderBy: { createdAt: 'asc' },
    select: { user: { select: userSelect } },
  });
  const owner = owners.map((o) => o.user).find(isActiveUser);
  return owner ? { name: owner.name, email: owner.email, phone: owner.phone || null } : null;
}
