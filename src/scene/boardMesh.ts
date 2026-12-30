import * as THREE from 'three';
import type { BoardLayout } from '../game/boardGeometry';
import type { BoardFinish, PlayerState } from '../game/types';
import {
  BOARD_FINISH_OPTIONS,
  HOLES_PER_ARM,
  resolvePlayerPalette,
} from '../game/types';
import {
  createBoardFinishTextures,
  createContactShadowTexture,
} from './textures';

export interface BuiltBoardRig {
  group: THREE.Group;
  dispose: () => void;
}

function createStarBoardShape(layout: BoardLayout): THREE.Shape {
  const { arms, rHub, rArmEnd, halfWidth } = layout.dims;
  const stepAngle = (Math.PI * 2) / arms;
  const shape = new THREE.Shape();

  // Compute vertices in shape XY where shape X = world X, shape Y = -world Z
  // (after rotating -PI/2 around X: (x, y, z) -> (x, z, -y), so shapeY = -worldZ!)
  const pts: Array<[number, number]> = [];

  for (let k = 0; k < arms; k++) {
    const a = k * stepAngle;
    const ux = Math.sin(a);
    const uy = Math.cos(a); // -worldZ = cos(a)
    const vx = Math.cos(a);
    const vy = -Math.sin(a); // -worldZ component of rightward v = (cos a, sin a) -> -sin a

    // Inner-left junction point (valley between arm k-1 and arm k)
    const valleyAngle = a - stepAngle * 0.5;
    const valleyR = Math.max(
      layout.dims.rCorner + 0.56,
      rHub * 1.06,
      halfWidth / Math.sin(stepAngle * 0.5),
    );
    pts.push([Math.sin(valleyAngle) * valleyR, Math.cos(valleyAngle) * valleyR]);

    // Outer-left chamfered tip
    pts.push([
      ux * (rArmEnd - 0.25) - vx * halfWidth,
      uy * (rArmEnd - 0.25) - vy * halfWidth,
    ]);
    pts.push([
      ux * rArmEnd - vx * (halfWidth - 0.25),
      uy * rArmEnd - vy * (halfWidth - 0.25),
    ]);

    // Outer-right chamfered tip
    pts.push([
      ux * rArmEnd + vx * (halfWidth - 0.25),
      uy * rArmEnd + vy * (halfWidth - 0.25),
    ]);
    pts.push([
      ux * (rArmEnd - 0.25) + vx * halfWidth,
      uy * (rArmEnd - 0.25) + vy * halfWidth,
    ]);
  }

  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i][0], pts[i][1]);
  }
  shape.closePath();
  return shape;
}

function createRoundedCapsuleShape(width: number, length: number): THREE.Shape {
  const hw = width / 2;
  const hl = length / 2;
  const r = Math.min(hw, hl);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hl);
  s.lineTo(hw - r, -hl);
  s.quadraticCurveTo(hw, -hl, hw, -hl + r);
  s.lineTo(hw, hl - r);
  s.quadraticCurveTo(hw, hl, hw - r, hl);
  s.lineTo(-hw + r, hl);
  s.quadraticCurveTo(-hw, hl, -hw, hl - r);
  s.lineTo(-hw, -hl + r);
  s.quadraticCurveTo(-hw, -hl, -hw + r, -hl);
  return s;
}

/**
 * Builds the complete multi-part 3D "No te Enojes" board matching the user's
 * physical reference boards: beveled radial star slab, recessed hardwood plinth,
 * painted player Meta & Base channels, Salida rings, central shortcut brass
 * medallion, and instanced recessed marble dimples.
 */
export function buildBoardRig(
  layout: BoardLayout,
  players: PlayerState[],
  finish: BoardFinish,
  anisotropy: number,
  isSoftwareGl: boolean,
): BuiltBoardRig {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const trackDispose = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const finishTex = createBoardFinishTextures(finish, anisotropy);
  trackDispose(finishTex.colorMap);
  trackDispose(finishTex.bumpMap);

  const {
    arms,
    boardHeight,
    rArmEnd,
    rOut,
    rBase,
    rStart,
    baseSpread,
    stepSpacing,
    laneOffset,
    holeRadius,
  } = layout.dims;

  // 1. Soft grounding shadow beneath the entire board on the studio tabletop
  const shadowTex = trackDispose(createContactShadowTexture());
  const shadowPlaneGeo = trackDispose(
    new THREE.PlaneGeometry(rArmEnd * 2.55, rArmEnd * 2.55),
  );
  const shadowPlaneMat = trackDispose(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.006;
  group.add(shadowPlane);

  // 2. Primary Star-Shaped Beveled Board Slab (Parts 1 & 2)
  const boardShape = createStarBoardShape(layout);
  const slabThickness = boardHeight - 0.1;
  const slabGeo = trackDispose(
    new THREE.ExtrudeGeometry(boardShape, {
      depth: slabThickness,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 2,
      curveSegments: 12,
    }),
  );
  slabGeo.rotateX(-Math.PI / 2);

  const slabMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: finishTex.colorMap,
      bumpMap: finishTex.bumpMap,
      bumpScale: finish === 'acrylic' ? 0.008 : 0.025,
      roughness: finishTex.roughness,
      metalness: finishTex.metalness,
    }),
  );

  const slabMesh = new THREE.Mesh(slabGeo, slabMat);
  slabMesh.position.y = 0.09;
  slabMesh.receiveShadow = !isSoftwareGl;
  slabMesh.castShadow = !isSoftwareGl;
  group.add(slabMesh);

  // Under-plinth base (gives crisp 2-tone silhouette depth like laser-cut craft wood)
  const plinthGeo = trackDispose(
    new THREE.ExtrudeGeometry(boardShape, {
      depth: 0.09,
      bevelEnabled: false,
    }),
  );
  plinthGeo.rotateX(-Math.PI / 2);
  plinthGeo.scale(0.985, 1, 0.985);
  const plinthMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: finishTex.plinthColor,
      roughness: 0.72,
      metalness: 0.06,
    }),
  );
  const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
  plinthMesh.position.y = 0.012;
  plinthMesh.receiveShadow = !isSoftwareGl;
  group.add(plinthMesh);

  const topY = boardHeight + 0.05; // Exact top face of beveled slab (0.09 + (boardHeight-0.1) + 0.06)

  // 3. Center Shortcut Brass Medallion & Radial Sightlines
  const brassMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: finishTex.accentBrassColor,
      roughness: 0.28,
      metalness: 0.78,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const centerRingGeo = trackDispose(new THREE.RingGeometry(holeRadius + 0.08, holeRadius + 0.22, 32));
  const centerRing = new THREE.Mesh(centerRingGeo, brassMat);
  centerRing.rotation.x = -Math.PI / 2;
  centerRing.position.y = topY + 0.012;
  group.add(centerRing);

  const hubOutlineGeo = trackDispose(
    new THREE.RingGeometry(layout.dims.rCorner - 0.05, layout.dims.rCorner + 0.02, arms),
  );
  const hubOutlineMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: finishTex.accentBrassColor,
      roughness: 0.45,
      metalness: 0.4,
      transparent: true,
      opacity: 0.38,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  const hubOutline = new THREE.Mesh(hubOutlineGeo, hubOutlineMat);
  hubOutline.rotation.x = -Math.PI / 2;
  // Align RingGeometry vertices precisely onto the inner corner holes for all N (3, 4, 5, 6, 8)
  hubOutline.rotation.z = Math.PI / 2 + Math.PI / arms;
  hubOutline.position.y = topY + 0.01;
  group.add(hubOutline);

  // 4. Painted Colored Meta Channels, Base Strips & Salida Rings per Arm
  const playerByArm = new Map<number, PlayerState>();
  for (const p of players) {
    playerByArm.set(p.armIndex, p);
  }

  const metaStripShape = createRoundedCapsuleShape(0.76, 4 * stepSpacing + 0.86);
  const metaStripGeo = trackDispose(new THREE.ShapeGeometry(metaStripShape, 10));
  const baseStripShape = createRoundedCapsuleShape(4 * baseSpread + 0.86, 0.76);
  const baseStripGeo = trackDispose(new THREE.ShapeGeometry(baseStripShape, 10));
  const salidaRingGeo = trackDispose(
    new THREE.RingGeometry(holeRadius + 0.03, holeRadius + 0.13, 24),
  );
  const cornerRingGeo = trackDispose(
    new THREE.RingGeometry(holeRadius + 0.02, holeRadius + 0.09, 20),
  );

  for (let arm = 0; arm < arms; arm++) {
    const angle = layout.armAngles[arm];
    const ux = Math.sin(angle);
    const uz = -Math.cos(angle);
    const vx = Math.cos(angle);
    const vz = Math.sin(angle);

    const player = playerByArm.get(arm);
    const isDarkBoard =
      BOARD_FINISH_OPTIONS.find((opt) => opt.id === finish)?.isDark ?? false;
    const laneColorHex = player
      ? resolvePlayerPalette(player).laneHex
      : isDarkBoard
        ? '#6B7280'
        : '#CBC3B4';

    const laneMat = trackDispose(
      new THREE.MeshStandardMaterial({
        color: laneColorHex,
        roughness: player ? 0.35 : 0.65,
        metalness: 0.05,
        transparent: !player,
        opacity: player ? 0.92 : 0.42,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );

    // Meta colored channel centered across meta holes 0..4
    const metaCenterR = rOut - 3 * stepSpacing;
    const metaStrip = new THREE.Mesh(metaStripGeo, laneMat);
    metaStrip.rotation.x = -Math.PI / 2;
    metaStrip.rotation.z = -angle;
    metaStrip.position.set(ux * metaCenterR, topY + 0.012, uz * metaCenterR);
    group.add(metaStrip);

    // Base colored channel framing the 5 home marbles
    const baseStrip = new THREE.Mesh(baseStripGeo, laneMat);
    baseStrip.rotation.x = -Math.PI / 2;
    baseStrip.rotation.z = -angle;
    baseStrip.position.set(ux * rBase, topY + 0.012, uz * rBase);
    group.add(baseStrip);

    // Colored Salida ring at player's right outer track corner (arm*14 + 5)
    const salidaPt = layout.track[arm * HOLES_PER_ARM + 5];
    const salidaRing = new THREE.Mesh(salidaRingGeo, laneMat);
    salidaRing.rotation.x = -Math.PI / 2;
    salidaRing.position.set(salidaPt.x, topY + 0.014, salidaPt.z);
    group.add(salidaRing);

    // Subtle brass shortcut marker ring around Inner Corner hole (arm*14)
    const cornerPt = layout.track[arm * HOLES_PER_ARM];
    const cornerRing = new THREE.Mesh(cornerRingGeo, brassMat);
    cornerRing.rotation.x = -Math.PI / 2;
    cornerRing.position.set(cornerPt.x, topY + 0.014, cornerPt.z);
    group.add(cornerRing);

    // Subtle sightline linking Inner Corner -> Center
    const lineLen = Math.hypot(cornerPt.x, cornerPt.z) - holeRadius * 2.4;
    if (lineLen > 0.2) {
      const rayGeo = trackDispose(new THREE.PlaneGeometry(0.055, lineLen));
      const ray = new THREE.Mesh(rayGeo, hubOutlineMat);
      ray.rotation.x = -Math.PI / 2;
      const cornerAng = Math.atan2(cornerPt.x, -cornerPt.z);
      ray.rotation.z = -cornerAng;
      ray.position.set(cornerPt.x * 0.5, topY + 0.011, cornerPt.z * 0.5);
      group.add(ray);
    }
  }

  // 5. Instanced Recessed Marble Dimples for ALL holes (Track + Base + Meta + Center)
  const allHoles: Array<{ x: number; z: number }> = [
    layout.center,
    ...layout.track,
  ];
  for (let arm = 0; arm < arms; arm++) {
    allHoles.push(...layout.base[arm], ...layout.meta[arm]);
  }

  const cupGeo = trackDispose(new THREE.CircleGeometry(holeRadius * 0.92, 20));
  cupGeo.rotateX(-Math.PI / 2);
  const cupMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: finishTex.holeInteriorColor,
      roughness: 0.78,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const cupInst = new THREE.InstancedMesh(cupGeo, cupMat, allHoles.length);

  const rimGeo = trackDispose(
    new THREE.RingGeometry(holeRadius * 0.88, holeRadius * 1.06, 20),
  );
  rimGeo.rotateX(-Math.PI / 2);
  const rimMat = trackDispose(
    new THREE.MeshStandardMaterial({
      color: finishTex.holeRimColor,
      roughness: 0.55,
      metalness: 0.05,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  const rimInst = new THREE.InstancedMesh(rimGeo, rimMat, allHoles.length);

  const dummy = new THREE.Object3D();
  allHoles.forEach((pt, idx) => {
    dummy.position.set(pt.x, topY + 0.018, pt.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    cupInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(pt.x, topY + 0.019, pt.z);
    dummy.updateMatrix();
    rimInst.setMatrixAt(idx, dummy.matrix);
  });
  cupInst.instanceMatrix.needsUpdate = true;
  rimInst.instanceMatrix.needsUpdate = true;
  cupInst.computeBoundingSphere();
  rimInst.computeBoundingSphere();
  group.add(cupInst);
  group.add(rimInst);

  // Subtle metallic collar at outer Meta entrance (step 7 of each arm)
  for (let arm = 0; arm < arms; arm++) {
    const entryPt = layout.track[arm * HOLES_PER_ARM + 7];
    const arrowGeo = trackDispose(new THREE.ConeGeometry(0.1, 0.22, 3));
    const angle = layout.armAngles[arm];
    const ux = Math.sin(angle);
    const uz = -Math.cos(angle);
    const player = playerByArm.get(arm);
    const arrowMat = trackDispose(
      new THREE.MeshStandardMaterial({
        color: player
          ? resolvePlayerPalette(player).laneHex
          : finishTex.accentBrassColor,
        roughness: 0.35,
        metalness: 0.2,
      }),
    );
    const arrow = new THREE.Mesh(arrowGeo, arrowMat);
    // Point inward toward Meta!
    arrow.position.set(
      entryPt.x - ux * 0.39,
      topY + 0.025,
      entryPt.z - uz * 0.39,
    );
    arrow.rotation.x = Math.PI / 2;
    arrow.rotation.z = angle;
    arrow.scale.set(1, 0.3, 1);
    group.add(arrow);
  }

  // Silence unused lint while preserving explicit destructuring clarity
  void rStart;
  void laneOffset;

  return {
    group,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
