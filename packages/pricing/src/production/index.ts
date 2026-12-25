/* Productie (docs/23): modelul 3D exact, gaurirea, debitarea si fisierele. Un singur loc de export, folosit de index.ts. */
export * from './types';
export * from './geometry';
export * from './rules';
export * from './programs';
export { assembleCabinet, type AssemblyOptions } from './assembly';
export { ARRANGEMENT_VERSION, arrangeStandard, type Arrangement } from './arrangement';
export { cabinetExtras } from './engine-result';
export { buildCabinet, buildProduction, hingeRule, opsSignature, productionFingerprint, productionResult, type CabinetBuild } from './model';
export { DEFAULT_CUT_SETTINGS, optimizeCutting, optimizeMaterial } from './optimizer';
export { blockedParts } from './validate';
export { cutSheetSvg, type CutDrawingOptions } from './export/cut-drawing';
export { productionLabelsHtml, productionSheetsHtml, type ProductionDocumentInfo } from './export/documents';
/* fisierele pentru masini, liste, 3D si desene; numele sunt scrise unul cate unul, fisierele au ajutoare cu nume comune */
export { CNC_FORMATS, cncFile, placementText, programProblems, type CncFile, type CncFormatId, type CncMeta, type CncOptions } from './export/cnc';
export { CUT_FORMATS, cutFile, cutFileName, cutLines, type CutFileRequest, type CutFormat, type CutFormatId, type CutListLine, type SizeBasis } from './export/cut-files';
export { DEFAULT_CUTTER_MM, routerFiles, type RouterFile, type RouterOptions, type RouterResult } from './export/sheet-dxf';
export { safeFileName, zipFiles, type ZipFile, type ZipOptions } from './export/zip';
export { stepForCabinet, stepForPart, stepForProject, stepNotes, type StepNote, type StepOptions } from './export/step';
export {
  edgeWords, faceUpLabel, HOLE_FACE_LABELS, HOLE_PURPOSE_LABELS, holeCoordinates, holeTable, mirrorPairOf, partDrawingSvg, type DrawingOptions, type HoleRow, type HoleTableFace,
} from './export/drawing';
export { DRAWING_TEXTS, type DrawingLocale } from './export/drawing-texts';
export { ASSEMBLY_NOTES, ASSEMBLY_STEP_KINDS, ASSEMBLY_TITLES, assemblySteps, type AssemblyBoard, type AssemblyNote, type AssemblyStep, type AssemblyStepKind, type AssemblyTitle } from './steps';
export { cabinetFrontSvg, cabinetIsometricSvg, type FrontViewOptions, type IsometricOptions } from './export/isometric';
