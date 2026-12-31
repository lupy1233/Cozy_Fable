import 'reflect-metadata';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UserRole } from '@prisma/client';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { routeHandlers } from '../../test/quoting-routes';
import { BillingController } from '../billing/billing.controller';
import { PaymentsController } from '../billing/payments.controller';
import { CompanyChatController } from '../chat/chat.controller';
import { ClaimsController } from './claims.controller';
import { ClaimLifecycleController } from './lifecycle.controller';
import { CompaniesController } from '../companies/companies.controller';
import { CompanySitePhotosController } from '../company-site-photos/company-site-photos.controller';
import { CompanyDeliveryController } from '../fulfillment/fulfillment.controller';
import { CompanyProjectCaseController } from '../fulfillment/project-cases.controller';
import { MarketplaceController } from '../marketplace/marketplace.controller';
import { PenaltiesController } from '../penalties/penalties.controller';
import { QuotesController } from '../quotes/quotes.controller';
import { QuotingAiController } from '../quoting/ai/quoting-ai.controller';
import { QuotingDocumentsController } from '../quoting/documents/quoting-documents.controller';
import { QuotingEstimateController } from '../quoting/estimate/quoting-estimate.controller';
import { QuotingOnboardingController } from '../quoting/onboarding/quoting-onboarding.controller';
import { QuotingProductionController } from '../quoting/production/quoting-production.controller';
import { QuotingImportController } from '../quoting/quoting-import.controller';
import { QuotingWorkspaceController } from '../quoting/quoting-workspace.controller';
import { QuotingController } from '../quoting/quoting.controller';
import { QuotingSendController } from '../quoting/send/quoting-send.controller';
import { CompanyInspirationController } from '../inspiration/inspiration.controller';
import { CompanyBrandedFormController } from '../branded-forms/branded-forms.controller';

// PL-2 (D-OR-34): fiecare ruta a firmei e clasificata dupa ce poate intoarce din datele
// clientului. O ruta noua (sau un controller nou cu rolul COMPANY_USER) pica testul pana cand
// cineva decide, aici, cum respecta gratia de retragere gratuita.
//  - NO_CLIENT_DATA: nu intoarce date scrise de client sau date de contact (catalog, setari, bani,
//    proiectele de ofertare cu campurile scrise de firma, fisiere ale firmei);
//  - PRE_CLAIM_MASKED: piata (inainte de preluare): textele mascate, fara contacte (D-OR-11);
//  - GRACE_GATED: date ale clientului, ascunse / mascate de isClientDataHiddenInGrace (direct sau
//    prin resolveClaimContextAccess / getClaimContext);
//  - ALWAYS_MASKED: textele libere ale clientului mascate mereu pe calea firmei (DTO-ul ofertei);
//  - AFTER_ACCEPTANCE: exista doar dupa acceptare (cererea decontata = in afara gratiei);
//  - ACTION: actiune care intoarce doar id-uri / stari / chitante fara date ale clientului.
type ClientDataClass = 'NO_CLIENT_DATA' | 'PRE_CLAIM_MASKED' | 'GRACE_GATED' | 'ALWAYS_MASKED' | 'AFTER_ACCEPTANCE' | 'ACTION';

const ROUTES: Record<string, Record<string, ClientDataClass>> = {
  BillingController: {
    wallet: 'NO_CLIENT_DATA', creditHistory: 'ALWAYS_MASKED', subscription: 'NO_CLIENT_DATA', entitlementsForCompany: 'NO_CLIENT_DATA',
    // D-OR-41: soldul de mesaje AI si miscarile lui (cel mult numele unui coleg)
    aiMessagesSummary: 'NO_CLIENT_DATA', aiMessagesHistory: 'NO_CLIENT_DATA',
  },
  PaymentsController: {
    packages: 'NO_CLIENT_DATA', plans: 'NO_CLIENT_DATA', paymentInstructions: 'NO_CLIENT_DATA',
    orders: 'NO_CLIENT_DATA', buyCredits: 'NO_CLIENT_DATA', buyAiMessages: 'NO_CLIENT_DATA', buySubscription: 'NO_CLIENT_DATA', checkout: 'NO_CLIENT_DATA',
    invoice: 'NO_CLIENT_DATA', proforma: 'NO_CLIENT_DATA', markPaid: 'NO_CLIENT_DATA', cancelOrder: 'NO_CLIENT_DATA',
  },
  CompanyChatController: {
    listThreads: 'GRACE_GATED', teamThread: 'NO_CLIENT_DATA', listMessages: 'GRACE_GATED', markRead: 'ACTION',
    send: 'GRACE_GATED', presign: 'ACTION', confirm: 'ACTION',
  },
  ClaimsController: { create: 'ACTION', listMine: 'GRACE_GATED', assign: 'ACTION' },
  ClaimLifecycleController: {
    revealClientData: 'ACTION', requestClarification: 'ACTION', listClarifications: 'GRACE_GATED',
    requestChanges: 'NO_CLIENT_DATA', withdraw: 'ACTION', listWithdrawals: 'ACTION', withdrawPreview: 'ACTION',
  },
  CompaniesController: {
    partners: 'NO_CLIENT_DATA', onboard: 'NO_CLIENT_DATA', getMine: 'NO_CLIENT_DATA', dashboardStats: 'GRACE_GATED', updateProfile: 'NO_CLIENT_DATA',
    addLocation: 'NO_CLIENT_DATA', updateLocation: 'NO_CLIENT_DATA', deleteLocation: 'NO_CLIENT_DATA', addMember: 'NO_CLIENT_DATA',
    changeMemberRole: 'NO_CLIENT_DATA', removeMember: 'NO_CLIENT_DATA', addPortfolioItem: 'NO_CLIENT_DATA',
    deletePortfolioItem: 'NO_CLIENT_DATA', presignPortfolioImage: 'NO_CLIENT_DATA', confirmPortfolioImage: 'NO_CLIENT_DATA',
    setPortfolioImage: 'NO_CLIENT_DATA', updateOfferPermissions: 'NO_CLIENT_DATA', updateQuotingSettings: 'NO_CLIENT_DATA',
  },
  CompanyDeliveryController: { deliver: 'AFTER_ACCEPTANCE', completion: 'AFTER_ACCEPTANCE', setStage: 'AFTER_ACCEPTANCE' },
  CompanyProjectCaseController: { open: 'AFTER_ACCEPTANCE', respond: 'AFTER_ACCEPTANCE' },
  MarketplaceController: { list: 'PRE_CLAIM_MASKED', detail: 'PRE_CLAIM_MASKED' },
  PenaltiesController: { myStatus: 'NO_CLIENT_DATA' },
  QuotesController: {
    create: 'ALWAYS_MASKED', listMine: 'ALWAYS_MASKED', claimContext: 'GRACE_GATED', getOne: 'ALWAYS_MASKED', pdfFor: 'GRACE_GATED',
    revise: 'ALWAYS_MASKED', extra: 'ALWAYS_MASKED', reoffer: 'ALWAYS_MASKED', extend: 'ALWAYS_MASKED', withdraw: 'ALWAYS_MASKED',
    endNegotiation: 'ALWAYS_MASKED', rejectChange: 'ALWAYS_MASKED', invite: 'ALWAYS_MASKED', presignAttachment: 'ACTION',
    confirmAttachment: 'ACTION',
  },
  QuotingAiController: {
    usage: 'NO_CLIENT_DATA', listSketches: 'NO_CLIENT_DATA', presignSketch: 'NO_CLIENT_DATA', confirmSketch: 'NO_CLIENT_DATA',
    deleteSketch: 'NO_CLIENT_DATA', readSketch: 'NO_CLIENT_DATA', proposeFromRequest: 'GRACE_GATED', importProposal: 'NO_CLIENT_DATA',
    chat3dUsage: 'NO_CLIENT_DATA', chat3d: 'NO_CLIENT_DATA',
  },
  QuotingDocumentsController: {
    documentHeader: 'NO_CLIENT_DATA', listDocuments: 'NO_CLIENT_DATA', generateDocument: 'NO_CLIENT_DATA',
    downloadDocument: 'NO_CLIENT_DATA', removeDocument: 'NO_CLIENT_DATA',
  },
  // docs/23: corpurile, gaurile si placile proiectului firmei (numele camerelor si al corpurilor sunt scrise de firma)
  QuotingProductionController: { draftProduction: 'NO_CLIENT_DATA', versionProduction: 'NO_CLIENT_DATA' },
  QuotingOnboardingController: {
    onboardingStatus: 'NO_CLIENT_DATA', useCommonCatalog: 'NO_CLIENT_DATA', presignLogo: 'NO_CLIENT_DATA',
    confirmLogo: 'NO_CLIENT_DATA', removeLogo: 'NO_CLIENT_DATA',
  },
  // createFromStudio: camerele desenate de firma in Studio 3D devin un proiect al ei (nicio cerere de client implicata)
  QuotingImportController: {
    importPreview: 'GRACE_GATED', importPieces: 'GRACE_GATED', createFromStudio: 'NO_CLIENT_DATA', undoImport: 'NO_CLIENT_DATA', requestSources: 'GRACE_GATED',
  },
  QuotingWorkspaceController: { access: 'NO_CLIENT_DATA', engine: 'NO_CLIENT_DATA' },
  QuotingController: Object.fromEntries(
    [
      'resolvedCatalog', 'catalogOverview', 'searchSupplier', 'upsertSelection', 'createItem', 'updateItem', 'archiveItem',
      'setRoleDefault', 'clearRoleDefault', 'recipes', 'upsertRecipe', 'removeRecipe', 'exportCatalog', 'listImports',
      'getImport', 'previewImport', 'applyImport', 'discardImport', 'rules', 'updateRules', 'answerRules', 'templates', 'createTemplate',
      'updateTemplate', 'archiveTemplate', 'listProjects', 'createProject', 'getProject', 'updateProject', 'removeProject',
      'calculate', 'estimate', 'listVersions', 'freeze', 'getVersion', 'exportProject', 'usage',
    ].map((n) => [n, 'NO_CLIENT_DATA' as ClientDataClass]),
  ),
  QuotingSendController: { sendOptions: 'GRACE_GATED', send: 'GRACE_GATED' },
  // OR-8a: preturile si orele socotite din raspunsurile cererii preluate, fara textele sau datele de contact ale clientului
  QuotingEstimateController: { estimate: 'NO_CLIENT_DATA' },
  // D-E15-3: pozele de pe site-ul firmei
  CompanySitePhotosController: { get: 'NO_CLIENT_DATA', withdraw: 'NO_CLIENT_DATA', save: 'NO_CLIENT_DATA', search: 'NO_CLIENT_DATA', add: 'NO_CLIENT_DATA', dismiss: 'NO_CLIENT_DATA' },
  // PL-3: pozele din portofoliul firmei si formularul cu brandul ei — date scrise de firma
  CompanyInspirationController: { list: 'NO_CLIENT_DATA', submit: 'NO_CLIENT_DATA', update: 'NO_CLIENT_DATA', withdraw: 'NO_CLIENT_DATA' },
  CompanyBrandedFormController: { get: 'NO_CLIENT_DATA', update: 'NO_CLIENT_DATA', presignLogo: 'NO_CLIENT_DATA', confirmLogo: 'NO_CLIENT_DATA', removeLogo: 'NO_CLIENT_DATA' },
};

const CONTROLLERS: { prototype: object; name: string }[] = [
  BillingController, PaymentsController, CompanyChatController, ClaimsController, ClaimLifecycleController,
  CompaniesController, CompanyDeliveryController, CompanyProjectCaseController, MarketplaceController, PenaltiesController,
  QuotesController, QuotingAiController, QuotingDocumentsController, QuotingProductionController, QuotingOnboardingController, QuotingImportController,
  QuotingWorkspaceController, QuotingController, QuotingSendController, QuotingEstimateController, CompanySitePhotosController, CompanyInspirationController, CompanyBrandedFormController,
];

const rolesOf = (target: object): UserRole[] => (Reflect.getMetadata(ROLES_KEY, target) as UserRole[] | undefined) ?? [];

describe('rutele firmei si datele clientului in gratie (PL-2, D-OR-34)', () => {
  it('lista cuprinde toate controllerele cu rolul firmei pe clasa', () => {
    const modules = join(__dirname, '..');
    const files = (readdirSync(modules, { recursive: true }) as string[]).filter((f) => f.endsWith('.controller.ts'));
    // decoratorul de pe clasa (la inceput de rand), apoi prima clasa de dupa el
    const found = files.flatMap((f) => [...readFileSync(join(modules, f), 'utf8').matchAll(/^@Roles\(UserRole\.COMPANY_USER\)[\s\S]*?^export class (\w+)/gm)].map((m) => m[1]));
    expect(found.sort()).toEqual(CONTROLLERS.map((c) => c.name).sort());
  });

  it('fiecare controller din lista e al firmei (COMPANY_USER) si fiecare are un rand in tabel', () => {
    for (const c of CONTROLLERS) expect([c.name, rolesOf(c)]).toEqual([c.name, [UserRole.COMPANY_USER]]);
    expect(CONTROLLERS.map((c) => c.name).sort()).toEqual(Object.keys(ROUTES).sort());
  });

  it('fiecare ruta e clasificata si fiecare rand din tabel e o ruta', () => {
    for (const c of CONTROLLERS) {
      expect([c.name, [...routeHandlers(c)].sort()]).toEqual([c.name, Object.keys(ROUTES[c.name]).sort()]);
    }
  });

  it('niciun handler nu are alt rol pe metoda (rutele firmei raman ale firmei)', () => {
    for (const c of CONTROLLERS) {
      const proto = c.prototype as Record<string, object>;
      for (const name of routeHandlers(c)) {
        const roles = rolesOf(proto[name]);
        expect([c.name, name, roles.length === 0 || roles.includes(UserRole.COMPANY_USER)]).toEqual([c.name, name, true]);
      }
    }
  });
});
