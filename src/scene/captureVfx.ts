import * as THREE from 'three';
import type { CaptureVfxStyle, MarbleColorId } from '../game/types';
import { getCaptureVfxStyle, resolvePlayerPalette } from '../game/types';

interface DisposableResource {
  dispose: () => void;
}

interface ActiveCaptureEffect {
  style: CaptureVfxStyle;
  root: THREE.Group;
  elapsed: number;
  duration: number;
  disposables: DisposableResource[];
  updateFn: (t: number, dt: number) => void;
}

function makeMat(
  color: THREE.ColorRepresentation,
  opacity: number,
  side: THREE.Side = THREE.FrontSide,
): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side,
    depthWrite: false,
  });
}

function buildJaggedBoltGeometry(
  topY: number,
  bottomY: number,
  segments: number,
  jitter: number,
  radius: number,
  startOffsetX = 0,
  startOffsetZ = 0,
  endOffsetX = 0,
  endOffsetZ = 0,
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= segments; i++) {
    const f = i / segments;
    const y = THREE.MathUtils.lerp(topY, bottomY, f);
    const envelope = i === 0 || i === segments ? 0 : Math.sin(f * Math.PI);
    const jx = (Math.random() - 0.5) * 2 * jitter * envelope;
    const jz = (Math.random() - 0.5) * 2 * jitter * envelope;
    const x = THREE.MathUtils.lerp(startOffsetX, endOffsetX, f) + jx;
    const z = THREE.MathUtils.lerp(startOffsetZ, endOffsetZ, f) + jz;
    pts.push(new THREE.Vector3(x, y, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.12);
  return new THREE.TubeGeometry(curve, segments * 2, radius, 6, false);
}

/**
 * Modular 3D capture VFX system with signature animations per main color:
 * - yellow/gold/custom: jagged vertical lightning bolt + branching forks + electric ring
 * - red/crimson: erupting flame spire + scorching ember shockwaves
 * - blue/indigo: swirling water vortex funnel + concentric splash ripples
 * - green/emerald: rising emerald crystal-leaf double helix + jade pulse
 * - purple: rotating arcane void portal + vertical energy beam + orbiting prisms
 * - orange: blazing solar corona + radial sun-ray burst
 * - turquoise: crystalline frost spike crown + icy shockwave
 * - pink: spinning star-burst prism rings + comet spiral
 * - white: radiant celestial light pillar + descending golden halo rings
 * - black: dark obsidian eclipse implosion + luminous corona shockwave
 */
export class CaptureVfxManager {
  public readonly group = new THREE.Group();
  private readonly active: ActiveCaptureEffect[] = [];
  private readonly isSoftwareGl: boolean;

  // Shared lightweight unit primitives (zero re-allocation per effect)
  private readonly ringGeo: THREE.RingGeometry;
  private readonly sphereGeo: THREE.SphereGeometry;
  private readonly octaGeo: THREE.OctahedronGeometry;
  private readonly coneGeo: THREE.ConeGeometry;
  private readonly torusGeo: THREE.TorusGeometry;
  private readonly cylinderOpenGeo: THREE.CylinderGeometry;

  constructor(isSoftwareGl = false) {
    this.isSoftwareGl = isSoftwareGl;
    this.ringGeo = new THREE.RingGeometry(0.42, 0.72, 32);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.sphereGeo = new THREE.SphereGeometry(0.5, 16, 12);
    this.octaGeo = new THREE.OctahedronGeometry(0.26, 0);
    this.coneGeo = new THREE.ConeGeometry(0.42, 1.8, 12, 1, true);
    this.torusGeo = new THREE.TorusGeometry(0.75, 0.065, 8, 28);
    this.cylinderOpenGeo = new THREE.CylinderGeometry(1.15, 0.18, 2.6, 18, 1, true);
  }

  public spawn(
    x: number,
    y: number,
    z: number,
    attackerColor: MarbleColorId,
    attackerCustomHex?: string | null,
    scale = 1,
  ): CaptureVfxStyle {
    const style = getCaptureVfxStyle(attackerColor, attackerCustomHex);
    const palette = resolvePlayerPalette(attackerColor, attackerCustomHex);
    const primary = new THREE.Color(palette.hex);
    const bright = new THREE.Color(palette.coreHex);
    const ringCol = new THREE.Color(palette.ringHex);

    const root = new THREE.Group();
    root.position.set(x, y, z);
    root.scale.setScalar(scale);
    this.group.add(root);

    const disposables: DisposableResource[] = [];
    const duration = this.isSoftwareGl ? 0.45 : 0.85;
    let updateFn: (t: number, dt: number) => void;

    switch (style) {
      case 'lightning':
        updateFn = this.buildLightning(root, primary, bright, disposables);
        break;
      case 'flame':
        updateFn = this.buildFlame(root, primary, bright, disposables);
        break;
      case 'tidal':
        updateFn = this.buildTidal(root, primary, bright, ringCol, disposables);
        break;
      case 'vine':
        updateFn = this.buildVine(root, primary, bright, disposables);
        break;
      case 'void':
        updateFn = this.buildVoid(root, primary, bright, disposables);
        break;
      case 'solar':
        updateFn = this.buildSolar(root, primary, bright, disposables);
        break;
      case 'frost':
        updateFn = this.buildFrost(root, primary, bright, disposables);
        break;
      case 'nova':
        updateFn = this.buildNova(root, primary, bright, disposables);
        break;
      case 'celestial':
        updateFn = this.buildCelestial(root, primary, bright, disposables);
        break;
      case 'eclipse':
        updateFn = this.buildEclipse(root, primary, bright, disposables);
        break;
    }

    this.active.push({
      style,
      root,
      elapsed: 0,
      duration,
      disposables,
      updateFn,
    });
    // Set initial frame immediately so first render shows the impact strike
    updateFn(0.02, 0.016);
    return style;
  }

  private buildLightning(
    root: THREE.Group,
    primary: THREE.Color,
    bright: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    // Sky-to-marble jagged outer glow bolt + incandescent white-gold core bolt + 2 side forks
    const boltHeight = 10.5;
    const outerGeo = buildJaggedBoltGeometry(boltHeight, 0.08, 10, 0.78, 0.14);
    const coreGeo = buildJaggedBoltGeometry(boltHeight, 0.08, 10, 0.42, 0.062);
    const forkAGeo = buildJaggedBoltGeometry(
      5.8,
      2.1,
      5,
      0.55,
      0.055,
      0.15,
      0.1,
      1.35,
      0.65,
    );
    const forkBGeo = buildJaggedBoltGeometry(
      4.4,
      1.4,
      4,
      0.48,
      0.05,
      -0.12,
      -0.1,
      -1.2,
      -0.55,
    );
    disposables.push(outerGeo, coreGeo, forkAGeo, forkBGeo);

    const outerMat = makeMat(primary, 0.92);
    const coreMat = makeMat(0xffffff, 1.0);
    const forkMat = makeMat(bright, 0.88);
    const flashMat = makeMat(0xfffbeb, 0.95);
    const ringMatA = makeMat(primary, 0.92, THREE.DoubleSide);
    const ringMatB = makeMat(bright, 0.85, THREE.DoubleSide);
    disposables.push(outerMat, coreMat, forkMat, flashMat, ringMatA, ringMatB);

    const boltGroup = new THREE.Group();
    boltGroup.add(
      new THREE.Mesh(outerGeo, outerMat),
      new THREE.Mesh(coreGeo, coreMat),
      new THREE.Mesh(forkAGeo, forkMat),
      new THREE.Mesh(forkBGeo, forkMat),
    );
    root.add(boltGroup);

    const flashSphere = new THREE.Mesh(this.sphereGeo, flashMat);
    flashSphere.position.y = 0.35;
    root.add(flashSphere);

    const ringA = new THREE.Mesh(this.ringGeo, ringMatA);
    ringA.position.y = 0.06;
    const ringB = new THREE.Mesh(this.ringGeo, ringMatB);
    ringB.position.y = 0.09;
    root.add(ringA, ringB);

    // 6 electric spark arcs radiating from the impact point
    const sparks: THREE.Mesh[] = [];
    const sparkAngles: number[] = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(this.octaGeo, forkMat);
      m.scale.set(0.32, 0.9, 0.32);
      const ang = (i / 6) * Math.PI * 2 + 0.3;
      sparkAngles.push(ang);
      m.rotation.z = Math.PI / 2.6;
      m.rotation.y = ang;
      root.add(m);
      sparks.push(m);
    }

    return (t) => {
      // Snappy strike descent on first 10%, crackling flicker until 65%, clean fade after
      const strikeGrow = Math.min(1, t / 0.1);
      const flicker =
        t < 0.65 ? 0.65 + 0.35 * Math.abs(Math.sin(t * 58)) : Math.max(0, 1 - (t - 0.65) / 0.35);
      boltGroup.scale.set(1, strikeGrow, 1);
      boltGroup.rotation.y = Math.floor(t * 14) * 0.45;
      outerMat.opacity = 0.9 * flicker;
      coreMat.opacity = 1.0 * flicker;
      forkMat.opacity = 0.85 * flicker;

      const flashEase = Math.max(0, 1 - t * 2.2);
      const fScale = 0.6 + t * 2.1;
      flashSphere.scale.setScalar(fScale);
      flashMat.opacity = flashEase * 0.9;

      const rA = 0.6 + Math.pow(t, 0.62) * 3.4;
      ringA.scale.setScalar(rA);
      ringMatA.opacity = Math.max(0, (1 - t) * 0.95);

      const tB = Math.max(0, (t - 0.08) / 0.92);
      const rB = 0.45 + Math.pow(tB, 0.65) * 2.6;
      ringB.scale.setScalar(rB);
      ringMatB.opacity = Math.max(0, (1 - tB) * 0.85);

      for (let i = 0; i < sparks.length; i++) {
        const ang = sparkAngles[i];
        const dist = 0.35 + t * 2.2;
        const rise = Math.sin(Math.min(1, t * 1.35) * Math.PI) * 1.15;
        sparks[i].position.set(Math.cos(ang) * dist, 0.2 + rise, Math.sin(ang) * dist);
        sparks[i].scale.setScalar(Math.max(0.01, (1 - t) * 0.85));
      }
    };
  }

  private buildFlame(
    root: THREE.Group,
    primary: THREE.Color,
    bright: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    const outerMat = makeMat(primary, 0.9, THREE.DoubleSide);
    const midMat = makeMat(0xf97316, 0.88, THREE.DoubleSide);
    const coreMat = makeMat(0xfef08a, 0.95, THREE.DoubleSide);
    const ringMat = makeMat(primary, 0.92, THREE.DoubleSide);
    const emberMat = makeMat(bright, 0.95);
    disposables.push(outerMat, midMat, coreMat, ringMat, emberMat);

    const outerCone = new THREE.Mesh(this.coneGeo, outerMat);
    outerCone.position.y = 1.0;
    const midCone = new THREE.Mesh(this.coneGeo, midMat);
    midCone.position.y = 0.85;
    const coreCone = new THREE.Mesh(this.coneGeo, coreMat);
    coreCone.position.y = 0.65;
    root.add(outerCone, midCone, coreCone);

    const shockRing = new THREE.Mesh(this.ringGeo, ringMat);
    shockRing.position.y = 0.06;
    root.add(shockRing);

    const embers: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const e = new THREE.Mesh(this.octaGeo, emberMat);
      root.add(e);
      embers.push(e);
    }

    return (t, dt) => {
      const burst = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      const fade = Math.max(0, 1 - Math.max(0, (t - 0.35) / 0.65));

      outerCone.scale.set(1.25 + t * 0.9, 0.6 + burst * 2.1, 1.25 + t * 0.9);
      outerCone.rotation.y += dt * 7;
      outerMat.opacity = 0.85 * fade;

      midCone.scale.set(0.95 + t * 0.5, 0.5 + burst * 1.75, 0.95 + t * 0.5);
      midCone.rotation.y -= dt * 10;
      midMat.opacity = 0.9 * fade;

      coreCone.scale.set(0.55 + t * 0.25, 0.4 + burst * 1.35, 0.55 + t * 0.25);
      coreMat.opacity = 0.95 * Math.max(0, 1 - t * 1.35);

      shockRing.scale.setScalar(0.5 + Math.pow(t, 0.58) * 3.5);
      ringMat.opacity = Math.max(0, (1 - t) * 0.92);

      for (let i = 0; i < embers.length; i++) {
        const baseAng = (i / embers.length) * Math.PI * 2;
        const ang = baseAng + t * 4.5;
        const r = 0.3 + t * (1.2 + (i % 3) * 0.35);
        const h = 0.25 + t * (2.2 + (i % 2) * 1.1);
        embers[i].position.set(Math.cos(ang) * r, h, Math.sin(ang) * r);
        embers[i].rotation.x += dt * 8;
        embers[i].rotation.y += dt * 6;
        embers[i].scale.setScalar(Math.max(0.01, (1 - t) * 0.72));
      }
    };
  }

  private buildTidal(
    root: THREE.Group,
    primary: THREE.Color,
    bright: THREE.Color,
    ringCol: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    const funnelMat = makeMat(primary, 0.78, THREE.DoubleSide);
    const innerFunnelMat = makeMat(bright, 0.72, THREE.DoubleSide);
    const rippleMats = [
      makeMat(primary, 0.9, THREE.DoubleSide),
      makeMat(ringCol, 0.82, THREE.DoubleSide),
      makeMat(bright, 0.78, THREE.DoubleSide),
    ];
    const dropMat = makeMat(bright, 0.92);
    disposables.push(funnelMat, innerFunnelMat, dropMat, ...rippleMats);

    const funnel = new THREE.Mesh(this.cylinderOpenGeo, funnelMat);
    funnel.position.y = 1.25;
    const innerFunnel = new THREE.Mesh(this.cylinderOpenGeo, innerFunnelMat);
    innerFunnel.position.y = 1.05;
    root.add(funnel, innerFunnel);

    const ripples = rippleMats.map((m, idx) => {
      const mesh = new THREE.Mesh(this.ringGeo, m);
      mesh.position.y = 0.05 + idx * 0.025;
      root.add(mesh);
      return mesh;
    });

    const drops: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const d = new THREE.Mesh(this.sphereGeo, dropMat);
      root.add(d);
      drops.push(d);
    }

    return (t, dt) => {
      const swell = Math.sin(Math.min(1, t * 1.1) * Math.PI);
      const fade = Math.max(0, 1 - Math.max(0, (t - 0.3) / 0.7));

      funnel.rotation.y += dt * 9.5;
      funnel.scale.set(0.55 + t * 0.85, 0.3 + swell * 1.15, 0.55 + t * 0.85);
      funnelMat.opacity = 0.75 * fade;

      innerFunnel.rotation.y -= dt * 13;
      innerFunnel.scale.set(0.35 + t * 0.55, 0.25 + swell * 0.95, 0.35 + t * 0.55);
      innerFunnelMat.opacity = 0.7 * fade;

      ripples.forEach((r, idx) => {
        const delay = idx * 0.12;
        const rt = Math.max(0, (t - delay) / (1 - delay));
        r.scale.setScalar(0.35 + Math.pow(rt, 0.65) * (3.6 - idx * 0.45));
        rippleMats[idx].opacity = rt > 0 ? Math.max(0, (1 - rt) * 0.88) : 0;
      });

      for (let i = 0; i < drops.length; i++) {
        const ang = (i / drops.length) * Math.PI * 2 + t * 3.2;
        const r = 0.35 + t * 2.15;
        const arc = Math.sin(Math.min(1, t * 1.15) * Math.PI) * 1.95;
        drops[i].position.set(Math.cos(ang) * r, 0.15 + arc, Math.sin(ang) * r);
        drops[i].scale.setScalar(Math.max(0.01, (1 - t) * 0.38));
      }
    };
  }

  private buildVine(
    root: THREE.Group,
    primary: THREE.Color,
    bright: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    const bladeMatA = makeMat(primary, 0.92);
    const bladeMatB = makeMat(bright, 0.9);
    const ringMat = makeMat(primary, 0.9, THREE.DoubleSide);
    const coreMat = makeMat(bright, 0.88);
    disposables.push(bladeMatA, bladeMatB, ringMat, coreMat);

    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.06;
    const core = new THREE.Mesh(this.sphereGeo, coreMat);
    core.position.y = 0.35;
    root.add(ring, core);

    const blades: THREE.Mesh[] = [];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(this.octaGeo, i % 2 === 0 ? bladeMatA : bladeMatB);
      root.add(m);
      blades.push(m);
    }

    return (t, dt) => {
      const fade = Math.max(0, 1 - Math.max(0, (t - 0.38) / 0.62));
      ring.scale.setScalar(0.5 + Math.pow(t, 0.62) * 3.2);
      ringMat.opacity = Math.max(0, (1 - t) * 0.9);

      core.scale.setScalar(0.45 + Math.sin(Math.min(1, t * 1.4) * Math.PI) * 1.15);
      coreMat.opacity = Math.max(0, (1 - t * 1.3) * 0.82);

      for (let i = 0; i < blades.length; i++) {
        const strand = i % 2;
        const idx = Math.floor(i / 2);
        const ang = strand * Math.PI + idx * 0.65 + t * 7.5;
        const r = 0.55 + t * 1.35;
        const h = 0.25 + idx * 0.42 + t * 2.1;
        blades[i].position.set(Math.cos(ang) * r, h, Math.sin(ang) * r);
        blades[i].rotation.y = -ang;
        blades[i].rotation.z += dt * 7;
        const s = Math.max(0.01, fade * 1.15);
        blades[i].scale.set(s * 0.55, s * 1.45, s * 0.35);
      }
      bladeMatA.opacity = 0.92 * fade;
      bladeMatB.opacity = 0.9 * fade;
    };
  }

  private buildVoid(
    root: THREE.Group,
    primary: THREE.Color,
    bright: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    const portalMat = makeMat(primary, 0.92, THREE.DoubleSide);
    const outerTorusMat = makeMat(bright, 0.92);
    const beamMat = makeMat(primary, 0.78, THREE.DoubleSide);
    const shardMat = makeMat(bright, 0.95);
    disposables.push(portalMat, outerTorusMat, beamMat, shardMat);

    const portal = new THREE.Mesh(this.ringGeo, portalMat);
    portal.position.y = 0.06;
    const torusA = new THREE.Mesh(this.torusGeo, outerTorusMat);
    torusA.rotation.x = Math.PI / 2;
    torusA.position.y = 0.22;
    const torusB = new THREE.Mesh(this.torusGeo, portalMat);
    torusB.position.y = 1.15;

    const beamGeo = new THREE.CylinderGeometry(0.24, 0.58, 7.5, 16, 1, true);
    disposables.push(beamGeo);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.y = 3.75;
    root.add(portal, torusA, torusB, beam);

    const shards: THREE.Mesh[] = [];
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(this.octaGeo, shardMat);
      root.add(s);
      shards.push(s);
    }

    return (t, dt) => {
      const pulse = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      const fade = Math.max(0, 1 - Math.max(0, (t - 0.35) / 0.65));

      portal.scale.setScalar(0.6 + Math.pow(t, 0.55) * 2.9);
      portalMat.opacity = 0.9 * fade;

      torusA.rotation.z += dt * 9;
      torusA.scale.setScalar(0.5 + pulse * 1.55);
      outerTorusMat.opacity = 0.92 * fade;

      torusB.rotation.x += dt * 7;
      torusB.rotation.y -= dt * 8;
      torusB.scale.setScalar(0.45 + pulse * 1.15);

      beam.scale.set(0.4 + pulse * 0.95, 1, 0.4 + pulse * 0.95);
      beamMat.opacity = 0.72 * fade;

      for (let i = 0; i < shards.length; i++) {
        const ang = (i / shards.length) * Math.PI * 2 - t * 6.5;
        const r = 0.65 + pulse * 1.35;
        const h = 0.4 + t * 2.4 + Math.sin(i * 1.7 + t * 9) * 0.25;
        shards[i].position.set(Math.cos(ang) * r, h, Math.sin(ang) * r);
        shards[i].rotation.x += dt * 10;
        shards[i].scale.setScalar(Math.max(0.01, fade * 0.85));
      }
    };
  }

  private buildSolar(
    root: THREE.Group,
    primary: THREE.Color,
    bright: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    const coreMat = makeMat(0xfffbeb, 0.95);
    const coronaMat = makeMat(primary, 0.88);
    const rayMat = makeMat(bright, 0.92);
    const ringMat = makeMat(primary, 0.92, THREE.DoubleSide);
    disposables.push(coreMat, coronaMat, rayMat, ringMat);

    const core = new THREE.Mesh(this.sphereGeo, coreMat);
    core.position.y = 0.75;
    const corona = new THREE.Mesh(this.sphereGeo, coronaMat);
    corona.position.y = 0.75;
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.06;
    root.add(core, corona, ring);

    const rays: THREE.Mesh[] = [];
    const rayAngles: number[] = [];
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(this.coneGeo, rayMat);
      const ang = (i / 10) * Math.PI * 2;
      rayAngles.push(ang);
      m.rotation.z = -Math.PI / 2.4;
      m.rotation.y = ang;
      root.add(m);
      rays.push(m);
    }

    return (t) => {
      const burst = Math.sin(Math.min(1, t * 1.25) * Math.PI);
      const fade = Math.max(0, 1 - Math.max(0, (t - 0.3) / 0.7));

      core.scale.setScalar(0.5 + burst * 1.35);
      coreMat.opacity = Math.max(0, (1 - t * 1.3) * 0.95);

      corona.scale.setScalar(0.75 + t * 2.15);
      coronaMat.opacity = 0.75 * fade;

      ring.scale.setScalar(0.6 + Math.pow(t, 0.58) * 3.6);
      ringMat.opacity = Math.max(0, (1 - t) * 0.92);

      for (let i = 0; i < rays.length; i++) {
        const ang = rayAngles[i] + t * 1.6;
        const dist = 0.45 + t * 1.65;
        rays[i].position.set(Math.cos(ang) * dist, 0.75 + t * 0.55, Math.sin(ang) * dist);
        rays[i].rotation.y = -ang;
        const s = Math.max(0.01, fade);
        rays[i].scale.set(0.32 * s, (0.4 + burst * 1.15) * s, 0.32 * s);
      }
      rayMat.opacity = 0.92 * fade;
    };
  }

  private buildFrost(
    root: THREE.Group,
    primary: THREE.Color,
    bright: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    const iceMatA = makeMat(bright, 0.92);
    const iceMatB = makeMat(primary, 0.88);
    const ringMat = makeMat(bright, 0.92, THREE.DoubleSide);
    disposables.push(iceMatA, iceMatB, ringMat);

    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.06;
    root.add(ring);

    const spikes: THREE.Mesh[] = [];
    const angles: number[] = [];
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(this.octaGeo, i % 2 === 0 ? iceMatA : iceMatB);
      const ang = (i / 8) * Math.PI * 2;
      angles.push(ang);
      root.add(m);
      spikes.push(m);
    }

    const centerSpire = new THREE.Mesh(this.octaGeo, iceMatA);
    centerSpire.position.y = 0.9;
    root.add(centerSpire);

    return (t) => {
      const pop = Math.min(1, t / 0.18);
      const fade = Math.max(0, 1 - Math.max(0, (t - 0.42) / 0.58));

      ring.scale.setScalar(0.55 + Math.pow(t, 0.6) * 3.1);
      ringMat.opacity = Math.max(0, (1 - t) * 0.92);

      centerSpire.scale.set(0.85 * pop, 3.2 * pop * (0.7 + 0.3 * fade), 0.85 * pop);
      centerSpire.rotation.y = t * 2.4;

      for (let i = 0; i < spikes.length; i++) {
        const ang = angles[i];
        const dist = 0.45 + pop * 0.72 + t * 0.45;
        spikes[i].position.set(
          Math.cos(ang) * dist,
          0.35 + pop * 0.5,
          Math.sin(ang) * dist,
        );
        spikes[i].rotation.y = -ang;
        spikes[i].rotation.z = -0.45;
        spikes[i].scale.set(0.55 * pop, 2.1 * pop, 0.55 * pop);
      }
      iceMatA.opacity = 0.92 * fade;
      iceMatB.opacity = 0.88 * fade;
    };
  }

  private buildNova(
    root: THREE.Group,
    primary: THREE.Color,
    bright: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    const ringMatA = makeMat(primary, 0.92);
    const ringMatB = makeMat(bright, 0.92);
    const floorMat = makeMat(primary, 0.88, THREE.DoubleSide);
    disposables.push(ringMatA, ringMatB, floorMat);

    const floorRing = new THREE.Mesh(this.ringGeo, floorMat);
    floorRing.position.y = 0.06;
    const prismA = new THREE.Mesh(this.torusGeo, ringMatA);
    prismA.position.y = 0.95;
    const prismB = new THREE.Mesh(this.torusGeo, ringMatB);
    prismB.position.y = 0.95;
    prismB.rotation.y = Math.PI / 2;
    root.add(floorRing, prismA, prismB);

    const stars: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const s = new THREE.Mesh(this.octaGeo, i % 2 === 0 ? ringMatB : ringMatA);
      root.add(s);
      stars.push(s);
    }

    return (t, dt) => {
      const swell = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      const fade = Math.max(0, 1 - Math.max(0, (t - 0.35) / 0.65));

      floorRing.scale.setScalar(0.5 + Math.pow(t, 0.6) * 3.3);
      floorMat.opacity = Math.max(0, (1 - t) * 0.88);

      prismA.rotation.x += dt * 9;
      prismA.rotation.y += dt * 6;
      prismA.scale.setScalar(0.4 + swell * 1.55);

      prismB.rotation.z -= dt * 10;
      prismB.rotation.x -= dt * 5;
      prismB.scale.setScalar(0.35 + swell * 1.45);

      ringMatA.opacity = 0.92 * fade;
      ringMatB.opacity = 0.92 * fade;

      for (let i = 0; i < stars.length; i++) {
        const ang = (i / stars.length) * Math.PI * 2 + t * 5.2;
        const dist = 0.4 + t * 2.35;
        const rise = 0.45 + Math.sin(Math.min(1, t * 1.2) * Math.PI) * 1.75;
        stars[i].position.set(Math.cos(ang) * dist, rise, Math.sin(ang) * dist);
        stars[i].rotation.x += dt * 11;
        stars[i].scale.setScalar(Math.max(0.01, fade * 0.88));
      }
    };
  }

  private buildCelestial(
    root: THREE.Group,
    _primary: THREE.Color,
    _bright: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    const pillarGeo = new THREE.CylinderGeometry(0.42, 0.72, 10.5, 20, 1, true);
    const innerPillarGeo = new THREE.CylinderGeometry(0.18, 0.28, 10.5, 16, 1, true);
    disposables.push(pillarGeo, innerPillarGeo);

    const pillarMat = makeMat(0xfef3c7, 0.76, THREE.DoubleSide);
    const innerMat = makeMat(0xffffff, 0.95, THREE.DoubleSide);
    const haloMat = makeMat(0xf59e0b, 0.92);
    const floorMat = makeMat(0xfde68a, 0.92, THREE.DoubleSide);
    disposables.push(pillarMat, innerMat, haloMat, floorMat);

    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.y = 5.25;
    const inner = new THREE.Mesh(innerPillarGeo, innerMat);
    inner.position.y = 5.25;
    const haloA = new THREE.Mesh(this.torusGeo, haloMat);
    haloA.rotation.x = Math.PI / 2;
    const haloB = new THREE.Mesh(this.torusGeo, innerMat);
    haloB.rotation.x = Math.PI / 2;
    const floorRing = new THREE.Mesh(this.ringGeo, floorMat);
    floorRing.position.y = 0.06;
    root.add(pillar, inner, haloA, haloB, floorRing);

    return (t) => {
      const fade = Math.max(0, 1 - Math.max(0, (t - 0.32) / 0.68));
      const grow = Math.min(1, t / 0.14);

      pillar.scale.set(0.6 + t * 0.75, grow, 0.6 + t * 0.75);
      pillarMat.opacity = 0.72 * fade;
      inner.scale.set(0.7 + t * 0.3, grow, 0.7 + t * 0.3);
      innerMat.opacity = 0.95 * fade;

      haloA.position.y = Math.max(0.18, 4.2 * (1 - Math.pow(t, 0.65)));
      haloA.scale.setScalar(0.75 + t * 1.65);
      haloMat.opacity = 0.92 * fade;

      haloB.position.y = 0.25 + t * 2.8;
      haloB.scale.setScalar(0.5 + t * 1.9);

      floorRing.scale.setScalar(0.55 + Math.pow(t, 0.6) * 3.5);
      floorMat.opacity = Math.max(0, (1 - t) * 0.92);
    };
  }

  private buildEclipse(
    root: THREE.Group,
    _primary: THREE.Color,
    _bright: THREE.Color,
    disposables: DisposableResource[],
  ): (t: number, dt: number) => void {
    const voidMat = makeMat(0x0f172a, 0.96);
    const coronaMat = makeMat(0xf59e0b, 0.95);
    const darkRingMat = makeMat(0x1e293b, 0.92, THREE.DoubleSide);
    const rimRingMat = makeMat(0xe2e8f0, 0.92, THREE.DoubleSide);
    disposables.push(voidMat, coronaMat, darkRingMat, rimRingMat);

    const orb = new THREE.Mesh(this.sphereGeo, voidMat);
    orb.position.y = 0.82;
    const corona = new THREE.Mesh(this.torusGeo, coronaMat);
    corona.position.y = 0.82;
    const darkRing = new THREE.Mesh(this.ringGeo, darkRingMat);
    darkRing.position.y = 0.06;
    const rimRing = new THREE.Mesh(this.ringGeo, rimRingMat);
    rimRing.position.y = 0.09;
    root.add(orb, corona, darkRing, rimRing);

    return (t, dt) => {
      const fade = Math.max(0, 1 - Math.max(0, (t - 0.38) / 0.62));
      // Brief implosion pinch then explosive eclipse release
      const orbScale =
        t < 0.24
          ? 1.5 - (t / 0.24) * 0.75
          : 0.75 + ((t - 0.24) / 0.76) * 1.45;
      orb.scale.setScalar(orbScale);
      voidMat.opacity = 0.95 * fade;

      corona.rotation.x += dt * 6;
      corona.rotation.y += dt * 8;
      corona.scale.setScalar(0.55 + Math.pow(t, 0.55) * 1.9);
      coronaMat.opacity = 0.95 * fade;

      darkRing.scale.setScalar(0.5 + Math.pow(t, 0.58) * 3.7);
      darkRingMat.opacity = Math.max(0, (1 - t) * 0.9);

      rimRing.scale.setScalar(0.4 + Math.pow(t, 0.62) * 3.1);
      rimRingMat.opacity = Math.max(0, (1 - t) * 0.92);
    };
  }

  public update(dt: number): boolean {
    if (this.active.length === 0) return false;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const fx = this.active[i];
      fx.elapsed += dt;
      const t = Math.min(1, fx.elapsed / fx.duration);
      fx.updateFn(t, dt);
      if (fx.elapsed >= fx.duration) {
        this.destroyEffect(fx);
        this.active.splice(i, 1);
      }
    }
    return this.active.length > 0;
  }

  public clear(): void {
    for (const fx of this.active) {
      this.destroyEffect(fx);
    }
    this.active.length = 0;
  }

  private destroyEffect(fx: ActiveCaptureEffect): void {
    this.group.remove(fx.root);
    for (const d of fx.disposables) {
      d.dispose();
    }
    fx.disposables.length = 0;
  }

  public dispose(): void {
    this.clear();
    this.ringGeo.dispose();
    this.sphereGeo.dispose();
    this.octaGeo.dispose();
    this.coneGeo.dispose();
    this.torusGeo.dispose();
    this.cylinderOpenGeo.dispose();
  }
}
