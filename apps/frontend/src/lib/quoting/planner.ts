import { planner3d } from '@marketplace/pricing';
import type { ScenePlacement, SceneRoom } from '@marketplace/pricing';
import type { QuotingDraft } from '@marketplace/shared';

/* OR-7b (docs/20 §OR-7b) — geometria pura a planificatorului 3D. Din OR-7c sta in @marketplace/pricing (`planner3d`), ca
   serverul (chatul AI pe 3D) sa aplice operatiile prin aceleasi functii ca interfata; aici e reexportata cu tipurile ciornei. */

export type Box = planner3d.Box;
export type PlannerItem = planner3d.PlannerItem;
export type PlannerWall = planner3d.PlannerWall;
export type PlannerRoom = planner3d.PlannerRoom;
export type MoveResult = planner3d.MoveResult;
export type SideState = planner3d.SideState;
export type SidesOf = planner3d.SidesOf;
export type PlannerChange = planner3d.PlannerChange;
export type PlannerScene = planner3d.PlannerScene;
export type PlannerState = planner3d.PlannerState;

export const {
  PLANNER_SNAP_MM, PLANNER_TOUCH_MM, PLANNER_JOINT_MM, PLANNER_FILLER_MAX_MM, PLANNER_PAIR_MIN_MM, PLANNER_KEY_STEP_MM,
  PLANNER_KEY_STEP_BIG_MM, itemKey, placeBox, draftBox, normalOf, wallOfItem, plannerRoom, attachedMoves, rowOfTip, isCornerTip,
  overlapsOthers, overlappingKeys, resolveMove, nudge, withPlacements, deriveSides, countPairs, sideSummary, grownWalls, splitKey,
  placeNew, alongEnd, plannerState,
} = planner3d;

export const applyPlannerChange = planner3d.applyPlannerChange as unknown as (draft: QuotingDraft, before: PlannerRoom, after: PlannerRoom, change: PlannerChange, room: SceneRoom) => QuotingDraft;
export const commitMove = planner3d.commitMove as unknown as (draft: QuotingDraft, st: PlannerState, key: string, placement: ScenePlacement) => QuotingDraft | null;
export const commitSettle = planner3d.commitSettle as unknown as (draft: QuotingDraft, st: PlannerState) => QuotingDraft;
export const commitAdd = planner3d.commitAdd as unknown as (draft: QuotingDraft, st: PlannerState, id: string, afterKey?: string | null) => QuotingDraft | null;
export const dropStalePairs = planner3d.dropStalePairs as unknown as (before: QuotingDraft, after: QuotingDraft) => QuotingDraft;
