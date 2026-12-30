/* Productie (docs/23): modelul 3D exact, gaurirea, debitarea si fisierele. Un singur loc de export, folosit de index.ts. */
export * from './types';
export * from './geometry';
export * from './rules';
export * from './programs';
/* regulile listei si ale masinii, si intrebarile din care se scriu (docs/23 §11) */
export * from './export-rules';
export * from './questions';
export { assembleCabinet, type AssemblyOptions } from './assembly';
export { shelfFrontCover } from './hardware';
export { ARRANGEMENT_VERSION, arrangeStandard, frontGap, type Arrangement } from './arrangement';
export { cabinetExtras } from './engine-result';
export { buildCabinet, buildProduction, hingeRule, opsSignature, productionFingerprint, productionResult, type CabinetBuild } from './model';
export { DEFAULT_CUT_SETTINGS, optimizeCutting, optimizeMaterial } from './optimizer';
export { sawOrder, sawSteps, type SawBoard, type SawOff, type SawRect, type SawStep } from './saw-steps';
export { edgeJobs, edgePicture, edgeSides, edgeTotals, type EdgeJob, type EdgePicture, type EdgeRow, type EdgeSide, type EdgeTotal } from './edge-jobs';
export { hardwarePlaces, type HardwarePlace, type PlacedHardware } from './hardware-places';
export type { RunnerMount, RunnerReason } from './drawer-runner';
export { hardwareTotals, looseFittings, orderList, runnersApart, type OrderBand, type OrderFitting, type OrderHardware, type OrderList, type OrderOtherSizes, type OrderReady, type OrderSheets } from './order-list';
export { blockedParts, holeOfName } from './validate';
export { cutSheetSvg, type CutDrawingOptions } from './export/cut-drawing';
export { placeOfRow, placeTexts, type PlaceText } from './export/place-texts';
export { LABELS_PER_PAGE, PRODUCTION_SECTIONS, productionLabelsHtml, productionSheetsHtml, type LabelOptions, type ProductionDocumentInfo, type ProductionDocumentOptions, type ProductionSection } from './export/documents';
export { LABEL_ORDERS, labelSequence, type LabelOrder, type LabelPlace } from './label-order';
/* fisierele pentru masini, liste, 3D si desene; numele sunt scrise unul cate unul, fisierele au ajutoare cu nume comune */
export { CNC_FORMATS, cncFile, formatStops, machineStops, placementText, programBarcode, programFileName, programProblems, PROGRAM_STOPS, sizeStop, type CncFile, type CncFormatId, type CncMeta, type CncOptions, type ProgramStop, type ProgramStopCode } from './export/cnc';
export { CUT_FORMATS, CUT_SIZE_ISSUE_CODES, cutFile, cutFileName, cutLines, NICHE_CHECK, nicheSize, type CutFileRequest, type CutFormat, type CutFormatId, type CutListLine, type SizeBasis } from './export/cut-files';
export { cutFormatsFor, isSheet14, sheet14, sheet14Csv, sheet14FileName, sheet14Xls, SHEET14_FORMATS, SHEET14_NOTES, textureCode, type Sheet14, type Sheet14Note, type Sheet14Options, type Sheet14Row, type Sheet14Texture, type SheetFormat, type SheetFormatId } from './export/list14';
export { DEFAULT_CUTTER_MM, routerFiles, type RouterFile, type RouterOptions, type RouterResult } from './export/sheet-dxf';
export { safeFileName, zipFiles, type ZipFile, type ZipOptions } from './export/zip';
export { stepForCabinet, stepForPart, stepForProject, stepNotes, type StepNote, type StepOptions } from './export/step';
export {
  edgeWords, faceUpLabel, HOLE_FACE_LABELS, HOLE_PURPOSE_LABELS, holeCoordinates, holeTable, mirrorPairOf, partDrawingSvg, type DrawingOptions, type HoleRow, type HoleTableFace,
} from './export/drawing';
export { DRAWING_TEXTS, isCupDowel, isOwn, type DrawingLocale } from './export/drawing-texts';
export { holeLines, holeRuns, type HoleLine, type HoleRun } from './hole-lines';
export {
  bandWords, drillBits, GENERAL_WORK_NOTES, isGeneralNote, programWork, tableSides, WORK_NOTES, workSteps, type BandWork, type DrillBit, type GeneralWorkNote, type HeadFace, type WorkNote, type WorkNoteKind, type WorkStep,
} from './work';
export {
  bandShort, bandText, cutText, drillBitWords, toldNotes, workCoordinates, workNote, workNotes, workPlaces, workTitle, type DrillBitWords, type ToldNote, type WorkVoice,
} from './export/work-texts';
export {
  ASSEMBLY_NOTE_ORDER, ASSEMBLY_NOTES, ASSEMBLY_NOTES_MAX, ASSEMBLY_STEP_KINDS, ASSEMBLY_TITLES, assemblySteps, fixedToWall, heaviestNotes, TALL_MM,
  type AssemblyBoard, type AssemblyJoin, type AssemblyNote, type AssemblyStep, type AssemblyStepKind, type AssemblyTitle,
} from './steps';
export { cabinetFrontSvg, cabinetIsometricSvg, type FrontViewOptions, type IsometricOptions } from './export/isometric';
