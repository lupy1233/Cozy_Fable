'use client';

import { backGapScene, bottomScene, newSizesScene, noBackScene, railScene } from './how-we-work-drawings-body';
import { bandPlacesScene, bodyBandScene, frontBandScene, premillScene } from './how-we-work-drawings-bands';
import { biggestScene, cupScene, gapScene, hingeCountScene, hingeEndScene, hingeFixScene, oneDoorScene } from './how-we-work-drawings-doors';
import { boxJointScene, boxSizesScene, drawerDepthScene, drawerKindScene, runnerHolesScene, runnerScene, sideHeightsScene } from './how-we-work-drawings-drawers';
import { euroHolesScene, hiddenJointScene, jointEndScene, jointStepScene, visibleJointScene } from './how-we-work-drawings-joints';
import { kitchenLegScene, kitchenSetbackScene, legCountScene, legHolesScene, legPlaceScene, otherLegScene, otherSetbackScene, plinthKindScene, plinthLengthsScene, plinthReturnsScene, plinthShortScene } from './how-we-work-drawings-legs';
import { barcodeScene, bandCodesScene, extraScene, listFormatScene, partCodesScene } from './how-we-work-drawings-list';
import { bitsScene, depthsScene, dialectScene, maxDrillScene, minPartScene, passesScene } from './how-we-work-drawings-machine';
import { fixedCountScene, fixedShelfScene, shelfRowsScene, shelfSetbackScene, shelfSpanScene } from './how-we-work-drawings-shelves';
import { fillerScene, middleFromScene, panelKindScene, panelSizeScene, topPlaceScene, visibleSideScene } from './how-we-work-drawings-wide';
import { Picture, useSheet, type HowWeWorkDrawingProps, type Scene, type Sheet } from './how-we-work-drawings-kit';

export type { HowWeWorkDrawingProps } from './how-we-work-drawings-kit';

// „Cum lucrezi?”: un desen pe intrebare, cel care o explica.
const SCENES: Record<string, (s: Sheet) => Scene> = {
  'carcass.bottom': bottomScene, 'carcass.railWidthMm': railScene, 'carcass.backGapMm': backGapScene, 'carcass.noBack': noBackScene, 'sizes.new': newSizesScene,
  'bands.bodyMm': bodyBandScene, 'bands.frontMm': frontBandScene, 'bands.premillMm': premillScene, 'bands.where': bandPlacesScene,
  'joints.hidden': hiddenJointScene, 'joints.euroHoles': euroHolesScene, 'joints.endMm': jointEndScene, 'joints.maxStepMm': jointStepScene, 'joints.visible': visibleJointScene,
  'shelves.setbackMm': shelfSetbackScene, 'shelves.rowMm': shelfRowsScene, 'shelves.maxSpanMm': shelfSpanScene, 'shelves.fixedCount': fixedCountScene, 'shelves.fixed': fixedShelfScene,
  'fronts.gapMm': gapScene, 'fronts.oneDoorUpToMm': oneDoorScene, 'fronts.biggest': biggestScene, 'hinges.count': hingeCountScene, 'hinges.endMm': hingeEndScene, 'hinges.cupCentreMm': cupScene, 'hinges.fix': hingeFixScene,
  'legs.kitchenMm': kitchenLegScene, 'legs.otherMm': otherLegScene, 'legs.holes': legHolesScene, 'legs.place': legPlaceScene, 'legs.count': legCountScene,
  'plinth.kind': plinthKindScene, 'plinth.shortMm': plinthShortScene, 'plinth.setbackKitchenMm': kitchenSetbackScene, 'plinth.setbackOtherMm': otherSetbackScene, 'plinth.returns': plinthReturnsScene, 'plinth.lengths': plinthLengthsScene,
  'drawers.kind': drawerKindScene, 'drawers.runner': runnerScene, 'drawers.runnerHoles': runnerHolesScene, 'drawers.backFreeMm': drawerDepthScene, 'drawers.sideHeightsMm': sideHeightsScene, 'drawers.boxSizes': boxSizesScene, 'drawers.boxJoint': boxJointScene,
  'carcass.middleFromMm': middleFromScene, 'carcass.top': topPlaceScene, 'carcass.visibleSide': visibleSideScene, 'panels.kind': panelKindScene, 'panels.overFrontMm': panelSizeScene, 'fillers.extraMm': fillerScene,
  'lists.format': listFormatScene, 'lists.partCodes': partCodesScene, 'lists.bandCodes': bandCodesScene, 'lists.barcode': barcodeScene, 'lists.extra': extraScene,
  'machine.minPartMm': minPartScene, 'machine.maxDrillMm': maxDrillScene, 'machine.bits': bitsScene, 'machine.depths': depthsScene, 'machine.dialect': dialectScene, 'machine.passes': passesScene,
};
export const hasDrawing = (id: string): boolean => Object.prototype.hasOwnProperty.call(SCENES, id);

export function HowWeWorkDrawing(props: HowWeWorkDrawingProps) {
  const sheet = useSheet(props), scene = SCENES[props.id];
  return scene ? <Picture {...scene(sheet)} /> : null;
}
