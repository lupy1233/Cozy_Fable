import type { BillingOrderType } from '@prisma/client';

// D-OR-41: comenzile au trei feluri. Ce tine de fel (textul facturii, e-mailurile, descrierea platii) se alege dintr-un Record pe
// TOATE valorile enumului: un fel nou fara randul lui nu trece de typecheck, in loc sa iasa pe factura drept „Abonament”.
export const byOrderType = <T>(orderType: BillingOrderType, choices: Record<BillingOrderType, T>): T => choices[orderType];

// Cum se numeste comanda in e-mailuri: `ro` = „Plata pentru …”, `roPlain` = nearticulat, intre paranteze; `gives*` = ce se
// activeaza dupa incasare.
export const ORDER_NOUNS: Record<BillingOrderType, { ro: string; roPlain: string; en: string; givesRo: string; givesEn: string }> = {
  SUBSCRIPTION: { ro: 'abonament', roPlain: 'abonament', en: 'subscription', givesRo: 'abonamentul', givesEn: 'the subscription' },
  CREDIT_PACKAGE: { ro: 'pachetul de credite', roPlain: 'pachet de credite', en: 'credit package', givesRo: 'creditele', givesEn: 'the credits' },
  AI_MESSAGE_PACKAGE: { ro: 'pachetul de mesaje AI', roPlain: 'pachet de mesaje AI', en: 'AI message pack', givesRo: 'mesajele AI', givesEn: 'the AI messages' },
};

/** felul comenzii dintr-un payload de eveniment (text); un payload vechi sau stricat = pachet de credite, ca pana acum */
export const orderNouns = (orderType: unknown) =>
  typeof orderType === 'string' && Object.prototype.hasOwnProperty.call(ORDER_NOUNS, orderType) ? ORDER_NOUNS[orderType as BillingOrderType] : ORDER_NOUNS.CREDIT_PACKAGE;
