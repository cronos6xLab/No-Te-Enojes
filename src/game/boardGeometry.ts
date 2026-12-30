import type { BoardArms, MarbleZone } from './types';
import { HOLES_PER_ARM, MARBLES_PER_PLAYER } from './types';

export interface Point2D {
  x: number;
  z: number;
}

export interface BoardDimensions {
  arms: BoardArms;
  rHub: number;
  rCorner: number;
  rStart: number;
  rOut: number;
  rBase: number;
  rArmEnd: number;
  halfWidth: number;
  laneOffset: number;
  baseSpread: number;
  stepSpacing: number;
  marbleRadius: number;
  holeRadius: number;
  boardHeight: number;
}

export interface BoardLayout {
  dims: BoardDimensions;
  center: Point2D;
  track: Point2D[]; // length = arms * 14
  base: Point2D[][]; // [armIndex][0..4]
  meta: Point2D[][]; // [armIndex][0..4]
  armAngles: number[]; // angle in radians clockwise from -Z
  shortcutTrackIndices: number[]; // track indices where idx % 14 === 0
}

export function getRecommendedArms(playerCount: number): BoardArms {
  if (playerCount === 3) return 3;
  if (playerCount <= 4) return 4;
  if (playerCount === 5) return 5;
  if (playerCount === 6) return 6;
  return 8;
}

export function getAllowedBoardArms(playerCount: number): BoardArms[] {
  const all: BoardArms[] = [3, 4, 5, 6, 8];
  return all.filter((arms) => arms >= playerCount);
}

export function resolveBoardArms(
  playerCount: number,
  mode: 'auto' | BoardArms,
): BoardArms {
  const recommended = getRecommendedArms(playerCount);
  if (mode === 'auto') return recommended;
  return mode >= playerCount ? mode : recommended;
}

export function assignArmsForPlayers(
  playerCount: number,
  arms: BoardArms,
): number[] {
  const result: number[] = [];
  for (let i = 0; i < playerCount; i++) {
    result.push(Math.floor((i * arms) / playerCount));
  }
  return result;
}

export function getBoardDimensions(arms: BoardArms): BoardDimensions {
  // Exact geometric alignment so the 5 outer track spaces match the 5 base spaces 1-to-1
  // and adjacent rails meet cleanly at the inner corner valley with exact stepSpacing.
  const baseSpread = 0.72;
  const laneOffset = baseSpread * 2; // 1.44 -> 5 aligned outer spaces: -2, -1, 0, +1, +2
  const stepSpacing = 0.76;
  const halfWidth = laneOffset + 0.54; // 1.98

  const halfStep = Math.PI / arms;
  // For the 3-arm triangular board (120deg), ensure comfortable hub clearance around the
  // central brass medallion so deepest Meta holes and inner corners never crowd the center.
  const rHub = Math.max(1.38, laneOffset / Math.tan(halfStep));
  const rCorner =
    arms === 3 ? 1.76 : laneOffset / Math.sin(halfStep);
  const rStart = rHub + stepSpacing;
  const rOut = rStart + 4 * stepSpacing;
  const rBase = rOut + 0.88;
  const rArmEnd = rBase + 0.62;

  return {
    arms,
    rHub,
    rCorner,
    rStart,
    rOut,
    rBase,
    rArmEnd,
    halfWidth,
    laneOffset,
    baseSpread,
    stepSpacing,
    marbleRadius: 0.27,
    holeRadius: 0.3,
    boardHeight: 0.44,
  };
}

/**
 * Generates exact XZ coordinates for every hole on a 4-, 5-, 6-, or 8-arm
 * Mexican "No te enojes" board matching the physical reference boards.
 *
 * Clockwise orientation viewed from +Y:
 *   armAngle = k * (2*PI / arms)
 *   outward unit vector u = (sin(a), -cos(a))
 *   rightward unit vector v = (cos(a), sin(a))
 *
 * Per-arm track indices (14 per arm):
 *   0       : Inner corner shortcut valley on player's right (between arm k-1 and arm k)
 *   1..4    : Player's right rail (-laneOffset, going inward 4->1 when advancing right)
 *   5       : Player's right outer corner / Salida (aligned with base[0])
 *   6       : Outer mid-right (aligned with base[1])
 *   7       : Outer-center / Meta entrance (aligned with base[2] and Meta lane)
 *   8       : Outer mid-left (aligned with base[3])
 *   9       : Player's left outer corner (aligned with base[4])
 *   10..13  : Player's left rail (+laneOffset, going outward 13->10 toward Meta)
 */
export function buildBoardLayout(arms: BoardArms): BoardLayout {
  const dims = getBoardDimensions(arms);
  const { rCorner, rStart, rOut, rBase, laneOffset, baseSpread, stepSpacing } = dims;

  const track: Point2D[] = [];
  const base: Point2D[][] = [];
  const meta: Point2D[][] = [];
  const armAngles: number[] = [];
  const shortcutTrackIndices: number[] = [];

  const stepAngle = (Math.PI * 2) / arms;

  for (let arm = 0; arm < arms; arm++) {
    const angle = arm * stepAngle;
    armAngles.push(angle);

    const ux = Math.sin(angle);
    const uz = -Math.cos(angle);
    const vx = Math.cos(angle);
    const vz = Math.sin(angle);

    const pt = (r: number, lat: number): Point2D => ({
      x: ux * r + vx * lat,
      z: uz * r + vz * lat,
    });

    // 0: Inner corner shortcut valley between arm-1 and arm
    const cornerAngle = angle - stepAngle * 0.5;
    shortcutTrackIndices.push(arm * HOLES_PER_ARM);
    track.push({
      x: Math.sin(cornerAngle) * rCorner,
      z: -Math.cos(cornerAngle) * rCorner,
    });

    // 1..4: Left rail going outward
    for (let i = 0; i < 4; i++) {
      track.push(pt(rStart + i * stepSpacing, -laneOffset));
    }

    // 5..9: 5 outer track spaces aligned directly across the 5 base spaces!
    for (let c = 0; c < 5; c++) {
      const lat = (c - 2) * baseSpread;
      track.push(pt(rOut, lat));
    }

    // 10..13: Right rail going inward
    for (let i = 3; i >= 0; i--) {
      track.push(pt(rStart + i * stepSpacing, laneOffset));
    }

    // 5 Base holes lined cleanly along the outer rim of the arm
    const armBase: Point2D[] = [];
    for (let m = 0; m < MARBLES_PER_PLAYER; m++) {
      const lat = (m - 2) * baseSpread;
      armBase.push(pt(rBase, lat));
    }
    base.push(armBase);

    // 5 Meta holes running down the center of the arm toward the hub
    const armMeta: Point2D[] = [];
    for (let m = 0; m < MARBLES_PER_PLAYER; m++) {
      // m=0 is outermost meta hole (just inside meta entrance), m=4 is deepest
      const r = rOut - (m + 1) * stepSpacing;
      armMeta.push(pt(r, 0));
    }
    meta.push(armMeta);
  }

  return {
    dims,
    center: { x: 0, z: 0 },
    track,
    base,
    meta,
    armAngles,
    shortcutTrackIndices,
  };
}

export function getHoleWorldPosition(
  layout: BoardLayout,
  armIndex: number,
  zone: MarbleZone,
  index: number,
): Point2D {
  if (zone === 'center') return layout.center;
  if (zone === 'base') {
    const arr = layout.base[armIndex] ?? layout.base[0];
    return arr[Math.max(0, Math.min(arr.length - 1, index))];
  }
  if (zone === 'meta') {
    const arr = layout.meta[armIndex] ?? layout.meta[0];
    return arr[Math.max(0, Math.min(arr.length - 1, index))];
  }
  const len = layout.track.length;
  return layout.track[((index % len) + len) % len];
}
