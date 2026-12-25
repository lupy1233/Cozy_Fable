/* Productie (docs/23): modelul 3D exact, gaurirea, debitarea si fisierele. Un singur loc de export, folosit de index.ts. */
export * from './types';
export * from './geometry';
export * from './rules';
export * from './programs';
export { assembleCabinet, type AssemblyOptions } from './assembly';
export { arrangeStandard, type Arrangement } from './arrangement';
export { buildCabinet, buildProduction, cabinetExtras, hingeRule, opsSignature, productionFingerprint, productionResult, type CabinetBuild } from './model';
export { DEFAULT_CUT_SETTINGS, optimizeCutting, optimizeMaterial } from './optimizer';
export { cutSheetSvg, type CutDrawingOptions } from './export/cut-drawing';
export { productionLabelsHtml, productionSheetsHtml, type ProductionDocumentInfo } from './export/documents';
/* fisierele pentru masini, liste, 3D si desene; numele sunt scrise unul cate unul, fisierele au ajutoare cu nume comune */
export { CNC_FORMATS, cncFile, placementText, programProblems, type CncFile, type CncFormatId, type CncMeta, type CncOptions } from './export/cnc';
export { CUT_FORMATS, cutFile, cutFileName, cutLines, type CutFileRequest, type CutFormat, type CutFormatId, type CutListLine, type SizeBasis } from './export/cut-files';
export { safeFileName, zipFiles, type ZipFile, type ZipOptions } from './export/zip';
export { stepForCabinet, stepForPart, stepForProject, stepNotes, type StepNote, type StepOptions } from './export/step';
export {
  HOLE_FACE_LABELS, HOLE_PURPOSE_LABELS, holeCoordinates, holeTable, mirrorPairOf, partDrawingSvg, type DrawingOptions, type HoleRow, type HoleTableFace,
} from './export/drawing';
export { cabinetFrontSvg, cabinetIsometricSvg, type FrontViewOptions, type IsometricOptions } from './export/isometric';
