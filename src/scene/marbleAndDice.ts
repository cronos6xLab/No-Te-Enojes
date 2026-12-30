import * as THREE from 'three';
import type { ColorPaletteEntry } from '../game/types';
import { getHexLuminance, MARBLE_PALETTE } from '../game/types';
import {
  createColoredDiceMaterials,
  createContactShadowTexture,
} from './textures';

export interface MarbleVisual {
  root: THREE.Group;
  body: THREE.Group;
  shadow: THREE.Mesh;
  ring: THREE.Mesh;
  marbleId: string;
  playerId: string;
}

export class MarbleAssetFactory {
  private sphereGeo: THREE.SphereGeometry;
  private coreGeo: THREE.TorusGeometry;
  private shadowGeo: THREE.CircleGeometry;
  private ringGeo: THREE.RingGeometry;
  private shadowTex: THREE.CanvasTexture;
  private outerMats = new Map<string, THREE.MeshPhysicalMaterial>();
  private coreMats = new Map<string, THREE.MeshStandardMaterial>();
  private shadowMat: THREE.MeshBasicMaterial;
  private isSoftwareGl: boolean;

  constructor(marbleRadius: number, isSoftwareGl: boolean) {
    this.isSoftwareGl = isSoftwareGl;
    this.sphereGeo = new THREE.SphereGeometry(marbleRadius, 24, 18);
    this.coreGeo = new THREE.TorusGeometry(marbleRadius * 0.44, marbleRadius * 0.14, 10, 18);
    this.shadowGeo = new THREE.CircleGeometry(marbleRadius * 1.18, 20);
    this.shadowGeo.rotateX(-Math.PI / 2);

    this.ringGeo = new THREE.RingGeometry(marbleRadius * 1.18, marbleRadius * 1.48, 28);
    this.ringGeo.rotateX(-Math.PI / 2);

    this.shadowTex = createContactShadowTexture();
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
  }

  private getMaterials(palette: ColorPaletteEntry, colorKey: string) {
    let outer = this.outerMats.get(colorKey);
    let core = this.coreMats.get(colorKey);
    if (!outer || !core) {
      const lum = getHexLuminance(palette.hex);
      const isOpaqueTone = lum > 0.78 || lum < 0.04;
      // Rich artisan glass marble look with clearcoat + jewel depth
      outer = new THREE.MeshPhysicalMaterial({
        color: palette.hex,
        roughness: 0.1,
        metalness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.06,
        reflectivity: 0.9,
        envMapIntensity: 0.78,
        transparent: true,
        opacity: isOpaqueTone ? 0.98 : 0.93,
      });
      core = new THREE.MeshStandardMaterial({
        color: palette.coreHex,
        emissive: palette.coreHex,
        emissiveIntensity: 0.22,
        roughness: 0.35,
        metalness: 0.2,
      });
      this.outerMats.set(colorKey, outer);
      this.coreMats.set(colorKey, core);
    }
    return { outer, core };
  }

  public createMarble(
    marbleId: string,
    playerId: string,
    palette: ColorPaletteEntry,
    colorKey: string,
    seedIndex: number,
  ): MarbleVisual {
    const { outer, core } = this.getMaterials(palette, colorKey);

    const root = new THREE.Group();
    const body = new THREE.Group();

    // 1. Primary silhouette: glossy glass marble sphere
    const sphere = new THREE.Mesh(this.sphereGeo, outer);
    sphere.castShadow = !this.isSoftwareGl;
    sphere.receiveShadow = !this.isSoftwareGl;
    sphere.userData = { interactType: 'marble', marbleId, playerId };
    body.add(sphere);

    // 2. Secondary artisan detail: swirled cat's-eye core ribbon inside the marble
    const swirl = new THREE.Mesh(this.coreGeo, core);
    swirl.rotation.set(
      0.6 + seedIndex * 0.45,
      0.9 + seedIndex * 0.7,
      0.3 + seedIndex * 0.3,
    );
    swirl.scale.set(1, 0.55, 1.15);
    body.add(swirl);

    // 3. Highlighted selection ring (visible when marble has a legal move!)
    const ringMat = new THREE.MeshBasicMaterial({
      color: palette.ringHex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.y = 0.025;
    ring.visible = false;

    // 4. Soft grounded contact shadow
    const shadow = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    shadow.position.y = 0.02;

    root.add(shadow);
    root.add(ring);
    root.add(body);

    return { root, body, shadow, ring, marbleId, playerId };
  }

  public dispose(): void {
    this.sphereGeo.dispose();
    this.coreGeo.dispose();
    this.shadowGeo.dispose();
    this.ringGeo.dispose();
    this.shadowTex.dispose();
    this.shadowMat.dispose();
    for (const m of this.outerMats.values()) m.dispose();
    for (const m of this.coreMats.values()) m.dispose();
  }
}

export class ColoredDieRig {
  public root: THREE.Group;
  public cubeGroup: THREE.Group;
  public cubeMesh: THREE.Mesh;
  public shadowMesh: THREE.Mesh;
  private geo: THREE.BoxGeometry;
  private innerGeo: THREE.SphereGeometry;
  private shadowGeo: THREE.CircleGeometry;
  private shadowTex: THREE.CanvasTexture;
  private shadowMat: THREE.MeshBasicMaterial;
  private materialsByColor = new Map<string, THREE.MeshPhysicalMaterial[]>();
  private currentColorKey = 'red';
  private anisotropy: number;

  constructor(anisotropy: number, isSoftwareGl: boolean) {
    this.anisotropy = anisotropy;
    this.root = new THREE.Group();
    this.cubeGroup = new THREE.Group();

    const size = 0.76;
    this.geo = new THREE.BoxGeometry(size, size, size);
    // Subtle corner-rounded core sphere blends seams nicely at grazing angles
    this.innerGeo = new THREE.SphereGeometry(size * 0.54, 16, 12);

    const initialMats = this.getColorMaterials(MARBLE_PALETTE.red, 'red');
    this.cubeMesh = new THREE.Mesh(this.geo, initialMats);
    this.cubeMesh.castShadow = !isSoftwareGl;
    this.cubeMesh.receiveShadow = !isSoftwareGl;
    this.cubeMesh.userData = { interactType: 'die' };
    this.cubeGroup.add(this.cubeMesh);

    const innerMat = new THREE.MeshStandardMaterial({
      color: MARBLE_PALETTE.red.hex,
      roughness: 0.25,
      metalness: 0.05,
    });
    const innerSphere = new THREE.Mesh(this.innerGeo, innerMat);
    innerSphere.scale.set(0.95, 0.95, 0.95);
    innerSphere.userData = { interactType: 'die', innerMat };
    this.cubeGroup.add(innerSphere);

    this.shadowGeo = new THREE.CircleGeometry(0.58, 20);
    this.shadowGeo.rotateX(-Math.PI / 2);
    this.shadowTex = createContactShadowTexture();
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    this.shadowMesh.position.y = 0.022;

    this.root.add(this.shadowMesh);
    this.root.add(this.cubeGroup);
  }

  private getColorMaterials(
    palette: ColorPaletteEntry,
    colorKey: string,
  ): THREE.MeshPhysicalMaterial[] {
    let mats = this.materialsByColor.get(colorKey);
    if (!mats) {
      mats = createColoredDiceMaterials(palette, this.anisotropy);
      this.materialsByColor.set(colorKey, mats);
    }
    return mats;
  }

  public setColor(palette: ColorPaletteEntry, colorKey: string): void {
    if (this.currentColorKey === colorKey) return;
    this.currentColorKey = colorKey;
    this.cubeMesh.material = this.getColorMaterials(palette, colorKey);
    const inner = this.cubeGroup.children[1] as THREE.Mesh | undefined;
    if (inner && inner.material instanceof THREE.MeshStandardMaterial) {
      inner.material.color.set(palette.hex);
    }
  }

  public dispose(): void {
    this.geo.dispose();
    this.innerGeo.dispose();
    this.shadowGeo.dispose();
    this.shadowTex.dispose();
    this.shadowMat.dispose();
    for (const mats of this.materialsByColor.values()) {
      for (const m of mats) {
        m.map?.dispose();
        m.dispose();
      }
    }
  }
}

interface SparkParticle {
  active: boolean;
  life: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
}

/**
 * Zero-GC pooled particle burst system backed by a single InstancedMesh.
 */
export class ParticlePool {
  public mesh: THREE.InstancedMesh;
  private particles: SparkParticle[] = [];
  private capacity = 48;
  private dummy = new THREE.Object3D();
  private tempColor = new THREE.Color();
  private geo: THREE.OctahedronGeometry;
  private mat: THREE.MeshStandardMaterial;

  constructor() {
    this.geo = new THREE.OctahedronGeometry(0.085, 0);
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.25,
      metalness: 0.2,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, this.capacity);
    this.mesh.frustumCulled = false;

    for (let i = 0; i < this.capacity; i++) {
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 0.5,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        scale: 0,
      });
      this.dummy.scale.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  public burst(x: number, y: number, z: number, hexColor: string, count = 18): void {
    this.tempColor.set(hexColor);
    let spawned = 0;
    for (let i = 0; i < this.capacity && spawned < count; i++) {
      const p = this.particles[i];
      if (!p.active) {
        const ang = (spawned / count) * Math.PI * 2 + Math.random() * 0.4;
        const speed = 1.6 + Math.random() * 2.4;
        p.active = true;
        p.life = 0;
        p.maxLife = 0.48 + Math.random() * 0.34;
        p.x = x;
        p.y = y + 0.15;
        p.z = z;
        p.vx = Math.cos(ang) * speed;
        p.vy = 2.6 + Math.random() * 2.5;
        p.vz = Math.sin(ang) * speed;
        p.scale = 0.75 + Math.random() * 0.7;
        this.mesh.setColorAt(i, this.tempColor);
        spawned++;
      }
    }
    if (this.mesh.instanceColor) {
      this.mesh.instanceColor.needsUpdate = true;
    }
  }

  public update(dt: number): boolean {
    let anyActive = false;
    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.dummy.position.set(0, -10, 0);
        this.dummy.scale.set(0, 0, 0);
        this.dummy.updateMatrix();
        this.mesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      anyActive = true;
      p.vy -= 9.5 * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.5, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const t = 1 - p.life / p.maxLife;
      const s = p.scale * t;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.life * 7, p.life * 5, 0);
      this.dummy.scale.set(s, s, s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    return anyActive;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
  }
}
