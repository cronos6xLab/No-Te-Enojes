import * as THREE from 'three';
import { getHexLuminance } from '../game/types';
import type { BoardFinish, ColorPaletteEntry } from '../game/types';

export interface FinishTextureSet {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughness: number;
  metalness: number;
  plinthColor: number;
  holeInteriorColor: number;
  holeRimColor: number;
  accentBrassColor: number;
}

export function createBoardFinishTextures(
  finish: BoardFinish,
  anisotropy: number,
): FinishTextureSet {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;

  if (finish === 'birch') {
    // Seamless warm Nordic birch / maple craft wood (zero UV seam)
    cctx.fillStyle = '#D9BE94';
    cctx.fillRect(0, 0, size, size);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 2) {
      const alpha = 0.055 + (Math.sin((y / size) * Math.PI * 16) * 0.5 + 0.5) * 0.055;
      cctx.strokeStyle =
        y % 6 === 0
          ? `rgba(128, 92, 48, ${alpha.toFixed(3)})`
          : `rgba(166, 130, 82, ${(alpha * 0.72).toFixed(3)})`;
      cctx.lineWidth = 1.3;
      cctx.beginPath();
      for (let x = 0; x <= size; x += 32) {
        const t = (x / size) * Math.PI * 2;
        const dy = Math.sin(t + y * 0.012) * 3.5 + Math.cos(t * 2 - y * 0.02) * 1.4;
        if (x === 0) cctx.moveTo(x, y + dy);
        else cctx.lineTo(x, y + dy);
      }
      cctx.stroke();

      bctx.strokeStyle =
        y % 4 === 0 ? 'rgba(155,155,155,0.22)' : 'rgba(100,100,100,0.18)';
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(size, y);
      bctx.stroke();
    }
  } else if (finish === 'walnut') {
    // Seamless rich dark studio walnut wood (zero UV seam)
    cctx.fillStyle = '#533827';
    cctx.fillRect(0, 0, size, size);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 2) {
      const alpha = 0.075 + (Math.sin((y / size) * Math.PI * 14) * 0.5 + 0.5) * 0.07;
      cctx.strokeStyle =
        y % 5 === 0
          ? `rgba(26, 15, 9, ${alpha.toFixed(3)})`
          : `rgba(112, 78, 52, ${(alpha * 0.65).toFixed(3)})`;
      cctx.lineWidth = 1.5;
      cctx.beginPath();
      for (let x = 0; x <= size; x += 32) {
        const t = (x / size) * Math.PI * 2;
        const dy = Math.sin(t + y * 0.015) * 4.2 + Math.cos(t * 2 + y * 0.01) * 1.6;
        if (x === 0) cctx.moveTo(x, y + dy);
        else cctx.lineTo(x, y + dy);
      }
      cctx.stroke();

      bctx.strokeStyle =
        y % 4 === 0 ? 'rgba(160,160,160,0.25)' : 'rgba(95,95,95,0.2)';
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(size, y);
      bctx.stroke();
    }
  } else if (finish === 'terracotta') {
    // Warm artisanal mahogany / terracotta stained wood grain
    cctx.fillStyle = '#863B2C';
    cctx.fillRect(0, 0, size, size);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 2) {
      const alpha = 0.065 + (Math.sin((y / size) * Math.PI * 15) * 0.5 + 0.5) * 0.06;
      cctx.strokeStyle =
        y % 5 === 0
          ? `rgba(54, 18, 12, ${alpha.toFixed(3)})`
          : `rgba(176, 94, 72, ${(alpha * 0.65).toFixed(3)})`;
      cctx.lineWidth = 1.4;
      cctx.beginPath();
      for (let x = 0; x <= size; x += 32) {
        const t = (x / size) * Math.PI * 2;
        const dy = Math.sin(t + y * 0.013) * 3.8 + Math.cos(t * 2 + y * 0.011) * 1.5;
        if (x === 0) cctx.moveTo(x, y + dy);
        else cctx.lineTo(x, y + dy);
      }
      cctx.stroke();

      bctx.strokeStyle =
        y % 4 === 0 ? 'rgba(156,156,156,0.22)' : 'rgba(98,98,98,0.18)';
      bctx.beginPath();
      bctx.moveTo(0, y);
      bctx.lineTo(size, y);
      bctx.stroke();
    }
  } else if (finish === 'slate') {
    // Matte architectural charcoal slate stone with subtle mineral grain
    cctx.fillStyle = '#2B323C';
    cctx.fillRect(0, 0, size, size);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 3200; i++) {
      const x = (i * 113) % size;
      const y = (i * 67 + Math.floor(i / 5)) % size;
      cctx.fillStyle =
        i % 3 === 0 ? 'rgba(255,255,255,0.032)' : 'rgba(8,12,18,0.055)';
      cctx.fillRect(x, y, 3, 2);
      bctx.fillStyle = i % 2 === 0 ? 'rgba(146,146,146,0.18)' : 'rgba(110,110,110,0.18)';
      bctx.fillRect(x, y, 2, 2);
    }
  } else if (finish === 'emerald') {
    // Classic game-table deep emerald satin wood / lacquer
    cctx.fillStyle = '#18543F';
    cctx.fillRect(0, 0, size, size);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 3) {
      const alpha = 0.045 + (Math.sin((y / size) * Math.PI * 18) * 0.5 + 0.5) * 0.04;
      cctx.strokeStyle =
        y % 6 === 0
          ? `rgba(8, 36, 26, ${alpha.toFixed(3)})`
          : `rgba(54, 136, 104, ${(alpha * 0.65).toFixed(3)})`;
      cctx.lineWidth = 1.2;
      cctx.beginPath();
      cctx.moveTo(0, y);
      cctx.lineTo(size, y);
      cctx.stroke();
    }
    for (let i = 0; i < 2000; i++) {
      const x = (i * 89) % size;
      const y = (i * 59 + Math.floor(i / 7)) % size;
      bctx.fillStyle = i % 2 === 0 ? 'rgba(140,140,140,0.14)' : 'rgba(116,116,116,0.14)';
      bctx.fillRect(x, y, 2, 2);
    }
  } else if (finish === 'cobalt') {
    // Deep royal marine blue satin lacquer
    cctx.fillStyle = '#1B3662';
    cctx.fillRect(0, 0, size, size);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let y = 0; y < size; y += 3) {
      const alpha = 0.045 + (Math.sin((y / size) * Math.PI * 16) * 0.5 + 0.5) * 0.04;
      cctx.strokeStyle =
        y % 6 === 0
          ? `rgba(10, 22, 46, ${alpha.toFixed(3)})`
          : `rgba(68, 114, 178, ${(alpha * 0.6).toFixed(3)})`;
      cctx.lineWidth = 1.2;
      cctx.beginPath();
      cctx.moveTo(0, y);
      cctx.lineTo(size, y);
      cctx.stroke();
    }
    for (let i = 0; i < 2000; i++) {
      const x = (i * 101) % size;
      const y = (i * 47 + Math.floor(i / 6)) % size;
      bctx.fillStyle = i % 2 === 0 ? 'rgba(138,138,138,0.13)' : 'rgba(118,118,118,0.13)';
      bctx.fillRect(x, y, 2, 2);
    }
  } else {
    // Seamless satin frosted white acrylic
    cctx.fillStyle = '#F5F4F0';
    cctx.fillRect(0, 0, size, size);

    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 2400; i++) {
      const x = (i * 97) % size;
      const y = (i * 53 + Math.floor(i / 6)) % size;
      bctx.fillStyle = i % 2 === 0 ? 'rgba(138,138,138,0.16)' : 'rgba(118,118,118,0.16)';
      bctx.fillRect(x, y, 2, 2);
    }
  }

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;
  colorMap.repeat.set(0.08, 0.08);
  colorMap.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(0.08, 0.08);
  bumpMap.anisotropy = anisotropy;

  if (finish === 'acrylic') {
    return {
      colorMap,
      bumpMap,
      roughness: 0.24,
      metalness: 0.02,
      plinthColor: 0xd6d3cd,
      holeInteriorColor: 0xdcdad4,
      holeRimColor: 0xe7e5e0,
      accentBrassColor: 0xc8a45c,
    };
  }
  if (finish === 'walnut') {
    return {
      colorMap,
      bumpMap,
      roughness: 0.44,
      metalness: 0.04,
      plinthColor: 0x2b1c14,
      holeInteriorColor: 0x2a1b12,
      holeRimColor: 0x6b4d39,
      accentBrassColor: 0xd9b566,
    };
  }
  if (finish === 'terracotta') {
    return {
      colorMap,
      bumpMap,
      roughness: 0.42,
      metalness: 0.04,
      plinthColor: 0x4c1f16,
      holeInteriorColor: 0x4e2118,
      holeRimColor: 0xa45746,
      accentBrassColor: 0xe0bd72,
    };
  }
  if (finish === 'slate') {
    return {
      colorMap,
      bumpMap,
      roughness: 0.56,
      metalness: 0.08,
      plinthColor: 0x161a20,
      holeInteriorColor: 0x171b21,
      holeRimColor: 0x485260,
      accentBrassColor: 0xd6b672,
    };
  }
  if (finish === 'emerald') {
    return {
      colorMap,
      bumpMap,
      roughness: 0.36,
      metalness: 0.04,
      plinthColor: 0x0d3023,
      holeInteriorColor: 0x0e3325,
      holeRimColor: 0x2e755c,
      accentBrassColor: 0xe0c074,
    };
  }
  if (finish === 'cobalt') {
    return {
      colorMap,
      bumpMap,
      roughness: 0.34,
      metalness: 0.06,
      plinthColor: 0x0f203d,
      holeInteriorColor: 0x102240,
      holeRimColor: 0x35588c,
      accentBrassColor: 0xe2c278,
    };
  }
  return {
    colorMap,
    bumpMap,
    roughness: 0.48,
    metalness: 0.03,
    plinthColor: 0xb79b73,
    holeInteriorColor: 0xb99c74,
    holeRimColor: 0xd9c29e,
    accentBrassColor: 0xb88f44,
  };
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const cx = size / 2;
  const grad = ctx.createRadialGradient(cx, cx, size * 0.06, cx, cx, size * 0.5);
  grad.addColorStop(0, 'rgba(24, 20, 16, 0.52)');
  grad.addColorStop(0.55, 'rgba(24, 20, 16, 0.20)');
  grad.addColorStop(1, 'rgba(24, 20, 16, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const PIP_COORDS: Record<number, Array<[number, number]>> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.26, 0.26],
    [0.5, 0.5],
    [0.74, 0.74],
  ],
  4: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  5: [
    [0.26, 0.26],
    [0.74, 0.26],
    [0.5, 0.5],
    [0.26, 0.74],
    [0.74, 0.74],
  ],
  6: [
    [0.27, 0.24],
    [0.73, 0.24],
    [0.27, 0.5],
    [0.73, 0.5],
    [0.27, 0.76],
    [0.73, 0.76],
  ],
};

function drawDieFace(
  value: number,
  palette: ColorPaletteEntry,
  anisotropy: number,
): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Base die body color
  ctx.fillStyle = palette.hex;
  ctx.fillRect(0, 0, size, size);

  // Subtle recessed inner bevel highlight
  ctx.strokeStyle =
    getHexLuminance(palette.hex) > 0.62
      ? 'rgba(15, 23, 42, 0.12)'
      : 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, size - 20, size - 20);

  // Soft center sheen
  const sheen = ctx.createRadialGradient(
    size * 0.36,
    size * 0.34,
    size * 0.05,
    size * 0.5,
    size * 0.5,
    size * 0.65,
  );
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.08)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, size, size);

  // Pips
  const pips = PIP_COORDS[value] ?? PIP_COORDS[1];
  const r = size * 0.086;
  for (const [nx, ny] of pips) {
    const px = nx * size;
    const py = ny * size;

    // Subtle inset rim shadow
    ctx.beginPath();
    ctx.arc(px, py + 2, r + 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fill();

    // Pip fill
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = palette.pipHex;
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

/**
 * BoxGeometry face order:
 *  0: +X -> 2
 *  1: -X -> 5
 *  2: +Y -> 1
 *  3: -Y -> 6
 *  4: +Z -> 3
 *  5: -Z -> 4
 */
export function createColoredDiceMaterials(
  palette: ColorPaletteEntry,
  anisotropy: number,
): THREE.MeshPhysicalMaterial[] {
  const faceValues = [2, 5, 1, 6, 3, 4];
  return faceValues.map((val) => {
    const map = drawDieFace(val, palette, anisotropy);
    return new THREE.MeshPhysicalMaterial({
      map,
      roughness: 0.22,
      metalness: 0.05,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
  });
}

/**
 * Returns the quaternion that rotates the die so `value` (1..6) faces strictly +Y (UP).
 */
export function getDiceUpQuaternion(value: number): THREE.Quaternion {
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'XYZ');
  switch (value) {
    case 1: // +Y is already up
      euler.set(0, 0, 0);
      break;
    case 6: // -Y up
      euler.set(Math.PI, 0, 0);
      break;
    case 2: // +X up -> rotate +90deg around Z
      euler.set(0, 0, Math.PI / 2);
      break;
    case 5: // -X up -> rotate -90deg around Z
      euler.set(0, 0, -Math.PI / 2);
      break;
    case 3: // +Z up -> rotate -90deg around X
      euler.set(-Math.PI / 2, 0, 0);
      break;
    case 4: // -Z up -> rotate +90deg around X
      euler.set(Math.PI / 2, 0, 0);
      break;
    default:
      euler.set(0, 0, 0);
  }
  q.setFromEuler(euler);
  return q;
}
