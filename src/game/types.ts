export type BoardArms = 3 | 4 | 5 | 6 | 8;

export type BoardFinish =
  | 'birch'
  | 'walnut'
  | 'acrylic'
  | 'slate'
  | 'emerald'
  | 'cobalt'
  | 'terracotta';

export interface BoardFinishOption {
  id: BoardFinish;
  label: string;
  swatchHex: string;
  isDark: boolean;
}

export const BOARD_FINISH_OPTIONS: BoardFinishOption[] = [
  { id: 'birch', label: 'Madera', swatchHex: '#D9BE94', isDark: false },
  { id: 'walnut', label: 'Nogal', swatchHex: '#533827', isDark: true },
  { id: 'acrylic', label: 'Acrílico', swatchHex: '#F3F2EE', isDark: false },
  { id: 'slate', label: 'Pizarra', swatchHex: '#2C333D', isDark: true },
  { id: 'emerald', label: 'Esmeralda', swatchHex: '#1B5E46', isDark: true },
  { id: 'cobalt', label: 'Marino', swatchHex: '#1E3A68', isDark: true },
  { id: 'terracotta', label: 'Caoba', swatchHex: '#8E3E2E', isDark: true },
];

export type MarbleColorId =
  | 'red'
  | 'blue'
  | 'yellow'
  | 'green'
  | 'white'
  | 'black'
  | 'orange'
  | 'purple'
  | 'turquoise'
  | 'pink'
  | 'emerald'
  | 'crimson'
  | 'gold'
  | 'indigo';

export interface ColorPaletteEntry {
  id: MarbleColorId | 'custom';
  nameEs: string;
  hex: string;
  coreHex: string;
  pipHex: string;
  laneHex: string;
  ringHex: string;
  textOnColor: string;
}

export const MARBLE_PALETTE: Record<MarbleColorId, ColorPaletteEntry> = {
  red: {
    id: 'red',
    nameEs: 'Rojo',
    hex: '#D92D20',
    coreHex: '#FCA5A5',
    pipHex: '#FFFBEB',
    laneHex: '#DC2626',
    ringHex: '#EF4444',
    textOnColor: '#FFFFFF',
  },
  blue: {
    id: 'blue',
    nameEs: 'Azul',
    hex: '#2563EB',
    coreHex: '#93C5FD',
    pipHex: '#F8FAFC',
    laneHex: '#2563EB',
    ringHex: '#3B82F6',
    textOnColor: '#FFFFFF',
  },
  yellow: {
    id: 'yellow',
    nameEs: 'Amarillo',
    hex: '#EAB308',
    coreHex: '#FEF08A',
    pipHex: '#1C1917',
    laneHex: '#CA8A04',
    ringHex: '#FACC15',
    textOnColor: '#1C1917',
  },
  green: {
    id: 'green',
    nameEs: 'Verde',
    hex: '#16A34A',
    coreHex: '#86EFAC',
    pipHex: '#F0FDF4',
    laneHex: '#15803D',
    ringHex: '#22C55E',
    textOnColor: '#FFFFFF',
  },
  purple: {
    id: 'purple',
    nameEs: 'Morado',
    hex: '#7C3AED',
    coreHex: '#C4B5FD',
    pipHex: '#F5F3FF',
    laneHex: '#7C3AED',
    ringHex: '#8B5CF6',
    textOnColor: '#FFFFFF',
  },
  orange: {
    id: 'orange',
    nameEs: 'Naranja',
    hex: '#EA580C',
    coreHex: '#FDBA74',
    pipHex: '#FFF7ED',
    laneHex: '#EA580C',
    ringHex: '#F97316',
    textOnColor: '#FFFFFF',
  },
  turquoise: {
    id: 'turquoise',
    nameEs: 'Turquesa',
    hex: '#0D9488',
    coreHex: '#99F6E4',
    pipHex: '#F0FDFA',
    laneHex: '#0F766E',
    ringHex: '#14B8A6',
    textOnColor: '#FFFFFF',
  },
  pink: {
    id: 'pink',
    nameEs: 'Rosa',
    hex: '#DB2777',
    coreHex: '#FBCFE8',
    pipHex: '#FDF2F8',
    laneHex: '#BE185D',
    ringHex: '#EC4899',
    textOnColor: '#FFFFFF',
  },
  emerald: {
    id: 'emerald',
    nameEs: 'Esmeralda',
    hex: '#059669',
    coreHex: '#A7F3D0',
    pipHex: '#ECFDF5',
    laneHex: '#047857',
    ringHex: '#10B981',
    textOnColor: '#FFFFFF',
  },
  crimson: {
    id: 'crimson',
    nameEs: 'Vino',
    hex: '#9F1239',
    coreHex: '#FDA4AF',
    pipHex: '#FFF1F2',
    laneHex: '#881337',
    ringHex: '#E11D48',
    textOnColor: '#FFFFFF',
  },
  gold: {
    id: 'gold',
    nameEs: 'Dorado',
    hex: '#B45309',
    coreHex: '#FDE68A',
    pipHex: '#FFFBEB',
    laneHex: '#92400E',
    ringHex: '#D97706',
    textOnColor: '#FFFFFF',
  },
  indigo: {
    id: 'indigo',
    nameEs: 'Índigo',
    hex: '#4338CA',
    coreHex: '#A5B4FC',
    pipHex: '#EEF2FF',
    laneHex: '#3730A3',
    ringHex: '#6366F1',
    textOnColor: '#FFFFFF',
  },
  white: {
    id: 'white',
    nameEs: 'Blanco',
    hex: '#F5F5F4',
    coreHex: '#CBD5E1',
    pipHex: '#1C1917',
    laneHex: '#E7E5E4',
    ringHex: '#A8A29E',
    textOnColor: '#1C1917',
  },
  black: {
    id: 'black',
    nameEs: 'Negro',
    hex: '#1E293B',
    coreHex: '#64748B',
    pipHex: '#F8FAFC',
    laneHex: '#1E293B',
    ringHex: '#334155',
    textOnColor: '#FFFFFF',
  },
};

export const COLOR_ORDER: MarbleColorId[] = [
  'red',
  'blue',
  'yellow',
  'green',
  'purple',
  'orange',
  'turquoise',
  'pink',
  'emerald',
  'crimson',
  'gold',
  'indigo',
  'white',
  'black',
];

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export function normalizeHexColor(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (!HEX_COLOR_RE.test(withHash)) return null;
  return withHash.toUpperCase();
}

export const MAX_ROOM_NAME_LENGTH = 28;

export function sanitizeRoomName(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_ROOM_NAME_LENGTH);
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g)
    .toString(16)
    .padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`.toUpperCase();
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function mixRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): string {
  return rgbToHex(
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  );
}

/** WCAG relative luminance (0..1) for automatic contrast of pips and button text */
export function getHexLuminance(hex: string): number {
  const [r8, g8, b8] = parseHexRgb(hex);
  const toLin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLin(r8) + 0.7152 * toLin(g8) + 0.0722 * toLin(b8);
}

export function createCustomPaletteEntry(rawHex: string): ColorPaletteEntry {
  const hex = normalizeHexColor(rawHex) ?? '#0EA5E9';
  const rgb = parseHexRgb(hex);
  const lum = getHexLuminance(hex);
  const isLight = lum > 0.48;

  const coreHex = isLight
    ? mixRgb(rgb, [30, 41, 59], 0.35)
    : mixRgb(rgb, [255, 255, 255], 0.56);
  const laneHex = isLight
    ? mixRgb(rgb, [28, 25, 23], 0.14)
    : mixRgb(rgb, [15, 23, 42], 0.08);
  const ringHex = isLight
    ? mixRgb(rgb, [28, 25, 23], 0.22)
    : mixRgb(rgb, [255, 255, 255], 0.18);

  return {
    id: 'custom',
    nameEs: 'Personalizado',
    hex,
    coreHex,
    pipHex: isLight ? '#1C1917' : '#FFFFFF',
    laneHex,
    ringHex,
    textOnColor: isLight ? '#1C1917' : '#FFFFFF',
  };
}

export function resolvePlayerPalette(
  colorOrPlayer:
    | MarbleColorId
    | Pick<PlayerState, 'color' | 'customHex'>
    | null
    | undefined,
  explicitCustomHex?: string | null,
): ColorPaletteEntry {
  if (!colorOrPlayer) return MARBLE_PALETTE.red;
  if (typeof colorOrPlayer === 'string') {
    const custom = normalizeHexColor(explicitCustomHex);
    if (custom) return createCustomPaletteEntry(custom);
    return MARBLE_PALETTE[colorOrPlayer] ?? MARBLE_PALETTE.red;
  }
  const custom = normalizeHexColor(explicitCustomHex ?? colorOrPlayer.customHex);
  if (custom) return createCustomPaletteEntry(custom);
  return MARBLE_PALETTE[colorOrPlayer.color] ?? MARBLE_PALETTE.red;
}

export function getPlayerColorKey(
  player: Pick<PlayerState, 'color' | 'customHex'> | null | undefined,
): string {
  if (!player) return 'red';
  const custom = normalizeHexColor(player.customHex);
  return custom ? `custom:${custom}` : player.color;
}

export type CaptureVfxStyle =
  | 'lightning'
  | 'flame'
  | 'tidal'
  | 'vine'
  | 'void'
  | 'solar'
  | 'frost'
  | 'nova'
  | 'celestial'
  | 'eclipse';

const COLOR_TO_CAPTURE_VFX: Record<MarbleColorId, CaptureVfxStyle> = {
  yellow: 'lightning',
  gold: 'lightning',
  red: 'flame',
  crimson: 'flame',
  blue: 'tidal',
  indigo: 'tidal',
  green: 'vine',
  emerald: 'vine',
  purple: 'void',
  orange: 'solar',
  turquoise: 'frost',
  pink: 'nova',
  white: 'celestial',
  black: 'eclipse',
};

/**
 * Resolves the signature 3D capture animation style for each marble color.
 * Custom hex colors receive an electric lightning strike tinted in their custom color.
 */
export function getCaptureVfxStyle(
  color: MarbleColorId,
  customHex?: string | null,
): CaptureVfxStyle {
  if (normalizeHexColor(customHex)) return 'lightning';
  return COLOR_TO_CAPTURE_VFX[color] ?? 'lightning';
}

export const MARBLES_PER_PLAYER = 5;
export const HOLES_PER_ARM = 14;

export type MarbleZone = 'base' | 'track' | 'center' | 'meta';

export interface MarbleState {
  id: string; // e.g. "p0-m2"
  playerId: string;
  marbleIndex: number; // 0..4
  zone: MarbleZone;
  /**
   * - base: 0..4 (home staging slot)
   * - track: 0..(arms*14 - 1) clockwise around perimeter
   * - center: 0 (the iconic central shortcut hole)
   * - meta: 0..4 (0 = outer entry, 4 = deepest inner goal hole)
   */
  index: number;
}

export interface PlayerState {
  id: string;
  name: string;
  color: MarbleColorId;
  customHex?: string | null;
  armIndex: number;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  captures: number;
  finishedCount: number;
  finishOrder: number | null;
  /** Preserved when a human leaves or is replaced by a Bot mid-game so they can reclaim their exact seat */
  formerPlayerId?: string | null;
  formerPlayerName?: string | null;
}

export interface GameRulesConfig {
  centerShortcut: boolean;
  safeStart: boolean;
  bonusOnCapture: boolean;
}

export type TurnPhase = 'waiting_roll' | 'rolling' | 'choosing_move' | 'finished';

export interface MoveOption {
  id: string;
  marbleId: string;
  fromZone: MarbleZone;
  fromIndex: number;
  toZone: MarbleZone;
  toIndex: number;
  /** Ordered waypoints for fluid 3D step-by-step hop animation */
  path: Array<{ zone: MarbleZone; index: number }>;
  kind: 'exit_base' | 'advance' | 'enter_center' | 'exit_center' | 'enter_meta';
  capturesMarbleId: string | null;
  capturesPlayerId: string | null;
}

export interface LastMoveEvent {
  seq: number;
  playerId: string;
  playerColor: MarbleColorId;
  playerCustomHex?: string | null;
  diceValue: number;
  move: MoveOption;
  capturedMarble: {
    marbleId: string;
    playerId: string;
    fromZone: MarbleZone;
    fromIndex: number;
    toBaseIndex: number;
  } | null;
  grantedExtraTurn: boolean;
  reason: string;
}

export interface GameState {
  roomCode: string;
  roomName?: string;
  status: 'lobby' | 'playing' | 'finished';
  targetPlayerCount: number; // 2..8
  boardArmsMode: 'auto' | BoardArms;
  boardArms: BoardArms;
  boardFinish: BoardFinish;
  rules: GameRulesConfig;
  players: PlayerState[];
  marbles: MarbleState[];
  currentPlayerIndex: number;
  turnPhase: TurnPhase;
  diceValue: number;
  diceRollSeq: number;
  consecutiveSixes: number;
  validMoves: MoveOption[];
  lastMove: LastMoveEvent | null;
  winnerId: string | null;
  turnCount: number;
  statusMessage: string;
}

export interface RoomSummary {
  roomCode: string;
  playerCount: number;
  boardArms: BoardArms;
  status: 'lobby' | 'playing' | 'finished';
}

export interface VoicePeerState {
  peerId: string;
  name: string;
  muted: boolean;
  speaking: boolean;
}
