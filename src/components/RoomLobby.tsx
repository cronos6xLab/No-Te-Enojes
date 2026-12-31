import { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Headphones,
  HelpCircle,
  Link2,
  LogOut,
  Mic,
  MicOff,
  Pencil,
  PhoneOff,
  Pipette,
  Play,
  Plus,
  RefreshCw,
  UserX,
  VolumeX,
  X,
} from 'lucide-react';
import { getAllowedBoardArms } from '../game/boardGeometry';
import type {
  BoardArms,
  BoardFinish,
  GameRulesConfig,
  GameState,
  MarbleColorId,
} from '../game/types';
import {
  BOARD_FINISH_OPTIONS,
  COLOR_ORDER,
  MARBLE_PALETTE,
  resolvePlayerPalette,
} from '../game/types';
import type { VoiceStatusSnapshot } from '../net/voiceChat';

interface RoomLobbyProps {
  gameState: GameState;
  localPlayerId: string | null;
  voice: VoiceStatusSnapshot;
  onUpdateSettings: (patch: {
    roomName?: string;
    targetPlayerCount?: number;
    boardArmsMode?: 'auto' | BoardArms;
    boardFinish?: BoardFinish;
    rules?: Partial<GameRulesConfig>;
  }) => void;
  onPickColor: (color: MarbleColorId, customHex?: string | null) => void;
  onKickPlayer: (playerId: string) => void;
  onStartGame: () => void;
  onLeaveRoom: () => void;
  onJoinVoice: () => void;
  onLeaveVoice: () => void;
  onToggleMute: () => void;
  onToggleDeafen: () => void;
  resyncing?: boolean;
  onResyncRoom: () => void;
  onOpenTips?: () => void;
}

export function RoomLobby({
  gameState,
  localPlayerId,
  voice,
  onUpdateSettings,
  onPickColor,
  onKickPlayer,
  onStartGame,
  onLeaveRoom,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleDeafen,
  resyncing = false,
  onResyncRoom,
  onOpenTips,
}: RoomLobbyProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [mobileMinimized, setMobileMinimized] = useState(false);
  const [confirmKickId, setConfirmKickId] = useState<string | null>(null);
  const [editingRoomName, setEditingRoomName] = useState(false);
  const [roomNameInput, setRoomNameInput] = useState('');

  const localPlayer = gameState.players.find((p) => p.id === localPlayerId);
  const isHost = Boolean(localPlayer?.isHost);
  const humanCount = gameState.players.filter((p) => !p.isBot).length;
  const allowedArms = getAllowedBoardArms(gameState.targetPlayerCount);

  const startEditingRoomName = () => {
    setRoomNameInput(gameState.roomName ?? '');
    setEditingRoomName(true);
  };

  const commitRoomName = () => {
    const cleaned = roomNameInput.replace(/\s+/g, ' ').trim().slice(0, 28);
    setEditingRoomName(false);
    if (cleaned !== (gameState.roomName ?? '')) {
      onUpdateSettings({ roomName: cleaned });
    }
  };

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(gameState.roomCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCopyLink = () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${gameState.roomCode}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const humanUsedColors = new Set(
    gameState.players
      .filter((p) => !p.isBot && p.id !== localPlayerId && !p.customHex)
      .map((p) => p.color),
  );
  const activeFinishMeta =
    BOARD_FINISH_OPTIONS.find((f) => f.id === gameState.boardFinish) ??
    BOARD_FINISH_OPTIONS[0];
  const localPalette = localPlayer ? resolvePlayerPalette(localPlayer) : null;
  const localHasCustom = Boolean(localPlayer?.customHex);

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-end lg:justify-center items-center lg:items-start p-3 sm:p-5 lg:p-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pb-6">
      <aside
        aria-label="Configuración de sala"
        className={`w-full max-w-[460px] lg:max-w-[420px] pointer-events-auto bg-[#faf8f4]/96 backdrop-blur-xs border border-stone-900/12 rounded-2xl shadow-lg p-4 sm:p-5 lg:p-6 flex flex-col gap-3.5 sm:gap-4 transition-all ${
          mobileMinimized
            ? 'max-h-none'
            : 'max-h-[62dvh] lg:max-h-[calc(100dvh-3rem)] overflow-hidden'
        }`}
      >
        {/* Room Code & Name Header */}
        <div className="flex items-start justify-between gap-2.5">
          <div data-tip="lobby-code" className="min-w-0 flex-1">
            {editingRoomName && isHost ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  commitRoomName();
                }}
                className="flex items-center gap-1.5 mb-1.5"
              >
                <label htmlFor="lobby-room-name-input" className="sr-only">
                  Nombre de la sala
                </label>
                <input
                  id="lobby-room-name-input"
                  type="text"
                  maxLength={28}
                  autoFocus
                  value={roomNameInput}
                  onChange={(e) => setRoomNameInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setEditingRoomName(false);
                    }
                  }}
                  placeholder="Nombre de la sala"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-white border border-stone-400 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-900"
                />
                <button
                  type="submit"
                  aria-label="Guardar nombre de la sala"
                  className="w-8 h-8 rounded-lg bg-stone-900 text-white hover:bg-stone-800 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditingRoomName(false)}
                  aria-label="Cancelar edición de nombre"
                  className="w-8 h-8 rounded-lg border border-stone-300 bg-white text-stone-600 hover:bg-stone-100 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            ) : (
              <>
                {gameState.roomName ? (
                  <div className="flex items-center gap-1.5 min-w-0 mb-0.5">
                    <h2
                      data-testid="lobby-room-name"
                      className="text-base sm:text-lg font-semibold text-stone-900 truncate leading-tight"
                    >
                      {gameState.roomName}
                    </h2>
                    {isHost && (
                      <button
                        type="button"
                        onClick={startEditingRoomName}
                        aria-label="Editar nombre de la sala"
                        title="Cambiar nombre de la sala"
                        className="w-6 h-6 rounded-md text-stone-400 hover:text-stone-800 hover:bg-stone-200/70 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-stone-500">
                  <span>
                    Sala en línea · {humanCount} conectado{humanCount === 1 ? '' : 's'}
                  </span>
                  {!gameState.roomName && isHost && (
                    <button
                      type="button"
                      onClick={startEditingRoomName}
                      className="text-stone-700 hover:text-stone-950 underline underline-offset-2 cursor-pointer"
                    >
                      Poner nombre
                    </button>
                  )}
                </div>
              </>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span
                data-testid="room-code-display"
                className="font-mono text-xl sm:text-2xl font-semibold tracking-[0.18em] text-stone-900 tabular-nums"
              >
                {gameState.roomCode}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  aria-label="Copiar código de sala"
                  className="h-8 px-2.5 rounded-lg border border-stone-300 bg-white text-xs font-medium text-stone-700 hover:bg-stone-100 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      Copiado
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Código
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  aria-label="Copiar enlace de invitación"
                  className="h-8 px-2.5 rounded-lg border border-stone-300 bg-white text-xs font-medium text-stone-700 hover:bg-stone-100 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-700" />
                      Enlace
                    </>
                  ) : (
                    <>
                      <Link2 className="w-3.5 h-3.5" />
                      Enlace
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileMinimized((v) => !v)}
              aria-label={mobileMinimized ? 'Mostrar opciones de sala' : 'Ver tablero 3D completo'}
              className="lg:hidden h-9 px-2.5 rounded-lg border border-stone-300/80 bg-white text-stone-700 hover:bg-stone-100 flex items-center gap-1 text-xs font-medium cursor-pointer"
            >
              {mobileMinimized ? (
                <>
                  <ChevronUp className="w-4 h-4" />
                  Abrir
                </>
              ) : (
                <>
                  <ChevronDown className="w-4 h-4" />
                  Tablero
                </>
              )}
            </button>
            {onOpenTips && (
              <button
                type="button"
                onClick={onOpenTips}
                aria-label="Ver guía de la sala"
                title="Ver tips de ayuda"
                className="w-9 h-9 rounded-lg border border-stone-300/80 bg-white text-stone-600 hover:text-stone-900 hover:bg-stone-100 flex items-center justify-center cursor-pointer"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              disabled={resyncing}
              onClick={onResyncRoom}
              aria-label="Recargar sala"
              title="Recargar sala si se traba"
              className="w-9 h-9 rounded-lg border border-stone-300/80 bg-white text-stone-600 hover:text-stone-900 hover:bg-stone-100 flex items-center justify-center cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${resyncing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onLeaveRoom}
              aria-label="Salir de la sala"
              title={
                isHost
                  ? 'Volver al inicio (tu sala sigue guardada en Mis salas)'
                  : 'Salir de la sala'
              }
              className="w-9 h-9 rounded-lg border border-stone-300/80 bg-white text-stone-600 hover:text-stone-900 hover:bg-stone-100 flex items-center justify-center cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible scrollable body on mobile so players can inspect full 3D board */}
        <div
          className={`${
            mobileMinimized ? 'hidden lg:flex' : 'flex'
          } flex-1 min-h-0 overflow-y-auto thin-scroll pr-0.5 flex-col gap-4 sm:gap-5`}
        >

        {/* Player Count Selector (auto-adapts 3D board!) */}
        <div data-tip="lobby-settings" className="space-y-3 pt-4 border-t border-stone-200">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-800">
              Cantidad de jugadores
            </span>
            <span className="text-xs text-stone-500 tabular-nums">
              {gameState.targetPlayerCount} lugares
            </span>
          </div>
          <div
            role="group"
            aria-label="Cantidad de jugadores"
            className="grid grid-cols-7 gap-1 p-1 bg-stone-200/75 rounded-xl"
          >
            {[2, 3, 4, 5, 6, 7, 8].map((count) => {
              const disabled = !isHost || count < humanCount;
              const active = gameState.targetPlayerCount === count;
              return (
                <button
                  key={count}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdateSettings({ targetPlayerCount: count })}
                  className={`h-9 rounded-lg text-xs font-semibold tabular-nums transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    active
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {count}
                </button>
              );
            })}
          </div>

          {/* Independent Board Selector */}
          <div className="flex items-center justify-between pt-1">
            <span className="text-xs font-semibold text-stone-800">
              Tablero 3D
            </span>
            <span className="text-xs text-stone-500">
              Actual:{' '}
              {gameState.boardArms === 3
                ? 'Triangular (3B)'
                : `${gameState.boardArms} brazos`}
            </span>
          </div>
          <div
            role="group"
            aria-label="Tipo de tablero"
            className="grid grid-cols-6 gap-1 p-1 bg-stone-200/75 rounded-xl"
          >
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 3, label: '3B' },
                { id: 4, label: '4B' },
                { id: 5, label: '5B' },
                { id: 6, label: '6B' },
                { id: 8, label: '8B' },
              ] as const
            ).map((opt) => {
              const invalid =
                opt.id !== 'auto' && !allowedArms.includes(opt.id);
              const disabled = !isHost || invalid;
              const active = gameState.boardArmsMode === opt.id;
              return (
                <button
                  key={String(opt.id)}
                  type="button"
                  disabled={disabled}
                  onClick={() => onUpdateSettings({ boardArmsMode: opt.id })}
                  className={`h-9 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap ${
                    active
                      ? 'bg-white text-stone-900 shadow-xs'
                      : 'text-stone-600 hover:text-stone-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Board Finish */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs font-semibold text-stone-800 truncate">
              Tablero ·{' '}
              <span className="font-normal text-stone-500">
                {activeFinishMeta.label}
              </span>
            </span>
            <div
              role="group"
              aria-label="Color del tablero"
              className="flex items-center gap-1.5 shrink-0"
            >
              {BOARD_FINISH_OPTIONS.map((f) => {
                const selected = gameState.boardFinish === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    disabled={!isHost}
                    title={f.label}
                    aria-label={`Tablero ${f.label}`}
                    aria-pressed={selected}
                    onClick={() => onUpdateSettings({ boardFinish: f.id })}
                    className={`w-6 h-6 rounded-md transition-transform cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 ${
                      selected
                        ? 'ring-2 ring-stone-900 ring-offset-1 scale-105'
                        : 'border border-stone-900/20 hover:scale-110'
                    }`}
                    style={{ backgroundColor: f.swatchHex }}
                  />
                );
              })}
            </div>
          </div>

          {/* Modern Rules toggles */}
          <div className="pt-1 flex flex-wrap gap-x-4 gap-y-2">
            {(
              [
                { key: 'centerShortcut', label: 'Atajo central' },
                { key: 'safeStart', label: 'Salida segura' },
                { key: 'bonusOnCapture', label: 'Turno extra al comer' },
              ] as const
            ).map((rule) => (
              <label
                key={rule.key}
                className="flex items-center gap-2 text-xs text-stone-700 cursor-pointer"
              >
                <input
                  type="checkbox"
                  disabled={!isHost}
                  checked={gameState.rules[rule.key]}
                  onChange={(e) =>
                    onUpdateSettings({
                      rules: { [rule.key]: e.target.checked },
                    })
                  }
                  className="w-4 h-4 rounded accent-stone-900 cursor-pointer"
                />
                <span>{rule.label}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Player Roster + Color Picker */}
        <div className="pt-4 border-t border-stone-200 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-stone-800">
              Jugadores y canicas
            </span>
            <span className="text-xs text-stone-500">
              Los bots ceden lugar al entrar amigos
            </span>
          </div>

          <ul className="space-y-1.5">
            {gameState.players.map((p) => {
              const pal = resolvePlayerPalette(p);
              const isMe = p.id === localPlayerId;
              const canKick = isHost && !isMe && !p.isBot && !p.isHost;
              const isConfirming = confirmKickId === p.id;
              return (
                <li
                  key={p.id}
                  className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded-lg bg-white/80 border border-stone-200/80"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-4 h-4 rounded-full shrink-0 border border-stone-900/20"
                      style={{ backgroundColor: pal.hex }}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-medium text-stone-900 truncate">
                      {p.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {!isConfirming && (
                      <span className="text-xs text-stone-500 whitespace-nowrap">
                        {p.customHex ? pal.hex : pal.nameEs}
                        {isMe ? ' · Tú' : p.isBot ? ' · Bot' : ''}
                        {p.isHost ? ' · Anfitrión' : ''}
                      </span>
                    )}
                    {canKick &&
                      (isConfirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmKickId(null);
                              onKickPlayer(p.id);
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
                          title={`Expulsar a ${p.name}`}
                          className="w-7 h-7 rounded-md border border-stone-200 bg-stone-50 text-stone-500 hover:text-red-700 hover:border-red-200 hover:bg-red-50 transition-colors flex items-center justify-center cursor-pointer"
                        >
                          <UserX className="w-3.5 h-3.5" />
                        </button>
                      ))}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Own color selector (14 presets + custom hex creator) */}
          {localPlayer && localPalette && (
            <div className="pt-1 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-stone-500">
                  Tu color ·{' '}
                  <span className="font-medium text-stone-800">
                    {localHasCustom ? localPalette.hex : localPalette.nameEs}
                  </span>
                </span>
                <span className="text-[11px] text-stone-400">
                  Elige o crea uno
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {COLOR_ORDER.map((c) => {
                  const pal = MARBLE_PALETTE[c];
                  const takenByHuman = humanUsedColors.has(c);
                  const selected = !localHasCustom && localPlayer.color === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      disabled={takenByHuman}
                      title={pal.nameEs}
                      onClick={() => onPickColor(c, null)}
                      aria-label={`Elegir color ${pal.nameEs}`}
                      className={`w-7 h-7 sm:w-6 sm:h-6 rounded-full transition-transform cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
                        selected
                          ? 'ring-2 ring-stone-900 ring-offset-1 scale-105'
                          : 'border border-stone-900/20 hover:scale-110'
                      }`}
                      style={{ backgroundColor: pal.hex }}
                    />
                  );
                })}
                <label
                  title="Crear color personalizado"
                  className={`relative w-7 h-7 sm:w-6 sm:h-6 rounded-full cursor-pointer flex items-center justify-center transition-transform shrink-0 ${
                    localHasCustom
                      ? 'ring-2 ring-stone-900 ring-offset-1 scale-105'
                      : 'border border-stone-900/25 hover:scale-110'
                  }`}
                  style={
                    localHasCustom
                      ? {
                          backgroundColor: localPalette.hex,
                          color: localPalette.textOnColor,
                        }
                      : {
                          background:
                            'conic-gradient(from 0deg, #EF4444, #F59E0B, #10B981, #3B82F6, #8B5CF6, #EC4899, #EF4444)',
                        }
                  }
                >
                  <input
                    type="color"
                    aria-label="Crear color personalizado"
                    value={localPlayer.customHex ?? localPalette.hex}
                    onChange={(e) =>
                      onPickColor(localPlayer.color, e.target.value)
                    }
                    className="sr-only"
                  />
                  {localHasCustom ? (
                    <Pipette className="w-3 h-3 pointer-events-none" />
                  ) : (
                    <span className="w-3.5 h-3.5 rounded-full bg-white/95 text-stone-900 flex items-center justify-center pointer-events-none shadow-2xs">
                      <Plus className="w-2.5 h-2.5 stroke-[2.5]" />
                    </span>
                  )}
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Real-time WebRTC Voice Chat Strip */}
        <div data-tip="lobby-voice" className="pt-4 border-t border-stone-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-stone-800">
              Chat de voz · {voice.members.length} en llamada
            </span>

            {!voice.joined ? (
              <button
                type="button"
                onClick={onJoinVoice}
                className="h-8 px-3 rounded-lg bg-white border border-stone-300 text-xs font-semibold text-stone-800 hover:bg-stone-100 transition-colors flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Mic className="w-3.5 h-3.5" />
                Unirse a voz
              </button>
            ) : (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={voice.muted ? 'Activar micrófono' : 'Silenciar micrófono'}
                  className={`h-8 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1 cursor-pointer ${
                    voice.muted
                      ? 'bg-red-50 border-red-200 text-red-700'
                      : 'bg-white border-stone-300 text-stone-800 hover:bg-stone-100'
                  }`}
                >
                  {voice.muted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  {voice.muted ? 'Silenciado' : 'Micro'}
                </button>
                <button
                  type="button"
                  onClick={onToggleDeafen}
                  aria-label={voice.deafened ? 'Activar audio' : 'Silenciar audio entrante'}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer ${
                    voice.deafened
                      ? 'bg-amber-50 border-amber-300 text-amber-800'
                      : 'bg-white border-stone-300 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  {voice.deafened ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Headphones className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onLeaveVoice}
                  aria-label="Salir del chat de voz"
                  className="w-8 h-8 rounded-lg border border-stone-300 bg-white text-stone-600 hover:text-red-700 hover:border-red-200 flex items-center justify-center cursor-pointer"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {voice.error && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              {voice.error}
            </p>
          )}

          {voice.members.length > 0 && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-stone-600">
              {voice.members.map((m) => (
                <span
                  key={m.playerId}
                  className={m.speaking ? 'font-semibold text-stone-900' : ''}
                >
                  {m.name}
                  {m.muted ? ' (silenciado)' : m.speaking ? ' (hablando)' : ''}
                </span>
              ))}
            </div>
          )}
        </div>

        </div>

        {/* Always-visible Start Match Footer CTA */}
        <div className={`${mobileMinimized ? 'hidden lg:block' : 'block'} pt-2 border-t border-stone-200/80 shrink-0`}>
          {isHost ? (
            <button
              type="button"
              data-start="true"
              onClick={onStartGame}
              className="w-full h-11 sm:h-12 px-5 rounded-xl bg-stone-900 text-white text-sm font-semibold hover:bg-stone-800 active:scale-[0.99] transition-all flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
            >
              <Play className="w-4 h-4 fill-current" />
              Iniciar partida
            </button>
          ) : (
            <p className="text-center text-xs font-medium text-stone-500 py-1.5">
              Esperando a que el anfitrión inicie la partida…
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}
