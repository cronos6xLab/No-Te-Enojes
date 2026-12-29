export type BoardArms = 4 | 5 | 6 | 8;

export type BoardFinish = 'birch' | 'acrylic' | 'walnut';

export type MarbleColorId =
  | 'red'
  | 'blue'
  | 'yellow'
  | 'green'
  | 'white'
  | 'black'
  | 'orange'
  | 'purple';

export interface ColorPaletteEntry {
  id: MarbleColorId;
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
};

export const COLOR_ORDER: MarbleColorId[] = [
  'red',
  'blue',
  'yellow',
  'green',
  'white',
  'black',
  'orange',
  'purple',
];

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
  armIndex: number;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  captures: number;
  finishedCount: number;
  finishOrder: number | null;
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
