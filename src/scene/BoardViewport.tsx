import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  buildBoardLayout,
  getHoleWorldPosition,
} from '../game/boardGeometry';
import type { BoardLayout, Point2D } from '../game/boardGeometry';
import { getDistinctTacticalMoves } from '../game/engine';
import { soundEngine } from '../game/sound';
import type {
  BoardArms,
  BoardFinish,
  GameState,
  MoveOption,
} from '../game/types';
import { getPlayerColorKey, resolvePlayerPalette } from '../game/types';
import { buildBoardRig } from './boardMesh';
import type { BuiltBoardRig } from './boardMesh';
import {
  computeAnimationEvents,
  createInitialAnimationTracker,
} from './animationSync';
import type { AnimationTrackerState } from './animationSync';
import { CaptureVfxManager } from './captureVfx';
import {
  ColoredDieRig,
  MarbleAssetFactory,
  ParticlePool,
} from './marbleAndDice';
import type { MarbleVisual } from './marbleAndDice';
import { getDiceUpQuaternion } from './textures';

export type CameraPreset = 'classic' | 'top' | 'player';

interface BoardViewportProps {
  gameState: GameState;
  localPlayerId: string | null;
  cameraPreset: CameraPreset;
  isTitleScreen: boolean;
  hasSidePanel: boolean;
  hoveredMoveId: string | null;
  selectedMarbleId: string | null;
  onHoverMove: (moveId: string | null) => void;
  onSelectMarble: (marbleId: string | null) => void;
  onRollDice: () => void;
  onSelectMove: (moveId: string) => void;
}

interface ActiveHopAnim {
  marbleId: string;
  waypoints: Point2D[];
  stepIndex: number;
  stepProgress: number;
  stepDuration: number;
  delay: number;
  isCaptureReturn: boolean;
  isCenterShortcut: boolean;
  isMetaGoal: boolean;
  onImpact?: () => void;
}

interface ActiveDiceAnim {
  elapsed: number;
  duration: number;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  targetQuat: THREE.Quaternion;
  spinAxis: THREE.Vector3;
  totalSpin: number;
  bounceScale: number;
  value: number;
  rollerColorKey: string;
}

interface TargetMarkerEntry {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  discMesh: THREE.Mesh;
  ghostMesh: THREE.Mesh;
  tubeMesh: THREE.Mesh | null;
  beadsGroup: THREE.Group | null;
  moveId: string;
  marbleId: string;
  baseScale: number;
}

// Reusable scratch math objects (Zero GC inside render loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();
const _pointer = new THREE.Vector2();
const _upAxis = new THREE.Vector3(0, 1, 0);

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function getMoveAccentHex(move: MoveOption, playerRingHex: string): string {
  if (move.capturesMarbleId) return '#EF4444';
  if (move.kind === 'enter_center' || move.kind === 'exit_center') return '#F59E0B';
  if (move.kind === 'enter_meta') return '#10B981';
  return playerRingHex;
}

export function BoardViewport({
  gameState,
  localPlayerId,
  cameraPreset,
  isTitleScreen,
  hasSidePanel,
  hoveredMoveId,
  selectedMarbleId,
  onHoverMove,
  onSelectMarble,
  onRollDice,
  onSelectMove,
}: BoardViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);

  // Store latest React state/callbacks in refs so WebGLRenderer mounts ONCE
  const stateRef = useRef(gameState);
  const localIdRef = useRef(localPlayerId);
  const presetRef = useRef(cameraPreset);
  const titleRef = useRef(isTitleScreen);
  const sidePanelRef = useRef(hasSidePanel);
  const hoveredMoveRef = useRef(hoveredMoveId);
  const selectedMarbleRef = useRef(selectedMarbleId);
  const onHoverMoveRef = useRef(onHoverMove);
  const onSelectMarbleRef = useRef(onSelectMarble);
  const onRollRef = useRef(onRollDice);
  const onMoveRef = useRef(onSelectMove);

  const syncTriggerRef = useRef<(() => void) | null>(null);
  const previewTriggerRef = useRef<(() => void) | null>(null);
  const cameraTriggerRef = useRef<(() => void) | null>(null);

  stateRef.current = gameState;
  localIdRef.current = localPlayerId;
  presetRef.current = cameraPreset;
  titleRef.current = isTitleScreen;
  sidePanelRef.current = hasSidePanel;
  hoveredMoveRef.current = hoveredMoveId;
  selectedMarbleRef.current = selectedMarbleId;
  onHoverMoveRef.current = onHoverMove;
  onSelectMarbleRef.current = onSelectMarble;
  onRollRef.current = onRollDice;
  onMoveRef.current = onSelectMove;

  useEffect(() => {
    syncTriggerRef.current?.();
  }, [gameState, localPlayerId, isTitleScreen]);

  useEffect(() => {
    previewTriggerRef.current?.();
  }, [hoveredMoveId, selectedMarbleId]);

  useEffect(() => {
    cameraTriggerRef.current?.();
  }, [cameraPreset, gameState.boardArms, isTitleScreen, hasSidePanel]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf3f0ea);
    scene.fog = new THREE.Fog(0xf3f0ea, 95, 175);

    const camera = new THREE.PerspectiveCamera(38, width / height, 0.2, 220);
    camera.position.set(0, 17.5, 16.5);

    const isCompactMobile = Math.min(width, height) < 768;
    const useShadows = !isSoftwareGl && !isCompactMobile;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(
      isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio, isCompactMobile ? 1.5 : 2),
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
    renderer.shadowMap.enabled = useShadows;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.cursor = 'grab';
    container.appendChild(renderer.domElement);

    const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    // Mandatory studio environment reflection for crisp glass marbles & brass rings
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;
    pmrem.dispose();

    // Warm/cool architectural studio 3-point lighting
    const hemiLight = new THREE.HemisphereLight(0xf6f8fc, 0xcabfae, 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.38);
    keyLight.position.set(11, 21, 12);
    if (useShadows) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -15;
      keyLight.shadow.camera.right = 15;
      keyLight.shadow.camera.top = 15;
      keyLight.shadow.camera.bottom = -15;
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = 48;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xdce8f8, 0.55);
    rimLight.position.set(-14, 12, -14);
    scene.add(rimLight);

    // Subtle studio tabletop surface below board (warm limestone matte plane)
    const tableGeo = new THREE.CircleGeometry(46, 48);
    tableGeo.rotateX(-Math.PI / 2);
    const tableMat = new THREE.MeshStandardMaterial({
      color: 0xeeebe4,
      roughness: 0.92,
      metalness: 0.0,
    });
    const tableMesh = new THREE.Mesh(tableGeo, tableMat);
    tableMesh.position.y = 0;
    tableMesh.receiveShadow = useShadows;
    scene.add(tableMesh);

    const BOARD_CENTER = new THREE.Vector3(0, 0.45, 0);

    // OrbitControls — always orbits strictly around the exact geometric center of the board!
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.minPolarAngle = 0.14;
    controls.maxPolarAngle = Math.PI / 2.25;
    controls.minDistance = 8.5;
    controls.maxDistance = 80;
    controls.target.copy(BOARD_CENTER);

    let cameraTargetPos = new THREE.Vector3(0, 17.5, 16.5);
    const cameraLookTarget = BOARD_CENTER.clone();
    let currentViewOffsetX = 0;
    let currentViewOffsetY = 0;
    let targetViewOffsetX = 0;
    let targetViewOffsetY = 0;
    let cameraTransitionActive = false;

    const handleControlStart = () => {
      cameraTransitionActive = false;
    };
    const handleControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('change', handleControlChange);

    // Dynamic Scene Containers
    const boardContainer = new THREE.Group();
    scene.add(boardContainer);

    const marblesContainer = new THREE.Group();
    scene.add(marblesContainer);

    const targetsContainer = new THREE.Group();
    scene.add(targetsContainer);

    const pathsContainer = new THREE.Group();
    scene.add(pathsContainer);

    const captureVfx = new CaptureVfxManager(isSoftwareGl);
    scene.add(captureVfx.group);

    const particlePool = new ParticlePool();
    scene.add(particlePool.mesh);

    const dieRig = new ColoredDieRig(maxAnisotropy, isSoftwareGl);
    scene.add(dieRig.root);

    let currentBoardRig: BuiltBoardRig | null = null;
    let currentArms: BoardArms | null = null;
    let currentFinish: BoardFinish | null = null;
    let currentPlayerSig = '';
    let layout: BoardLayout = buildBoardLayout(stateRef.current.boardArms);

    const marbleFactory = new MarbleAssetFactory(layout.dims.marbleRadius, isSoftwareGl);
    const marbleVisuals = new Map<string, MarbleVisual>();

    // Shared geometries for destination beacons & hop beads
    const targetRingGeo = new THREE.RingGeometry(0.21, 0.39, 28);
    targetRingGeo.rotateX(-Math.PI / 2);
    const targetDiscGeo = new THREE.CircleGeometry(0.21, 20);
    targetDiscGeo.rotateX(-Math.PI / 2);
    const targetHitGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.62, 14);
    const ghostSphereGeo = new THREE.SphereGeometry(layout.dims.marbleRadius * 0.84, 16, 12);
    const hopBeadGeo = new THREE.SphereGeometry(0.085, 10, 8);

    const targetEntries: TargetMarkerEntry[] = [];
    const targetHitMeshes: THREE.Mesh[] = [];
    const pathDisposables: Array<{ dispose: () => void }> = [];
    let currentPreviewSig = '';

    const activeHops = new Map<string, ActiveHopAnim>();
    let activeDiceAnim: ActiveDiceAnim | null = null;
    let animTracker: AnimationTrackerState = createInitialAnimationTracker();
    let cameraTrauma = 0;
    let canvasHoverActive = false;

    // Software-WebGL-safe scheduling (on-demand when idle, afterDraw when animating)
    let frameId = 0;
    let disposed = false;
    let renderScheduled = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastFrameTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function getTopY(): number {
      return layout.dims.boardHeight + 0.05;
    }

    function getDieRestPositionForArm(armIndex: number): THREE.Vector3 {
      // Rest the colored die cleanly inside the hub wedge between the player's arm and corner
      // so it NEVER covers the Centro hole, any Meta lane hole, or any Inner Corner hole!
      const baseAngle = layout.armAngles[armIndex] ?? layout.armAngles[0] ?? 0;
      const wedgeAngle = baseAngle + Math.PI / layout.dims.arms;
      const dist = layout.dims.rCorner * 0.52;
      return new THREE.Vector3(
        Math.sin(wedgeAngle) * dist,
        getTopY(),
        -Math.cos(wedgeAngle) * dist,
      );
    }

    function getDieRestPosition(): THREE.Vector3 {
      const st = stateRef.current;
      const activePlayer = st.players[st.currentPlayerIndex];
      return getDieRestPositionForArm(activePlayer?.armIndex ?? 0);
    }

    function applyCameraViewOffset(ox: number, oy: number) {
      const w = Math.max(1, container?.clientWidth || window.innerWidth);
      const h = Math.max(1, container?.clientHeight || window.innerHeight);
      if (Math.abs(ox) < 0.5 && Math.abs(oy) < 0.5) {
        camera.clearViewOffset();
      } else {
        camera.setViewOffset(w, h, ox, oy, w, h);
      }
    }

    function computeDesiredCamera(): {
      pos: THREE.Vector3;
      target: THREE.Vector3;
      viewOffsetX: number;
      viewOffsetY: number;
    } {
      const st = stateRef.current;
      const preset = presetRef.current;
      const showSide = sidePanelRef.current;
      const w = container?.clientWidth || window.innerWidth;
      const h = container?.clientHeight || window.innerHeight;
      const aspect = w / Math.max(1, h);
      const isPortrait = aspect < 0.92;
      const isDesktopSide = w >= 1024;

      // Slightly wider vertical FOV on portrait phones so the full board fits closer & larger
      const desiredFov = isPortrait ? 45 : 38;
      if (camera.fov !== desiredFov) {
        camera.fov = desiredFov;
        camera.updateProjectionMatrix();
      }

      const boardRatio = layout.dims.rArmEnd / 8.5;
      const tanHalfV = Math.tan(THREE.MathUtils.degToRad(desiredFov) / 2);
      const tanHalfH = tanHalfV * aspect;

      // Ensure full horizontal span of the board fits comfortably inside narrow portrait screens
      const boardWorldRadius = layout.dims.rArmEnd + 1.05;
      const minPortraitDist = isPortrait
        ? boardWorldRadius / Math.max(0.14, tanHalfH * 0.92)
        : 0;
      const baseClassicDist = 27.9 * boardRatio;
      const portraitFactor = isPortrait
        ? Math.max(1.08, minPortraitDist / baseClassicDist)
        : aspect < 1.15
          ? 1.15 / Math.max(0.75, aspect)
          : 1;
      const scale = boardRatio * portraitFactor;

      if (showSide) {
        if (isDesktopSide) {
          // Shift frustum horizontally so the board frames to the right of the side panel
          // while OrbitControls rotates 100% around the exact board center (0, 0.45, 0)
          const sideScale = boardRatio * 1.18;
          return {
            pos: new THREE.Vector3(
              4.2 * sideScale,
              18.5 * sideScale,
              16.5 * sideScale,
            ),
            target: BOARD_CENTER.clone(),
            viewOffsetX: -Math.round(Math.min(230, w * 0.145)),
            viewOffsetY: 0,
          };
        }

        // Mobile / tablet portrait bottom-sheet framing via off-axis frustum shift:
        // frames the board cleanly in the upper visible band while keeping rotation strictly central!
        const mobileScale = scale * (isPortrait ? 1.13 : 1.08);
        return {
          pos: new THREE.Vector3(0, 21.8 * mobileScale, 16.2 * mobileScale),
          target: BOARD_CENTER.clone(),
          viewOffsetX: 0,
          viewOffsetY: Math.round(h * (isPortrait ? 0.305 : 0.14)),
        };
      }

      if (preset === 'top') {
        const topDist = isPortrait
          ? Math.max(26.5 * boardRatio, boardWorldRadius / Math.max(0.14, tanHalfH * 0.94))
          : 26.5 * scale;
        return {
          pos: new THREE.Vector3(0, topDist, 0.01),
          target: BOARD_CENTER.clone(),
          viewOffsetX: 0,
          viewOffsetY: Math.round(h * (isPortrait ? 0.04 : 0.025)),
        };
      }

      if (preset === 'player') {
        const focusPlayer =
          st.players.find((p) => p.id === localIdRef.current) ??
          st.players[st.currentPlayerIndex] ??
          st.players[0];
        const ang = focusPlayer ? layout.armAngles[focusPlayer.armIndex] ?? 0 : 0;
        const r = 18.8 * scale;
        return {
          pos: new THREE.Vector3(Math.sin(ang) * r, 16.4 * scale, -Math.cos(ang) * r),
          target: BOARD_CENTER.clone(),
          viewOffsetX: 0,
          viewOffsetY: Math.round(h * 0.02),
        };
      }

      // Classic balanced 3/4 tabletop angle framed cleanly between top HUD and bottom dock
      return {
        pos: new THREE.Vector3(
          0,
          (isPortrait ? 22.4 : 20.6) * scale,
          (isPortrait ? 16.6 : 18.8) * scale,
        ),
        target: BOARD_CENTER.clone(),
        viewOffsetX: 0,
        viewOffsetY: Math.round(h * (isPortrait ? 0.042 : 0.028)),
      };
    }

    function applyCameraPreset(immediate = false) {
      const { pos, target, viewOffsetX, viewOffsetY } = computeDesiredCamera();
      cameraTargetPos.copy(pos);
      cameraLookTarget.copy(target);
      targetViewOffsetX = viewOffsetX;
      targetViewOffsetY = viewOffsetY;
      if (immediate || isSoftwareGl) {
        camera.position.copy(pos);
        controls.target.copy(target);
        currentViewOffsetX = viewOffsetX;
        currentViewOffsetY = viewOffsetY;
        applyCameraViewOffset(currentViewOffsetX, currentViewOffsetY);
        controls.update();
        cameraTransitionActive = false;
      } else {
        cameraTransitionActive = true;
      }
      if (container) {
        container.dataset.orbitTarget = `${controls.target.x.toFixed(2)},${controls.target.y.toFixed(2)},${controls.target.z.toFixed(2)}`;
      }
      requestRender();
    }

    function rebuildBoardIfNeeded(st: GameState) {
      const playerSig = st.players
        .map((p) => `${p.armIndex}:${getPlayerColorKey(p)}`)
        .join('|');
      if (
        currentArms === st.boardArms &&
        currentFinish === st.boardFinish &&
        currentPlayerSig === playerSig &&
        currentBoardRig
      ) {
        return;
      }

      if (currentBoardRig) {
        boardContainer.remove(currentBoardRig.group);
        currentBoardRig.dispose();
        currentBoardRig = null;
      }

      currentArms = st.boardArms;
      currentFinish = st.boardFinish;
      currentPlayerSig = playerSig;
      layout = buildBoardLayout(st.boardArms);

      currentBoardRig = buildBoardRig(
        layout,
        st.players,
        st.boardFinish,
        maxAnisotropy,
        isSoftwareGl,
      );
      boardContainer.add(currentBoardRig.group);
    }

    function clearMovePreviews() {
      for (const entry of targetEntries) {
        targetsContainer.remove(entry.group);
        entry.group.traverse((child) => {
          if (child instanceof THREE.Mesh && child.material instanceof THREE.Material) {
            child.material.dispose();
          }
        });
      }
      targetEntries.length = 0;
      targetHitMeshes.length = 0;

      while (pathsContainer.children.length > 0) {
        pathsContainer.remove(pathsContainer.children[0]);
      }
      for (const d of pathDisposables) {
        d.dispose();
      }
      pathDisposables.length = 0;
      currentPreviewSig = '';
    }

    /**
     * Zero-allocation hover/selection highlight pass: updates existing material opacity,
     * emissive intensity, scale, and step-bead visibility in place without touching GPU buffers.
     */
    function updateMovePreviewHighlights(st: GameState) {
      const active = st.players[st.currentPlayerIndex];
      const isLocalTurn =
        st.status === 'playing' &&
        st.turnPhase === 'choosing_move' &&
        active != null &&
        !active.isBot &&
        (localIdRef.current === null || active.id === localIdRef.current);

      const selMarbleId = selectedMarbleRef.current;
      const hovMoveId = hoveredMoveRef.current;
      const hoveredMove = hovMoveId
        ? st.validMoves.find((m) => m.id === hovMoveId) ?? null
        : null;

      const movableMarbleIds = new Set(
        isLocalTurn ? st.validMoves.map((m) => m.marbleId) : [],
      );
      for (const [mId, vis] of marbleVisuals.entries()) {
        const isMovable = movableMarbleIds.has(mId);
        vis.ring.visible = isMovable;
        if (isMovable && vis.ring.material instanceof THREE.MeshBasicMaterial) {
          const isFocusedMarble =
            selMarbleId === mId || hoveredMove?.marbleId === mId;
          const isDimmed =
            (selMarbleId != null && selMarbleId !== mId) ||
            (hoveredMove != null &&
              hoveredMove.marbleId !== mId &&
              selMarbleId == null);
          vis.ring.material.opacity = isFocusedMarble
            ? 1.0
            : isDimmed
              ? 0.38
              : 0.88;
          const ringScale = isFocusedMarble ? 1.24 : 1.0;
          vis.ring.scale.set(ringScale, ringScale, ringScale);
        }
      }

      const hasFocus = Boolean(hoveredMove || selMarbleId);
      for (const entry of targetEntries) {
        const isFocused =
          (hoveredMove != null && hoveredMove.id === entry.moveId) ||
          (hoveredMove == null &&
            selMarbleId != null &&
            entry.marbleId === selMarbleId);

        entry.baseScale = isFocused ? 1.18 : 1.0;
        entry.ringMesh.scale.set(entry.baseScale, entry.baseScale, entry.baseScale);

        if (entry.ringMesh.material instanceof THREE.MeshBasicMaterial) {
          entry.ringMesh.material.opacity = isFocused
            ? 0.98
            : hasFocus
              ? 0.36
              : 0.88;
        }
        if (entry.discMesh.material instanceof THREE.MeshBasicMaterial) {
          entry.discMesh.material.opacity = isFocused
            ? 0.32
            : hasFocus
              ? 0.1
              : 0.2;
        }
        if (entry.ghostMesh.material instanceof THREE.MeshStandardMaterial) {
          entry.ghostMesh.material.emissiveIntensity = isFocused ? 0.45 : 0.22;
          entry.ghostMesh.material.opacity = isFocused
            ? 0.72
            : hasFocus
              ? 0.2
              : 0.44;
        }
        if (
          entry.tubeMesh &&
          entry.tubeMesh.material instanceof THREE.MeshBasicMaterial
        ) {
          entry.tubeMesh.material.opacity = isFocused
            ? 0.92
            : hasFocus
              ? 0.18
              : 0.56;
        }
        if (entry.beadsGroup) {
          entry.beadsGroup.visible = isFocused;
        }
      }
    }

    function rebuildMovePreviews(st: GameState) {
      const active = st.players[st.currentPlayerIndex];
      const isLocalTurn =
        st.status === 'playing' &&
        st.turnPhase === 'choosing_move' &&
        active != null &&
        !active.isBot &&
        (localIdRef.current === null || active.id === localIdRef.current);

      const selMarbleId = selectedMarbleRef.current;
      const previewMoves =
        isLocalTurn && st.validMoves.length > 0
          ? getDistinctTacticalMoves(st.validMoves, selMarbleId)
          : [];

      const nextSig = isLocalTurn
        ? `${st.boardArms}|${st.turnCount}|${st.diceRollSeq}|${st.lastMove?.seq ?? 0}|${active?.id ?? ''}|${selMarbleId ?? ''}|${previewMoves.map((m) => m.id).join(',')}`
        : 'none';

      // Fast path: if the set of displayed moves did NOT change, skip all GPU allocations!
      if (nextSig === currentPreviewSig) {
        updateMovePreviewHighlights(st);
        return;
      }

      clearMovePreviews();
      currentPreviewSig = nextSig;

      if (!isLocalTurn || previewMoves.length === 0 || !active) {
        updateMovePreviewHighlights(st);
        return;
      }

      const topY = getTopY();
      const marbleRadius = layout.dims.marbleRadius;
      const playerRingHex = resolvePlayerPalette(active).ringHex;

      for (const mv of previewMoves) {
        const accentHex = getMoveAccentHex(mv, playerRingHex);

        // 1. Destination Beacon (outer halo + inner disc + translucent ghost marble + generous hit cylinder)
        const destPt = getHoleWorldPosition(
          layout,
          active.armIndex,
          mv.toZone,
          mv.toIndex,
        );
        const beaconGroup = new THREE.Group();
        beaconGroup.position.set(destPt.x, topY, destPt.z);

        const ringMat = new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        });
        const ringMesh = new THREE.Mesh(targetRingGeo, ringMat);
        ringMesh.position.y = 0.034;
        beaconGroup.add(ringMesh);

        const discMat = new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.2,
          depthWrite: false,
        });
        const discMesh = new THREE.Mesh(targetDiscGeo, discMat);
        discMesh.position.y = 0.031;
        beaconGroup.add(discMesh);

        const ghostMat = new THREE.MeshStandardMaterial({
          color: accentHex,
          emissive: accentHex,
          emissiveIntensity: 0.22,
          roughness: 0.25,
          metalness: 0.08,
          transparent: true,
          opacity: 0.44,
          depthWrite: false,
        });
        const ghostMesh = new THREE.Mesh(ghostSphereGeo, ghostMat);
        ghostMesh.position.y = marbleRadius * 1.15;
        beaconGroup.add(ghostMesh);

        const hitMat = new THREE.MeshBasicMaterial({
          visible: false,
        });
        const hitMesh = new THREE.Mesh(targetHitGeo, hitMat);
        hitMesh.position.y = 0.26;
        hitMesh.userData = {
          interactType: 'target',
          moveId: mv.id,
          marbleId: mv.marbleId,
        };
        beaconGroup.add(hitMesh);

        targetsContainer.add(beaconGroup);
        targetHitMeshes.push(hitMesh);

        // 2. Curved 3D Trajectory Arc from marble start through hop waypoints to destination
        const fromPt = getHoleWorldPosition(
          layout,
          active.armIndex,
          mv.fromZone,
          mv.fromIndex,
        );
        const waypointPts: Point2D[] = [
          fromPt,
          ...mv.path.map((wp) =>
            getHoleWorldPosition(layout, active.armIndex, wp.zone, wp.index),
          ),
        ];

        const curvePoints: THREE.Vector3[] = [];
        const isBigJump =
          mv.kind === 'exit_base' ||
          mv.kind === 'enter_center' ||
          mv.kind === 'exit_center';
        const hopHeight = isBigJump ? 0.92 : 0.34;

        for (let i = 0; i < waypointPts.length - 1; i++) {
          const a = waypointPts[i];
          const b = waypointPts[i + 1];
          if (i === 0) {
            curvePoints.push(new THREE.Vector3(a.x, topY + marbleRadius * 0.95, a.z));
          }
          const midX = (a.x + b.x) * 0.5;
          const midZ = (a.z + b.z) * 0.5;
          curvePoints.push(new THREE.Vector3(midX, topY + marbleRadius + hopHeight, midZ));
          curvePoints.push(new THREE.Vector3(b.x, topY + marbleRadius * 0.95, b.z));
        }

        let tubeMesh: THREE.Mesh | null = null;
        if (curvePoints.length >= 2) {
          const curve = new THREE.CatmullRomCurve3(curvePoints);
          const tubularSegments = Math.min(36, Math.max(12, waypointPts.length * 8));
          const tubeGeo = new THREE.TubeGeometry(curve, tubularSegments, 0.044, 6, false);
          const tubeMat = new THREE.MeshBasicMaterial({
            color: accentHex,
            transparent: true,
            opacity: 0.56,
            depthWrite: false,
          });
          pathDisposables.push(tubeGeo, tubeMat);
          tubeMesh = new THREE.Mesh(tubeGeo, tubeMat);
          pathsContainer.add(tubeMesh);
        }

        // 3. Intermediate step beads (created once, toggled cleanly on hover!)
        let beadsGroup: THREE.Group | null = null;
        if (waypointPts.length > 2) {
          beadsGroup = new THREE.Group();
          beadsGroup.visible = false;
          const beadMat = new THREE.MeshBasicMaterial({
            color: accentHex,
            transparent: true,
            opacity: 0.92,
            depthWrite: false,
          });
          pathDisposables.push(beadMat);
          for (let i = 1; i < waypointPts.length - 1; i++) {
            const p = waypointPts[i];
            const bead = new THREE.Mesh(hopBeadGeo, beadMat);
            bead.position.set(p.x, topY + 0.12, p.z);
            beadsGroup.add(bead);
          }
          pathsContainer.add(beadsGroup);
        }

        targetEntries.push({
          group: beaconGroup,
          hitMesh,
          ringMesh,
          discMesh,
          ghostMesh,
          tubeMesh,
          beadsGroup,
          moveId: mv.id,
          marbleId: mv.marbleId,
          baseScale: 1.0,
        });
      }

      updateMovePreviewHighlights(st);
    }

    function syncMarblesAndAnimations() {
      const st = stateRef.current;
      rebuildBoardIfNeeded(st);

      const animEvents = computeAnimationEvents(animTracker, st);
      animTracker = animEvents.nextTracker;

      if (animEvents.resetAnimations) {
        activeHops.clear();
        captureVfx.clear();
        activeDiceAnim = null;
        if (container) {
          container.dataset.lastDiceSeq = '0';
          container.dataset.lastHopSeq = '0';
          container.dataset.lastCaptureVfx = '';
        }
      }

      const topY = getTopY();
      const marbleRadius = layout.dims.marbleRadius;

      const playerMap = new Map(st.players.map((p) => [p.id, p]));
      const activeIds = new Set(st.marbles.map((m) => m.id));

      // Remove marbles no longer in state
      for (const [id, vis] of marbleVisuals.entries()) {
        if (!activeIds.has(id)) {
          marblesContainer.remove(vis.root);
          if (vis.ring.material instanceof THREE.Material) {
            vis.ring.material.dispose();
          }
          marbleVisuals.delete(id);
          activeHops.delete(id);
        }
      }

      // Trigger hop animation whenever a new move occurred on ANY board (3B/4B/5B/6B/8B)
      if (animEvents.triggerMove) {
        const ev = animEvents.triggerMove;
        const mover = playerMap.get(ev.playerId);
        const hopStepDuration = isSoftwareGl ? 0.13 : 0.15;
        let moverStepCount = 1;
        if (mover) {
          const waypoints: Point2D[] = [
            getHoleWorldPosition(
              layout,
              mover.armIndex,
              ev.move.fromZone,
              ev.move.fromIndex,
            ),
            ...ev.move.path.map((wp) =>
              getHoleWorldPosition(layout, mover.armIndex, wp.zone, wp.index),
            ),
          ];
          if (waypoints.length >= 2) {
            moverStepCount = waypoints.length - 1;
            activeHops.set(ev.move.marbleId, {
              marbleId: ev.move.marbleId,
              waypoints,
              stepIndex: 0,
              stepProgress: 0,
              stepDuration: hopStepDuration,
              delay: 0,
              isCaptureReturn: false,
              isCenterShortcut:
                ev.move.kind === 'enter_center' || ev.move.kind === 'exit_center',
              isMetaGoal: ev.move.kind === 'enter_meta',
            });
            if (container) {
              container.dataset.lastHopSeq = String(ev.seq);
            }
            soundEngine.playMarbleHop(0);
          }
        }

        if (ev.capturedMarble) {
          const victimOwner = playerMap.get(ev.capturedMarble.playerId);
          if (victimOwner) {
            const fromPt = getHoleWorldPosition(
              layout,
              victimOwner.armIndex,
              ev.capturedMarble.fromZone,
              ev.capturedMarble.fromIndex,
            );
            const toPt = getHoleWorldPosition(
              layout,
              victimOwner.armIndex,
              'base',
              ev.capturedMarble.toBaseIndex,
            );
            const impactDelay = isSoftwareGl
              ? 0
              : Math.min(0.38, Math.max(0, (moverStepCount - 1) * hopStepDuration * 0.72));
            const vfxScale = Math.max(0.92, layout.dims.rArmEnd / 8.0);
            const attackerPalette = resolvePlayerPalette(
              ev.playerColor,
              ev.playerCustomHex,
            );
            const victimPalette = resolvePlayerPalette(victimOwner);

            const triggerCaptureImpact = () => {
              const style = captureVfx.spawn(
                fromPt.x,
                topY,
                fromPt.z,
                ev.playerColor,
                ev.playerCustomHex,
                vfxScale,
              );
              particlePool.burst(
                fromPt.x,
                topY + 0.32,
                fromPt.z,
                attackerPalette.hex,
                16,
              );
              particlePool.burst(
                fromPt.x,
                topY + 0.28,
                fromPt.z,
                victimPalette.hex,
                14,
              );
              cameraTrauma = 0.62;
              soundEngine.playCapture(style);
              if (container) {
                container.dataset.lastCaptureVfx = `${style}:${ev.seq}`;
              }
            };

            if (impactDelay <= 0) {
              triggerCaptureImpact();
            }

            activeHops.set(ev.capturedMarble.marbleId, {
              marbleId: ev.capturedMarble.marbleId,
              waypoints: [fromPt, toPt],
              stepIndex: 0,
              stepProgress: 0,
              stepDuration: isSoftwareGl ? 0.24 : 0.5,
              delay: impactDelay,
              isCaptureReturn: true,
              isCenterShortcut: false,
              isMetaGoal: false,
              onImpact: impactDelay > 0 ? triggerCaptureImpact : undefined,
            });
          }
        } else if (ev.move.kind === 'enter_center' || ev.move.kind === 'exit_center') {
          const dest = getHoleWorldPosition(
            layout,
            mover?.armIndex ?? 0,
            ev.move.toZone,
            ev.move.toIndex,
          );
          particlePool.burst(dest.x, topY + 0.25, dest.z, '#EAB308', 14);
          soundEngine.playCenterShortcut();
        } else if (ev.move.kind === 'enter_meta') {
          const dest = getHoleWorldPosition(
            layout,
            mover?.armIndex ?? 0,
            ev.move.toZone,
            ev.move.toIndex,
          );
          particlePool.burst(
            dest.x,
            topY + 0.25,
            dest.z,
            resolvePlayerPalette(ev.playerColor, ev.playerCustomHex).hex,
            16,
          );
          soundEngine.playMetaGoal();
        }

        if (st.status === 'finished') {
          soundEngine.playVictory();
          particlePool.burst(0, topY + 0.7, 0, '#FACC15', 36);
        }
      }

      // Sync or create each marble visual
      const activePlayer = st.players[st.currentPlayerIndex];

      for (const m of st.marbles) {
        const owner = playerMap.get(m.playerId);
        if (!owner) continue;
        let vis = marbleVisuals.get(m.id);

        const ownerColorKey = getPlayerColorKey(owner);
        // Recreate if color or custom hex changed in lobby / preview
        if (vis && vis.root.userData.colorKey !== ownerColorKey) {
          marblesContainer.remove(vis.root);
          if (vis.ring.material instanceof THREE.Material) {
            vis.ring.material.dispose();
          }
          marbleVisuals.delete(m.id);
          vis = undefined;
        }

        if (!vis) {
          vis = marbleFactory.createMarble(
            m.id,
            m.playerId,
            resolvePlayerPalette(owner),
            ownerColorKey,
            m.marbleIndex,
          );
          vis.root.userData.colorKey = ownerColorKey;
          marblesContainer.add(vis.root);
          marbleVisuals.set(m.id, vis);
        }

        // If hopping just started on this marble, anchor at waypoint[0] to prevent any 1-frame snap
        const activeHop = activeHops.get(m.id);
        if (activeHop) {
          if (activeHop.stepIndex === 0 && activeHop.stepProgress === 0) {
            const startPt = activeHop.waypoints[0];
            vis.root.position.set(startPt.x, topY, startPt.z);
            vis.body.position.set(0, marbleRadius * 0.92, 0);
          }
        } else {
          const pt = getHoleWorldPosition(layout, owner.armIndex, m.zone, m.index);
          vis.root.position.set(pt.x, topY, pt.z);
          vis.body.position.set(0, marbleRadius * 0.92, 0);
          vis.body.scale.set(1, 1, 1);
          vis.shadow.scale.set(1, 1, 1);
        }
      }

      // Trigger 3D die toss animation in the roller's exact color & arm wedge on EVERY board
      if (animEvents.triggerDiceRoll) {
        const rollEv = animEvents.triggerDiceRoll;
        const restPos = getDieRestPositionForArm(rollEv.rollerArmIndex);
        const armAngle = layout.armAngles[rollEv.rollerArmIndex] ?? 0;
        const boardScale = Math.max(1, layout.dims.rArmEnd / 7.2);
        const tossOffset = 1.15 * boardScale;
        const startPos = new THREE.Vector3(
          restPos.x + Math.sin(armAngle) * tossOffset,
          topY,
          restPos.z - Math.cos(armAngle) * tossOffset,
        );
        const spinY = Math.random() * Math.PI * 2;
        const qUp = getDiceUpQuaternion(rollEv.value);
        const qSpinY = new THREE.Quaternion().setFromAxisAngle(_upAxis, spinY);
        const finalQuat = qSpinY.multiply(qUp);

        const rollerPalette = resolvePlayerPalette(
          rollEv.rollerColor,
          rollEv.rollerCustomHex,
        );
        const rollerColorKey = getPlayerColorKey({
          color: rollEv.rollerColor,
          customHex: rollEv.rollerCustomHex,
        });
        dieRig.setColor(rollerPalette, rollerColorKey);
        activeDiceAnim = {
          elapsed: 0,
          duration: isSoftwareGl ? 0.36 : 0.64,
          startPos,
          endPos: restPos.clone(),
          targetQuat: finalQuat,
          spinAxis: new THREE.Vector3(1.1, 0.7, 0.9).normalize(),
          totalSpin: Math.PI * 4.5,
          bounceScale: boardScale,
          value: rollEv.value,
          rollerColorKey,
        };
        if (container) {
          container.dataset.lastDiceSeq = String(rollEv.seq);
        }
        soundEngine.playDiceRoll();
      } else if (!activeDiceAnim) {
        const diePalette = resolvePlayerPalette(activePlayer);
        const dieColorKey = getPlayerColorKey(activePlayer);
        dieRig.setColor(diePalette, dieColorKey);
        const restPos = getDieRestPosition();
        dieRig.root.position.copy(restPos);
        dieRig.cubeGroup.position.set(0, 0.38, 0);
        dieRig.cubeGroup.quaternion.copy(getDiceUpQuaternion(st.diceValue));
        dieRig.shadowMesh.scale.set(1, 1, 1);
      }

      rebuildMovePreviews(st);
      requestRender();
    }

    syncTriggerRef.current = syncMarblesAndAnimations;
    previewTriggerRef.current = () => {
      rebuildMovePreviews(stateRef.current);
      requestRender();
    };
    cameraTriggerRef.current = () => applyCameraPreset(false);

    // Initial scene population
    syncMarblesAndAnimations();
    applyCameraPreset(true);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting for hovering and clicking marbles, destination beacons, and the 3D colored die
    const raycaster = new THREE.Raycaster();
    let pointerDownPos = { x: 0, y: 0 };
    let lastHoverCheckMs = 0;

    const getInteractiveHit = (clientX: number, clientY: number) => {
      const st = stateRef.current;
      if (st.status !== 'playing' || titleRef.current) return null;
      const active = st.players[st.currentPlayerIndex];
      if (!active || active.isBot) return null;
      if (localIdRef.current !== null && active.id !== localIdRef.current) return null;

      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointer, camera);

      if (st.turnPhase === 'waiting_roll') {
        const dieHits = raycaster.intersectObject(dieRig.cubeGroup, true);
        if (dieHits.length > 0) return { type: 'die' as const };
        return null;
      }

      if (st.turnPhase === 'choosing_move') {
        const targetHits = raycaster.intersectObjects(targetHitMeshes, false);
        if (targetHits.length > 0) {
          const moveId = targetHits[0].object.userData.moveId as string | undefined;
          if (moveId) return { type: 'target' as const, moveId };
        }

        const marbleMeshes: THREE.Object3D[] = [];
        for (const vis of marbleVisuals.values()) {
          if (vis.ring.visible) marbleMeshes.push(vis.body);
        }
        const marbleHits = raycaster.intersectObjects(marbleMeshes, true);
        if (marbleHits.length > 0) {
          const marbleId = marbleHits[0].object.userData.marbleId as string | undefined;
          if (marbleId) return { type: 'marble' as const, marbleId };
        }
      }

      return null;
    };

    const handlePointerMove = (ev: PointerEvent) => {
      // Never run hover raycasts on touch screens or while dragging OrbitControls
      if (ev.pointerType === 'touch' || ev.buttons !== 0) return;
      const now = performance.now();
      if (now - lastHoverCheckMs < 48) return;
      lastHoverCheckMs = now;

      const hit = getInteractiveHit(ev.clientX, ev.clientY);
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';

      const st = stateRef.current;
      if (hit?.type === 'target') {
        canvasHoverActive = true;
        if (hoveredMoveRef.current !== hit.moveId) {
          onHoverMoveRef.current(hit.moveId);
        }
      } else if (hit?.type === 'marble') {
        const matching = st.validMoves.filter((m) => m.marbleId === hit.marbleId);
        const primary =
          matching.find((m) => m.capturesMarbleId) ??
          matching.find((m) => m.kind === 'enter_center') ??
          matching[0];
        if (primary) {
          canvasHoverActive = true;
          if (hoveredMoveRef.current !== primary.id) {
            onHoverMoveRef.current(primary.id);
          }
        }
      } else if (canvasHoverActive) {
        canvasHoverActive = false;
        if (hoveredMoveRef.current !== null) {
          onHoverMoveRef.current(null);
        }
      }
    };

    const handlePointerDown = (ev: PointerEvent) => {
      pointerDownPos = { x: ev.clientX, y: ev.clientY };
    };

    const handlePointerUp = (ev: PointerEvent) => {
      // Ignore orbit drag releases (slightly more forgiving on touch screens)
      if (
        Math.hypot(ev.clientX - pointerDownPos.x, ev.clientY - pointerDownPos.y) >
        12
      ) {
        return;
      }

      const hit = getInteractiveHit(ev.clientX, ev.clientY);
      if (!hit) {
        if (selectedMarbleRef.current !== null) {
          onSelectMarbleRef.current(null);
        }
        return;
      }

      if (hit.type === 'die') {
        onRollRef.current();
        return;
      }

      if (hit.type === 'target') {
        onMoveRef.current(hit.moveId);
        return;
      }

      if (hit.type === 'marble') {
        const st = stateRef.current;
        const matchingMoves = st.validMoves.filter(
          (m) => m.marbleId === hit.marbleId,
        );
        if (matchingMoves.length === 1) {
          onMoveRef.current(matchingMoves[0].id);
        } else if (matchingMoves.length > 1) {
          // Focus this marble so ALL its possible destinations & arcs light up for exact choice!
          const nextSel =
            selectedMarbleRef.current === hit.marbleId ? null : hit.marbleId;
          onSelectMarbleRef.current(nextSel);
        }
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    // ResizeObserver for clean responsive bounds & portrait framing update
    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      applyCameraPreset(true);
    });
    resizeObserver.observe(container);

    // WebGL context safety & background-tab CPU pause
    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    const onVisibilityChange = () => {
      if (!document.hidden && !disposed) {
        lastFrameTime = performance.now();
        requestRender();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    function stepAnimations(dt: number, elapsedSec: number): boolean {
      let needsAnotherFrame = false;
      const topY = getTopY();
      const marbleRadius = layout.dims.marbleRadius;

      // 1. Subtle turntable drift on Title Screen (GPU only so software WebGL stays snappy)
      if (titleRef.current && !isSoftwareGl) {
        boardContainer.rotation.y = Math.sin(elapsedSec * 0.25) * 0.14;
        marblesContainer.rotation.y = boardContainer.rotation.y;
        targetsContainer.rotation.y = boardContainer.rotation.y;
        pathsContainer.rotation.y = boardContainer.rotation.y;
        captureVfx.group.rotation.y = boardContainer.rotation.y;
        dieRig.root.rotation.y = boardContainer.rotation.y;
        needsAnotherFrame = true;
      } else if (boardContainer.rotation.y !== 0) {
        boardContainer.rotation.y = THREE.MathUtils.damp(
          boardContainer.rotation.y,
          0,
          8,
          dt,
        );
        if (Math.abs(boardContainer.rotation.y) < 0.001) {
          boardContainer.rotation.y = 0;
        } else {
          needsAnotherFrame = true;
        }
        marblesContainer.rotation.y = boardContainer.rotation.y;
        targetsContainer.rotation.y = boardContainer.rotation.y;
        pathsContainer.rotation.y = boardContainer.rotation.y;
        captureVfx.group.rotation.y = boardContainer.rotation.y;
        dieRig.root.rotation.y = boardContainer.rotation.y;
      }

      // 2. Smooth camera preset transition + centered off-axis viewOffset framing
      const offsetDelta =
        Math.abs(currentViewOffsetX - targetViewOffsetX) +
        Math.abs(currentViewOffsetY - targetViewOffsetY);
      if (offsetDelta > 0.35) {
        currentViewOffsetX = THREE.MathUtils.damp(
          currentViewOffsetX,
          targetViewOffsetX,
          8,
          dt,
        );
        currentViewOffsetY = THREE.MathUtils.damp(
          currentViewOffsetY,
          targetViewOffsetY,
          8,
          dt,
        );
        applyCameraViewOffset(currentViewOffsetX, currentViewOffsetY);
        needsAnotherFrame = true;
      } else if (offsetDelta > 0) {
        currentViewOffsetX = targetViewOffsetX;
        currentViewOffsetY = targetViewOffsetY;
        applyCameraViewOffset(currentViewOffsetX, currentViewOffsetY);
      }

      if (cameraTransitionActive) {
        const lambda = 7.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraTargetPos.x, lambda, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraTargetPos.y, lambda, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraTargetPos.z, lambda, dt);
        controls.target.copy(cameraLookTarget);

        if (camera.position.distanceTo(cameraTargetPos) < 0.04) {
          camera.position.copy(cameraTargetPos);
          controls.target.copy(cameraLookTarget);
          cameraTransitionActive = false;
        } else {
          needsAnotherFrame = true;
        }
      }

      // 3. Camera impact shake decay on captures
      if (cameraTrauma > 0.005) {
        cameraTrauma = Math.max(0, cameraTrauma - dt * 1.6);
        const shake = cameraTrauma * cameraTrauma * 0.35;
        camera.position.x += (Math.random() - 0.5) * shake;
        camera.position.y += (Math.random() - 0.5) * shake;
        needsAnotherFrame = true;
      }

      // 4. 3D Colored Die bounce & settle (scaled cleanly for 4B, 5B, 6B, and 8B boards)
      if (activeDiceAnim) {
        const anim = activeDiceAnim;
        anim.elapsed += dt;
        const rawT = Math.min(1, anim.elapsed / anim.duration);
        const easeOut = 1 - Math.pow(1 - rawT, 3);

        _vec3A.lerpVectors(anim.startPos, anim.endPos, easeOut);
        const bounce =
          rawT < 0.62
            ? Math.abs(Math.sin((rawT / 0.62) * Math.PI)) * 1.65 * anim.bounceScale
            : Math.abs(Math.sin(((rawT - 0.62) / 0.38) * Math.PI)) *
              0.42 *
              anim.bounceScale;

        dieRig.root.position.set(_vec3A.x, topY, _vec3A.z);
        dieRig.cubeGroup.position.set(0, 0.38 + bounce, 0);

        const spinRemain = (1 - easeOut) * anim.totalSpin;
        _quatA.setFromAxisAngle(anim.spinAxis, spinRemain);
        _quatB.copy(anim.targetQuat).premultiply(_quatA);
        dieRig.cubeGroup.quaternion.copy(_quatB);

        const shadowScale = Math.max(0.45, 1 - bounce * 0.22);
        dieRig.shadowMesh.scale.set(shadowScale, shadowScale, shadowScale);

        if (rawT >= 1) {
          dieRig.root.position.copy(anim.endPos);
          dieRig.cubeGroup.position.set(0, 0.38, 0);
          dieRig.cubeGroup.quaternion.copy(anim.targetQuat);
          dieRig.shadowMesh.scale.set(1, 1, 1);
          activeDiceAnim = null;
          // If turn already passed to the next player, hand the die cleanly to them after landing
          const cur = stateRef.current;
          const nextActive = cur.players[cur.currentPlayerIndex];
          if (
            cur.status === 'playing' &&
            cur.turnPhase === 'waiting_roll' &&
            nextActive &&
            getPlayerColorKey(nextActive) !== anim.rollerColorKey
          ) {
            dieRig.setColor(
              resolvePlayerPalette(nextActive),
              getPlayerColorKey(nextActive),
            );
            dieRig.root.position.copy(getDieRestPositionForArm(nextActive.armIndex));
            needsAnotherFrame = true;
          }
        } else {
          needsAnotherFrame = true;
        }
      }

      // 5. Fluid Step-by-Step Marble Hops with squash-and-stretch
      const hopBoardScale = Math.max(1, layout.dims.rArmEnd / 7.2);
      for (const [marbleId, hop] of activeHops.entries()) {
        const vis = marbleVisuals.get(marbleId);
        if (!vis) {
          activeHops.delete(marbleId);
          continue;
        }
        if (hop.delay > 0) {
          hop.delay -= dt;
          const holdPt = hop.waypoints[0];
          vis.root.position.set(holdPt.x, topY, holdPt.z);
          vis.body.position.set(0, marbleRadius * 0.92, 0);
          if (hop.delay <= 0) {
            hop.delay = 0;
            if (hop.onImpact) {
              const fn = hop.onImpact;
              hop.onImpact = undefined;
              fn();
            }
          }
          needsAnotherFrame = true;
          continue;
        }
        hop.stepProgress += dt / hop.stepDuration;
        if (hop.stepProgress >= 1) {
          hop.stepIndex += 1;
          hop.stepProgress = 0;
          if (hop.stepIndex >= hop.waypoints.length - 1) {
            const finalPt = hop.waypoints[hop.waypoints.length - 1];
            vis.root.position.set(finalPt.x, topY, finalPt.z);
            vis.body.position.set(0, marbleRadius * 0.92, 0);
            vis.body.scale.set(1, 1, 1);
            vis.shadow.scale.set(1, 1, 1);
            activeHops.delete(marbleId);
            continue;
          } else if (!hop.isCaptureReturn) {
            soundEngine.playMarbleHop(hop.stepIndex);
          }
        }

        const from = hop.waypoints[hop.stepIndex];
        const to = hop.waypoints[hop.stepIndex + 1];
        const t = hop.stepProgress;
        const arcPeak =
          (hop.isCaptureReturn ? 2.6 : hop.isCenterShortcut ? 1.65 : 0.78) *
          hopBoardScale;
        const arcY = Math.sin(t * Math.PI) * arcPeak;

        vis.root.position.set(
          THREE.MathUtils.lerp(from.x, to.x, t),
          topY,
          THREE.MathUtils.lerp(from.z, to.z, t),
        );
        vis.body.position.set(0, marbleRadius * 0.92 + arcY, 0);

        const stretch = 1 + Math.sin(t * Math.PI) * 0.14;
        const squash = 1 / Math.sqrt(stretch);
        vis.body.scale.set(squash, stretch, squash);

        const sScale = Math.max(0.45, 1 - arcY * 0.2);
        vis.shadow.scale.set(sScale, sScale, sScale);
        needsAnotherFrame = true;
      }

      // 6. Subtle elevation cue on hovered/selected movable marbles + pulsing beacons
      const st = stateRef.current;
      const hovMove = hoveredMoveRef.current
        ? st.validMoves.find((m) => m.id === hoveredMoveRef.current) ?? null
        : null;
      const focusedMarbleId = hovMove?.marbleId ?? selectedMarbleRef.current;

      for (const [mId, vis] of marbleVisuals.entries()) {
        if (activeHops.has(mId)) continue;
        const targetLift =
          vis.ring.visible && mId === focusedMarbleId ? 0.15 : 0;
        const desiredY = marbleRadius * 0.92 + targetLift;
        if (Math.abs(vis.body.position.y - desiredY) > 0.003) {
          vis.body.position.y = isSoftwareGl
            ? desiredY
            : THREE.MathUtils.damp(vis.body.position.y, desiredY, 14, dt);
          if (!isSoftwareGl) needsAnotherFrame = true;
        }
      }

      if (!isSoftwareGl && targetEntries.length > 0) {
        const wave = 1 + Math.sin(elapsedSec * 4.5) * 0.09;
        const bob = Math.sin(elapsedSec * 3.8) * 0.065;
        for (const entry of targetEntries) {
          const s = entry.baseScale * wave;
          entry.ringMesh.scale.set(s, s, s);
          entry.ghostMesh.position.y = marbleRadius * 1.18 + bob;
        }
        needsAnotherFrame = true;
      }

      // 7. Per-color 3D capture VFX & pooled particles
      if (captureVfx.update(dt)) {
        needsAnotherFrame = true;
      }
      if (particlePool.update(dt)) {
        needsAnotherFrame = true;
      }

      if (controls.enableDamping) {
        controls.update();
      }

      return needsAnotherFrame;
    }

    function performFrame() {
      if (disposed) return;
      renderScheduled = false;
      renderBusy = true;
      renderDirty = false;

      const now = performance.now();
      const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
      lastFrameTime = now;

      const keepGoing = stepAnimations(dt, now * 0.001);
      renderer.render(scene, camera);
      if (container && currentArms !== null) {
        container.dataset.renderedBoardArms = String(currentArms);
      }

      const finish = () => {
        if (disposed) return;
        renderBusy = false;
        if (keepGoing || renderDirty) {
          requestRender();
        }
      };

      if (isSoftwareGl) {
        afterDraw(finish);
      } else {
        finish();
      }
    }

    function requestRender() {
      if (disposed || document.hidden) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      if (renderScheduled) return;
      const now = performance.now();
      if (now - lastFrameTime > 120) {
        lastFrameTime = now;
      }
      renderScheduled = true;
      frameId = requestAnimationFrame(performFrame);
    }

    requestRender();

    void _vec3B;

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('change', handleControlChange);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      document.removeEventListener('visibilitychange', onVisibilityChange);

      clearMovePreviews();
      if (currentBoardRig) currentBoardRig.dispose();
      marbleFactory.dispose();
      dieRig.dispose();
      captureVfx.dispose();
      particlePool.dispose();
      tableGeo.dispose();
      tableMat.dispose();
      targetRingGeo.dispose();
      targetDiscGeo.dispose();
      targetHitGeo.dispose();
      ghostSphereGeo.dispose();
      hopBeadGeo.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      ref={mountRef}
      data-testid="board-viewport"
      className="fixed inset-0 w-full h-full overflow-hidden touch-none"
    />
  );
}
