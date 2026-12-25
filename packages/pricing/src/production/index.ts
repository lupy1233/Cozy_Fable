/* Productie (docs/23): modelul 3D exact, gaurirea, debitarea si fisierele. Un singur loc de export, folosit de index.ts. */
export * from './types';
export * from './geometry';
export * from './rules';
export * from './programs';
export { assembleCabinet, type AssemblyOptions } from './assembly';
export { arrangeStandard, type Arrangement } from './arrangement';
export { buildCabinet, buildProduction, cabinetExtras, hingeRule, opsSignature, productionFingerprint, productionResult, type CabinetBuild } from './model';
export { DEFAULT_CUT_SETTINGS, optimizeCutting } from './optimizer';
