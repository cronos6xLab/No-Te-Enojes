import { useState } from 'react';
import {
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Headphones,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  RefreshCw,
  Users,
  UserX,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  getDistinctTacticalMoves,
  getPlayerHomeCornerTrackIndex,
} from '../game/engine';
import type { GameState, MoveOption } from '../game/types';
import { HOLES_PER_ARM, MARBLES_PER_PLAYER, resolvePlayerPalette } from '../game/types';
import type { VoiceStatusSnapshot } from '../net/voiceChat';
import type { CameraPreset } from '../scene/BoardViewport';
import { DieFaceSvg } from './TitleEmblem';

interface GameHudProps {
  gameState: GameState;
  localPlayerId: string | null;
  isOnline: boolean;
  cameraPreset: CameraPreset;
  soundMuted: boolean;
  voice: VoiceStatusSnapshot;
  dockCollapsed: boolean;
  hoveredMoveId: string | null;
  selectedMarbleId: string | null;
  onHoverMove: (moveId: string | null) => void;
  onSelectMarble: (marbleId: string | null) => void;
  onToggleDock: () => void;
  onRollDice: () => void;
  onSelectMove: (moveId: string) => void;
  onCycleCamera: () => void;
  onToggleSound: () => void;
  onOpenRules: () => void;
  onOpenPause: () => void;
  onJoinVoice: () => void;
  onLeaveVoice: () => void;
  onToggleVoiceMute: () => void;
  onToggleVoiceDeafen: () => void;
  onKickPlayer: (playerId: string) => void;
  resyncing?: boolean;
  onResyncRoom: () => void;
}

function describeMove(move: MoveOption, gameState: GameState): string {
  const marble = gameState.marbles.find((m) => m.id === move.marbleId);
  const num = marble ? marble.marbleIndex + 1 : 1;
  const activePlayer = gameState.players[gameState.currentPlayerIndex];
  const victim = move.capturesPlayerId
    ? gameState.players.find((p) => p.id === move.capturesPlayerId)
    : null;

  if (move.kind === 'exit_base') {
    return victim
      ? `Sacar a Salida · Comer a ${victim.name}`
      : `Sacar canica a Salida`;
  }
  if (move.kind === 'enter_center') {
    return victim
      ? `#${num} al Centro · Comer a ${victim.name}`
      : `Entrar al Centro (#${num})`;
  }
  if (move.kind === 'exit_center') {
    const isHomeCorner =
      activePlayer != null &&
      move.toIndex ===
        getPlayerHomeCornerTrackIndex(
          activePlayer.armIndex,
          gameState.boardArms,
        );
    const cornerNum = Math.floor(move.toIndex / HOLES_PER_ARM) + 1;
    if (isHomeCorner) {
      return victim
        ? `Salir a tu esquina · Comer a ${victim.name}`
        : `Salir a tu esquina (rumbo a Meta)`;
    }
    return victim
      ? `Salir esquina ${cornerNum} · Comer a ${victim.name}`
      : `Salir a esquina ${cornerNum}`;
  }
  if (move.kind === 'enter_meta') {
    return `Meta #${num} · Casilla ${move.toIndex + 1}`;
  }
  return victim
    ? `Mover #${num} · Comer a ${victim.name}`
    : `Avanzar canica #${num} (+${gameState.diceValue})`;
}

function getMoveChipStyle(move: MoveOption, isHovered: boolean): string {
  if (move.capturesMarbleId) {
    return isHovered
      ? 'bg-red-600 border-red-700 text-white shadow-xs'
      : 'bg-red-50 border-red-300 text-red-900 hover:bg-red-100';
  }
  if (move.kind === 'enter_center' || move.kind === 'exit_center') {
    return isHovered
      ? 'bg-amber-500 border-amber-600 text-stone-950 shadow-xs'
      : 'bg-amber-50 border-amber-300 text-amber-950 hover:bg-amber-100';
  }
  if (move.kind === 'enter_meta') {
    return isHovered
      ? 'bg-emerald-600 border-emerald-700 text-white shadow-xs'
      : 'bg-emerald-50 border-emerald-300 text-emerald-950 hover:bg-emerald-100';
  }
  return isHovered
    ? 'bg-stone-900 border-stone-900 text-white shadow-xs'
    : 'bg-white border-stone-300 text-stone-900 hover:border-stone-900 hover:bg-stone-50';
}

const CAMERA_LABEL: Record<CameraPreset, string> = {
  classic: 'Clásica',
  top: 'Cenital',
  player: 'Mi brazo',
};

export function GameHud({
  gameState,
  localPlayerId,
  isOnline,
  cameraPreset,
  soundMuted,
  voice,
  dockCollapsed,
  hoveredMoveId,
  selectedMarbleId,
  onHoverMove,
  onSelectMarble,
  onToggleDock,
  onRollDice,
  onSelectMove,
  onCycleCamera,
  onToggleSound,
  onOpenRules,
  onOpenPause,
  onJoinVoice,
  onLeaveVoice,
  onToggleVoiceMute,
  onToggleVoiceDeafen,
  onKickPlayer,
  resyncing = false,
  onResyncRoom,
}: GameHudProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [showVoicePopover, setShowVoicePopover] = useState(false);
  const [showPlayersPopover, setShowPlayersPopover] = useState(false);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);

  const activePlayer = gameState.players[gameState.currentPlayerIndex];
  const localPlayer = gameState.players.find((p) => p.id === localPlayerId);
  const isHost = Boolean(localPlayer?.isHost);
  const kickableHumans = isOnline && isHost
    ? gameState.players.filter(
        (p) => !p.isBot && !p.isHost && p.id !== localPlayerId,
      )
    : [];
  const activePalette = resolvePlayerPalette(activePlayer);

  const isLocalTurn =
    gameState.status === 'playing' &&
    activePlayer != null &&
    !activePlayer.isBot &&
    (localPlayerId === null || activePlayer.id === localPlayerId);

  const canRoll = isLocalTurn && gameState.turnPhase === 'waiting_roll';
  const canChooseMove =
    isLocalTurn &&
    gameState.turnPhase === 'choosing_move' &&
    gameState.validMoves.length > 0;

  const displayedMoves = canChooseMove
    ? getDistinctTacticalMoves(gameState.validMoves, selectedMarbleId)
    : [];
  const selectedMarble = selectedMarbleId
    ? gameState.marbles.find((m) => m.id === selectedMarbleId) ?? null
    : null;

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(gameState.roomCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1600);
  };

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-2.5 sm:p-5 pt-[max(0.65rem,env(safe-area-inset-top))] pb-[max(0.65rem,env(safe-area-inset-bottom))]">
      {/* Top Perimeter Strip: Responsive Mobile Stack + Desktop Row */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3">
        {/* Top Row on Mobile: Compact Player/Code + Utility Icons side by side */}
        <div className="flex items-center justify-between gap-2 sm:contents">
          {/* Turn & Room Readout */}
          <div className="pointer-events-auto min-w-0 flex-1 sm:flex-initial bg-[#faf8f4]/95 backdrop-blur-xs border border-stone-900/12 rounded-xl shadow-sm px-3 py-2 sm:px-3.5 sm:py-2.5 flex items-center gap-2.5 sm:gap-3 sm:max-w-md sm:order-1">
            <span
              className="w-3 h-3 sm:w-3.5 sm:h-3.5 rounded-full shrink-0 border border-stone-900/20"
              style={{ backgroundColor: activePalette.hex }}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[11px] sm:text-xs text-stone-500 whitespace-nowrap overflow-hidden">
                <span
                  className={`font-semibold text-stone-900 truncate ${
                    isOnline ? 'hidden sm:inline' : ''
                  }`}
                >
                  {activePlayer?.name ?? 'Jugador'}
                </span>
                <span className={isOnline ? 'hidden sm:inline' : ''} aria-hidden="true">·</span>
                <span className="tabular-nums shrink-0 font-medium text-stone-700 sm:font-normal sm:text-stone-500">
                  T{gameState.turnCount}
                </span>
                <span className="hidden sm:inline" aria-hidden="true">·</span>
                <span className="hidden sm:inline shrink-0">{gameState.boardArms}B</span>
                {isOnline && (
                  <>
                    {gameState.roomName && (
                      <>
                        <span className="hidden sm:inline" aria-hidden="true">·</span>
                        <span
                          data-testid="hud-room-name"
                          className="hidden sm:inline font-semibold text-stone-800 truncate max-w-[160px]"
                          title={gameState.roomName}
                        >
                          {gameState.roomName}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.currentTarget.blur();
                        handleCopyCode();
                      }}
                      tabIndex={-1}
                      aria-label={`Copiar código de sala ${gameState.roomCode}`}
                      className="font-mono font-semibold text-stone-800 hover:text-stone-950 inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {gameState.roomCode}
                      {copiedCode ? (
                        <Check className="w-3 h-3 text-emerald-700" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                  </>
                )}
              </div>
              <p
                data-testid="status-message"
                className="hidden sm:block text-sm font-medium text-stone-800 truncate mt-0.5"
              >
                {gameState.statusMessage}
              </p>
            </div>
          </div>

          {/* Top-Right Compact Utility Icons */}
          <div className="pointer-events-auto relative flex items-center gap-1 sm:gap-1.5 shrink-0 sm:order-2">
          <button
            type="button"
            data-tip="hud-camera"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            aria-label={`Cambiar cámara (actual: ${CAMERA_LABEL[cameraPreset]})`}
            title={`Cámara: ${CAMERA_LABEL[cameraPreset]} [C]`}
            className="w-8 h-8 sm:w-auto sm:h-10 sm:px-3 rounded-xl bg-[#faf8f4]/95 border border-stone-900/12 shadow-sm text-stone-700 hover:text-stone-950 hover:bg-white transition-colors flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <Camera className="w-4 h-4" />
            <span className="hidden sm:inline">{CAMERA_LABEL[cameraPreset]}</span>
          </button>

          {isOnline && (
            <button
              type="button"
              data-tip="hud-voice"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                setShowPlayersPopover(false);
                setShowVoicePopover((v) => !v);
              }}
              aria-label="Controles de chat de voz"
              aria-expanded={showVoicePopover}
              title="Chat de voz [V]"
              className={`w-8 h-8 sm:w-auto sm:h-10 sm:px-3 rounded-xl border shadow-sm transition-colors flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                voice.joined
                  ? voice.muted
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-stone-900 border-stone-900 text-white'
                  : 'bg-[#faf8f4]/95 border-stone-900/12 text-stone-700 hover:bg-white'
              }`}
            >
              {voice.joined && voice.muted ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
              <span className="hidden sm:inline tabular-nums">
                Voz{voice.members.length > 0 ? ` (${voice.members.length})` : ''}
              </span>
            </button>
          )}

          {kickableHumans.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                setShowVoicePopover(false);
                setConfirmKickId(null);
                setShowPlayersPopover((v) => !v);
              }}
              aria-label="Gestionar jugadores de la sala"
              aria-expanded={showPlayersPopover}
              title="Jugadores"
              className={`w-8 h-8 sm:w-auto sm:h-10 sm:px-3 rounded-xl border shadow-sm transition-colors flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap ${
                showPlayersPopover
                  ? 'bg-stone-900 border-stone-900 text-white'
                  : 'bg-[#faf8f4]/95 border-stone-900/12 text-stone-700 hover:bg-white'
              }`}
            >
              <Users className="w-4 h-4" />
              <span className="hidden sm:inline">Jugadores</span>
            </button>
          )}

          <button
            type="button"
            data-tip="hud-resync"
            tabIndex={-1}
            disabled={resyncing}
            onClick={(e) => {
              e.currentTarget.blur();
              onResyncRoom();
            }}
            aria-label="Recargar conexión y sincronizar tablero"
            title="Recargar si se traba"
            className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-[#faf8f4]/95 border border-stone-900/12 shadow-sm text-stone-700 hover:text-stone-950 hover:bg-white transition-colors flex items-center justify-center cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${resyncing ? 'animate-spin' : ''}`} />
          </button>

          <div data-tip="hud-rules-pause" className="flex items-center gap-1 sm:gap-1.5">

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleSound();
            }}
            aria-label={soundMuted ? 'Activar efectos de sonido' : 'Silenciar efectos de sonido'}
            title="Sonido [M]"
            className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-[#faf8f4]/95 border border-stone-900/12 shadow-sm text-stone-700 hover:text-stone-950 hover:bg-white transition-colors flex items-center justify-center cursor-pointer"
          >
            {soundMuted ? (
              <VolumeX className="w-4 h-4 text-stone-400" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenRules();
            }}
            aria-label="Ver reglas del juego"
            title="Reglas"
            className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-[#faf8f4]/95 border border-stone-900/12 shadow-sm text-stone-700 hover:text-stone-950 hover:bg-white transition-colors flex items-center justify-center cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPause();
            }}
            aria-label="Pausar partida"
            title="Pausa [Esc]"
            className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-[#faf8f4]/95 border border-stone-900/12 shadow-sm text-stone-700 hover:text-stone-950 hover:bg-white transition-colors flex items-center justify-center cursor-pointer"
          >
            <Pause className="w-4 h-4" />
          </button>
          </div>

          {/* Compact Voice Popover safely contained inside mobile & desktop viewports */}
          {isOnline && showVoicePopover && (
            <div className="fixed right-3.5 top-16 sm:absolute sm:right-0 sm:top-12 w-[min(288px,calc(100vw-28px))] bg-[#faf8f4] border border-stone-900/15 rounded-xl shadow-lg p-3.5 space-y-3 z-20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-stone-900">
                  Chat de voz de sala
                </span>
                <span className="text-xs text-stone-500 tabular-nums">
                  {voice.members.length} en línea
                </span>
              </div>

              {!voice.joined ? (
                <button
                  type="button"
                  onClick={onJoinVoice}
                  className="w-full h-9 rounded-lg bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  Conectar micrófono
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onToggleVoiceMute}
                    className={`flex-1 h-9 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer ${
                      voice.muted
                        ? 'bg-red-50 border-red-200 text-red-700'
                        : 'bg-white border-stone-300 text-stone-900'
                    }`}
                  >
                    {voice.muted ? (
                      <MicOff className="w-3.5 h-3.5" />
                    ) : (
                      <Mic className="w-3.5 h-3.5" />
                    )}
                    {voice.muted ? 'Silenciado' : 'Micro activo'}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleVoiceDeafen}
                    aria-label="Silenciar audio de amigos"
                    className={`w-9 h-9 rounded-lg border flex items-center justify-center cursor-pointer ${
                      voice.deafened
                        ? 'bg-amber-50 border-amber-300 text-amber-800'
                        : 'bg-white border-stone-300 text-stone-700'
                    }`}
                  >
                    {voice.deafened ? (
                      <VolumeX className="w-4 h-4" />
                    ) : (
                      <Headphones className="w-4 h-4" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onLeaveVoice}
                    aria-label="Colgar llamada de voz"
                    className="w-9 h-9 rounded-lg border border-stone-300 bg-white text-stone-600 hover:text-red-700 flex items-center justify-center cursor-pointer"
                  >
                    <PhoneOff className="w-4 h-4" />
                  </button>
                </div>
              )}

              {voice.error && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  {voice.error}
                </p>
              )}

              {voice.members.length > 0 && (
                <ul className="space-y-1 pt-1 border-t border-stone-200">
                  {voice.members.map((m) => (
                    <li
                      key={m.playerId}
                      className="flex items-center justify-between text-xs text-stone-700"
                    >
                      <span className={m.speaking ? 'font-semibold text-stone-950' : ''}>
                        {m.name}
                      </span>
                      <span className="text-stone-400">
                        {m.muted ? 'Silenciado' : m.speaking ? 'Hablando' : 'Escuchando'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Host-only Mid-Game Kick Popover */}
          {kickableHumans.length > 0 && showPlayersPopover && (
            <div className="fixed right-3.5 top-16 sm:absolute sm:right-0 sm:top-12 w-[min(300px,calc(100vw-28px))] bg-[#faf8f4] border border-stone-900/15 rounded-xl shadow-lg p-3.5 space-y-2.5 z-20">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-900">
                  Jugadores en línea
                </span>
                <span className="text-[11px] text-stone-500">
                  Bot toma su lugar
                </span>
              </div>
              <ul className="space-y-1.5">
                {kickableHumans.map((p) => {
                  const pal = resolvePlayerPalette(p);
                  const isConfirming = confirmKickId === p.id;
                  return (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-2 py-1.5 px-2 rounded-lg bg-white border border-stone-200/80"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-3 h-3 rounded-full shrink-0 border border-stone-900/20"
                          style={{ backgroundColor: pal.hex }}
                          aria-hidden="true"
                        />
                        <span className="text-xs font-medium text-stone-900 truncate">
                          {p.name}
                        </span>
                      </div>
                      {isConfirming ? (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmKickId(null);
                              onKickPlayer(p.id);
                              if (kickableHumans.length <= 1) {
                                setShowPlayersPopover(false);
                              }
                            }}
                            aria-label={`Confirmar expulsión de ${p.name}`}
                            className="h-7 px-2 rounded-md bg-red-600 text-white text-[11px] font-semibold hover:bg-red-700 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Expulsar
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmKickId(null)}
                            aria-label={`Cancelar expulsión de ${p.name}`}
                            className="w-7 h-7 rounded-md border border-stone-300 bg-white text-stone-600 hover:bg-stone-100 flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmKickId(p.id)}
                          aria-label={`Expulsar a ${p.name}`}
                          className="h-7 px-2 rounded-md border border-stone-200 bg-stone-50 text-stone-600 hover:text-red-700 hover:border-red-200 hover:bg-red-50 transition-colors flex items-center gap-1 text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          Expulsar
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
        </div>

        {/* Mobile Full-Width Readable Status Banner (never clipped by icons) */}
        <div className="sm:hidden pointer-events-none flex justify-center">
          <p className="bg-[#faf8f4]/92 backdrop-blur-xs border border-stone-900/10 rounded-lg px-3 py-1 text-xs font-medium text-stone-800 shadow-2xs text-center max-w-full leading-snug">
            {isOnline && gameState.roomName && (
              <>
                <span
                  data-testid="hud-room-name-mobile"
                  className="font-semibold text-stone-950"
                >
                  {gameState.roomName}
                </span>
                <span className="text-stone-400 mx-1" aria-hidden="true">·</span>
              </>
            )}
            {gameState.statusMessage}
          </p>
        </div>
      </div>

      {/* Collapsible Unified Bottom Control Dock */}
      <div className="flex flex-col items-center gap-1.5">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            onToggleDock();
          }}
          aria-label={dockCollapsed ? 'Mostrar barra de juego' : 'Ocultar barra de juego'}
          className="pointer-events-auto h-7 px-3 rounded-full bg-[#faf8f4]/92 border border-stone-900/12 text-[11px] font-medium text-stone-600 hover:text-stone-900 transition-colors flex items-center gap-1 cursor-pointer shadow-xs"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              Mostrar controles
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Ocultar controles
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div
            data-tip="hud-dock"
            className="pointer-events-auto w-full max-w-[920px] bg-[#faf8f4]/96 backdrop-blur-xs border border-stone-900/12 rounded-2xl shadow-md px-3 py-2.5 sm:px-3.5 sm:py-3 flex flex-col gap-2"
          >
            {/* Move Choices Row (clearly highlights all possible plays + links hover with 3D trajectories) */}
            {canChooseMove && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 thin-scroll">
                <span
                  data-testid="possible-moves-badge"
                  className={`text-xs font-semibold whitespace-nowrap shrink-0 mr-0.5 px-2 py-1 rounded-md border ${
                    displayedMoves.length > 1
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-stone-100 border-stone-200 text-stone-700'
                  }`}
                >
                  {selectedMarble
                    ? `Canica #${selectedMarble.marbleIndex + 1} · ${displayedMoves.length} destinos`
                    : displayedMoves.length > 1
                      ? `${displayedMoves.length} jugadas`
                      : 'Jugada'}
                </span>

                {selectedMarble && (
                  <button
                    type="button"
                    onClick={() => onSelectMarble(null)}
                    className="h-10 sm:h-9 px-2.5 rounded-lg bg-stone-100 border border-stone-300 hover:bg-stone-200 text-xs font-medium text-stone-700 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Ver todas
                  </button>
                )}

                {displayedMoves.map((mv, idx) => {
                  const isHovered = hoveredMoveId === mv.id;
                  return (
                    <button
                      key={mv.id}
                      type="button"
                      data-testid={`move-option-${idx}`}
                      onMouseEnter={() => onHoverMove(mv.id)}
                      onMouseLeave={() => onHoverMove(null)}
                      onFocus={() => onHoverMove(mv.id)}
                      onBlur={() => onHoverMove(null)}
                      onClick={() => onSelectMove(mv.id)}
                      className={`h-10 sm:h-9 px-3 rounded-lg border text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${getMoveChipStyle(
                        mv,
                        isHovered,
                      )}`}
                    >
                      <span
                        className={`font-mono text-[11px] ${
                          isHovered ? 'opacity-80' : 'opacity-55'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <span>{describeMove(mv, gameState)}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Main Action + Player Standings Row */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-3">
              {/* Active Player Colored Die Trigger */}
              <button
                type="button"
                data-testid="roll-dice-btn"
                disabled={!canRoll}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onRollDice();
                }}
                style={
                  canRoll
                    ? {
                        backgroundColor: activePalette.hex,
                        color: activePalette.textOnColor,
                      }
                    : undefined
                }
                className={`h-11 px-4 rounded-xl text-sm font-semibold transition-all flex items-center justify-center sm:justify-start gap-2.5 whitespace-nowrap shrink-0 ${
                  canRoll
                    ? 'shadow-sm hover:brightness-105 active:scale-[0.98] cursor-pointer border border-stone-900/15'
                    : 'bg-stone-200/80 text-stone-500 cursor-default border border-stone-300/60'
                }`}
              >
                <DieFaceSvg
                  value={gameState.diceValue}
                  color={activePlayer?.color ?? 'red'}
                  customHex={activePlayer?.customHex}
                  size={26}
                />
                <span>
                  {canRoll
                    ? 'Tirar dado'
                    : canChooseMove
                      ? `Dado: ${gameState.diceValue}`
                      : activePlayer?.isBot
                        ? `Turno de ${activePlayer.name}`
                        : `Esperando a ${activePlayer?.name ?? ''}`}
                </span>
              </button>

              {/* Player Marble Goal Progress Strip */}
              <div className="flex items-center gap-1.5 sm:gap-3 overflow-x-auto thin-scroll py-0.5">
                {gameState.players.map((p, idx) => {
                  const pal = resolvePlayerPalette(p);
                  const isCurrent = idx === gameState.currentPlayerIndex;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1 sm:py-1.5 rounded-lg transition-colors shrink-0 ${
                        isCurrent
                          ? 'bg-white border border-stone-900/20 shadow-2xs'
                          : 'opacity-75'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full border border-stone-900/20 shrink-0"
                        style={{ backgroundColor: pal.hex }}
                        aria-hidden="true"
                      />
                      <div className="leading-tight">
                        <div className="text-[11px] sm:text-xs font-semibold text-stone-900 max-w-[68px] sm:max-w-[84px] truncate">
                          {p.name}
                        </div>
                        <div
                          className="flex items-center gap-0.5 sm:gap-1 mt-0.5"
                          aria-label={`${p.finishedCount} de ${MARBLES_PER_PLAYER} canicas en meta`}
                        >
                          {Array.from({ length: MARBLES_PER_PLAYER }).map((_, slot) => (
                            <span
                              key={slot}
                              className="w-1.5 h-1.5 rounded-full"
                              style={{
                                backgroundColor:
                                  slot < p.finishedCount
                                    ? pal.hex
                                    : 'rgba(28, 25, 23, 0.16)',
                              }}
                            />
                          ))}
                          <span className="ml-1 text-[10px] font-mono text-stone-500 tabular-nums">
                            {p.finishedCount}/5
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
