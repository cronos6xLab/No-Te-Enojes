import { useState } from 'react';
import { ArrowRight, HelpCircle, Pipette, Play, Plus, Trash2, Users, X } from 'lucide-react';
import type { BoardArms, BoardFinish, MarbleColorId } from '../game/types';
import {
  BOARD_FINISH_OPTIONS,
  COLOR_ORDER,
  MARBLE_PALETTE,
  resolvePlayerPalette,
} from '../game/types';
import type { SavedHostRoom } from '../net/hostRooms';
import { TitleEmblem } from './TitleEmblem';

interface TitleScreenProps {
  playerName: string;
  onPlayerNameChange: (name: string) => void;
  roomNameDraft: string;
  onRoomNameDraftChange: (name: string) => void;
  initialJoinCode: string;
  previewArms: BoardArms;
  previewFinish: BoardFinish;
  preferredColor: MarbleColorId;
  preferredCustomHex: string | null;
  onPreviewArmsChange: (arms: BoardArms) => void;
  onPreviewFinishChange: (finish: BoardFinish) => void;
  onPreferredColorChange: (color: MarbleColorId, customHex: string | null) => void;
  onQuickPlay: () => void;
  onCreateOnlineRoom: () => void;
  onJoinOnlineRoom: (code: string) => void;
  savedRooms: SavedHostRoom[];
  deletingRoomCode: string | null;
  onDeleteSavedRoom: (code: string) => void;
  onOpenTips?: () => void;
  errorMessage: string | null;
  connecting: boolean;
}

function formatRoomStatus(room: SavedHostRoom): string {
  if (room.status === 'playing') {
    return `En juego · T${room.turnCount}`;
  }
  if (room.status === 'finished') {
    return 'Terminada';
  }
  return 'En espera';
}

export function TitleScreen({
  playerName,
  onPlayerNameChange,
  roomNameDraft,
  onRoomNameDraftChange,
  initialJoinCode,
  previewArms,
  previewFinish,
  preferredColor,
  preferredCustomHex,
  onPreviewArmsChange,
  onPreviewFinishChange,
  onPreferredColorChange,
  onQuickPlay,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  savedRooms,
  deletingRoomCode,
  onDeleteSavedRoom,
  onOpenTips,
  errorMessage,
  connecting,
}: TitleScreenProps) {
  const [showJoin, setShowJoin] = useState(Boolean(initialJoinCode));
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [localError, setLocalError] = useState<string | null>(null);
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);

  const activeFinishMeta =
    BOARD_FINISH_OPTIONS.find((f) => f.id === previewFinish) ?? BOARD_FINISH_OPTIONS[0];
  const activeColorPalette = resolvePlayerPalette(preferredColor, preferredCustomHex);
  const isCustomActive = Boolean(preferredCustomHex);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
    if (cleaned.length < 5) {
      setLocalError('Escribe el código de 5 caracteres de la sala.');
      return;
    }
    setLocalError(null);
    onJoinOnlineRoom(cleaned);
  };

  const displayError = localError || errorMessage;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-end lg:justify-between p-3 sm:p-5 lg:p-8 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:pb-8">
      <div className="w-full max-w-[440px] mx-auto lg:mx-0 lg:my-auto lg:max-w-[390px] pointer-events-auto">
        <div className="bg-[#faf8f4]/95 backdrop-blur-xs border border-stone-900/12 rounded-2xl shadow-lg p-4 sm:p-6 lg:p-7 max-h-[68dvh] lg:max-h-[calc(100dvh-5rem)] overflow-y-auto thin-scroll">
          <div className="flex items-start justify-between gap-2">
            <TitleEmblem />
            {onOpenTips && (
              <button
                type="button"
                onClick={onOpenTips}
                aria-label="Ver guía de botones"
                title="Ver tips de ayuda"
                className="w-8 h-8 rounded-lg border border-stone-300/80 bg-white/90 text-stone-500 hover:text-stone-900 hover:bg-white transition-colors flex items-center justify-center cursor-pointer shrink-0"
              >
                <HelpCircle className="w-4 h-4" />
              </button>
            )}
          </div>

          <div data-tip="title-name" className="mt-4 sm:mt-5 space-y-2.5">
            <div>
              <label
                htmlFor="player-name-input"
                className="block text-xs font-medium text-stone-600 mb-1"
              >
                Tu nombre en la mesa
              </label>
              <input
                id="player-name-input"
                type="text"
                maxLength={18}
                value={playerName}
                onChange={(e) => onPlayerNameChange(e.target.value)}
                placeholder="Ej. Carlos"
                className="w-full h-10 sm:h-11 px-3.5 rounded-xl bg-white border border-stone-300 text-base sm:text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="room-name-input"
                className="block text-xs font-medium text-stone-600 mb-1"
              >
                Nombre de la sala{' '}
                <span className="font-normal text-stone-400">(opcional)</span>
              </label>
              <input
                id="room-name-input"
                type="text"
                maxLength={28}
                value={roomNameDraft}
                onChange={(e) => onRoomNameDraftChange(e.target.value)}
                placeholder="Ej. Noche en familia"
                className="w-full h-10 px-3.5 rounded-xl bg-white border border-stone-300/90 text-base sm:text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 transition-colors"
              />
            </div>
          </div>

          {/* Primary Actions */}
          <div data-tip="title-actions" className="mt-4 flex flex-col gap-2">
            <button
              type="button"
              data-start="true"
              onClick={onQuickPlay}
              disabled={connecting}
              className="w-full h-11 sm:h-12 px-4 sm:px-5 rounded-xl bg-stone-900 text-stone-50 text-sm font-semibold hover:bg-stone-800 active:scale-[0.99] transition-all flex items-center justify-between cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <span className="flex items-center gap-2.5">
                <Play className="w-4 h-4 fill-current" />
                Partida rápida
              </span>
              <span className="text-xs font-normal text-stone-300">
                Contra bots
              </span>
            </button>

            <button
              type="button"
              onClick={onCreateOnlineRoom}
              disabled={connecting}
              className="w-full h-11 px-4 sm:px-5 rounded-xl bg-white border border-stone-300 text-stone-900 text-sm font-semibold hover:bg-stone-100 active:scale-[0.99] transition-all flex items-center justify-between cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <span className="flex items-center gap-2.5">
                <Plus className="w-4 h-4" />
                {connecting ? 'Creando sala…' : 'Crear sala online'}
              </span>
              <span className="text-xs font-normal text-stone-500">
                Solo código + voz
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowJoin((v) => !v);
                setLocalError(null);
              }}
              aria-expanded={showJoin}
              className="w-full h-11 px-4 sm:px-5 rounded-xl bg-transparent border border-stone-300/80 text-stone-800 text-sm font-medium hover:bg-stone-200/50 transition-colors flex items-center justify-between cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2.5">
                <Users className="w-4 h-4" />
                Unirse con código
              </span>
              <ArrowRight className="w-4 h-4 text-stone-400" />
            </button>
          </div>

          {showJoin && (
            <form
              onSubmit={handleJoinSubmit}
              className="mt-3.5 pt-3.5 border-t border-stone-200 space-y-2"
            >
              <div className="flex gap-2">
                <label htmlFor="room-code-input" className="sr-only">
                  Código de sala
                </label>
                <input
                  id="room-code-input"
                  type="text"
                  maxLength={5}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  value={joinCode}
                  onChange={(e) => {
                    setJoinCode(e.target.value.toUpperCase());
                    setLocalError(null);
                  }}
                  placeholder="CÓDIGO"
                  className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-white border border-stone-300 font-mono text-base sm:text-sm tracking-[0.2em] uppercase text-stone-900 placeholder:text-stone-400 placeholder:tracking-normal focus:outline-none focus:border-stone-900"
                />
                <button
                  type="submit"
                  disabled={connecting}
                  className="h-11 px-4 rounded-xl bg-stone-900 text-white text-sm font-semibold hover:bg-stone-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {connecting ? 'Entrando…' : 'Entrar'}
                </button>
              </div>
              <p className="text-[11px] text-stone-500 leading-snug">
                ¿Te saliste de una partida? Escribe el mismo código para recuperar tu lugar.
              </p>
            </form>
          )}

          {displayError && (
            <p
              role="alert"
              className="mt-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2"
            >
              {displayError}
            </p>
          )}

          {/* Host's Saved Rooms ("Mis salas") */}
          {savedRooms.length > 0 && (
            <section
              aria-label="Mis salas creadas"
              className="mt-4 pt-4 border-t border-stone-200/90 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-stone-800">
                  Mis salas
                </h2>
                <span className="text-xs text-stone-500 tabular-nums">
                  {savedRooms.length}{' '}
                  {savedRooms.length === 1 ? 'guardada' : 'guardadas'}
                </span>
              </div>

              <ul className="space-y-1.5 max-h-[168px] overflow-y-auto thin-scroll pr-0.5">
                {savedRooms.map((room) => {
                  const isConfirming = confirmDeleteCode === room.roomCode;
                  const isDeleting = deletingRoomCode === room.roomCode;
                  return (
                    <li
                      key={room.roomCode}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/85 border border-stone-200/90"
                    >
                      <div className="min-w-0 flex-1">
                        {room.roomName ? (
                          <div className="flex items-baseline gap-1.5 min-w-0">
                            <span className="text-sm font-semibold text-stone-900 truncate leading-tight">
                              {room.roomName}
                            </span>
                            <span className="font-mono text-[11px] font-semibold tracking-[0.12em] text-stone-500 shrink-0 tabular-nums">
                              {room.roomCode}
                            </span>
                          </div>
                        ) : (
                          <div className="font-mono text-sm font-semibold tracking-[0.14em] text-stone-900 tabular-nums leading-tight">
                            {room.roomCode}
                          </div>
                        )}
                        <p className="text-[11px] text-stone-500 truncate mt-0.5 tabular-nums">
                          {formatRoomStatus(room)} · {room.boardArms}B ·{' '}
                          {room.humanCount}/{room.targetPlayerCount}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => {
                                setConfirmDeleteCode(null);
                                onDeleteSavedRoom(room.roomCode);
                              }}
                              aria-label={`Confirmar eliminar sala ${room.roomCode}`}
                              className="h-8 px-2.5 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              {isDeleting ? '…' : 'Eliminar'}
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteCode(null)}
                              aria-label={`Cancelar eliminación de sala ${room.roomCode}`}
                              className="w-8 h-8 rounded-lg border border-stone-300 bg-white text-stone-600 hover:bg-stone-100 flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              disabled={connecting || isDeleting}
                              onClick={() => onJoinOnlineRoom(room.roomCode)}
                              aria-label={`Entrar a la sala ${room.roomCode}`}
                              className="h-8 px-3 rounded-lg bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              Entrar
                            </button>
                            <button
                              type="button"
                              disabled={connecting || isDeleting}
                              onClick={() => setConfirmDeleteCode(room.roomCode)}
                              aria-label={`Eliminar sala ${room.roomCode}`}
                              title={`Eliminar sala ${room.roomCode}`}
                              className="w-8 h-8 rounded-lg border border-stone-200 bg-stone-50 text-stone-500 hover:text-red-700 hover:border-red-200 hover:bg-red-50 transition-colors flex items-center justify-center cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Minimalist live 3D board & color showcase switcher */}
          <div data-tip="title-customize" className="mt-4 sm:mt-5 pt-4 border-t border-stone-200/90 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-stone-500">
                Brazos
              </span>
              <div
                role="group"
                aria-label="Seleccionar tablero de vista previa"
                className="flex items-center gap-0.5 p-0.5 bg-stone-200/75 rounded-lg"
              >
                {([3, 4, 5, 6, 8] as BoardArms[]).map((arms) => (
                  <button
                    key={arms}
                    type="button"
                    aria-label={
                      arms === 3
                        ? 'Tablero triangular de 3 brazos'
                        : `Tablero de ${arms} brazos`
                    }
                    onClick={() => onPreviewArmsChange(arms)}
                    className={`px-2 py-1.5 sm:py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      previewArms === arms
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {arms}B
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-stone-500 whitespace-nowrap">
                Tablero ·{' '}
                <span className="text-stone-800">{activeFinishMeta.label}</span>
              </span>
              <div
                role="group"
                aria-label="Seleccionar color del tablero"
                className="flex items-center gap-1.5 shrink-0"
              >
                {BOARD_FINISH_OPTIONS.map((item) => {
                  const selected = previewFinish === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={item.label}
                      aria-label={`Tablero ${item.label}`}
                      aria-pressed={selected}
                      onClick={() => onPreviewFinishChange(item.id)}
                      className={`w-6 h-6 rounded-md transition-transform cursor-pointer shrink-0 ${
                        selected
                          ? 'ring-2 ring-stone-900 ring-offset-1 scale-105'
                          : 'border border-stone-900/20 hover:scale-110'
                      }`}
                      style={{ backgroundColor: item.swatchHex }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-stone-500">
                  Tu color ·{' '}
                  <span className="text-stone-800">
                    {isCustomActive
                      ? activeColorPalette.hex
                      : activeColorPalette.nameEs}
                  </span>
                </span>
                <span className="text-[11px] text-stone-400">
                  O crea el tuyo
                </span>
              </div>
              <div
                role="group"
                aria-label="Elegir o crear tu color de canicas"
                className="flex flex-wrap items-center gap-1.5"
              >
                {COLOR_ORDER.map((c) => {
                  const pal = MARBLE_PALETTE[c];
                  const selected = !isCustomActive && preferredColor === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      title={pal.nameEs}
                      aria-label={`Color ${pal.nameEs}`}
                      aria-pressed={selected}
                      onClick={() => onPreferredColorChange(c, null)}
                      className={`w-6 h-6 rounded-full transition-transform cursor-pointer shrink-0 ${
                        selected
                          ? 'ring-2 ring-stone-900 ring-offset-1 scale-105'
                          : 'border border-stone-900/20 hover:scale-110'
                      }`}
                      style={{ backgroundColor: pal.hex }}
                    />
                  );
                })}
                <label
                  title="Crear tu propio color"
                  className={`relative w-6 h-6 rounded-full cursor-pointer flex items-center justify-center transition-transform shrink-0 ${
                    isCustomActive
                      ? 'ring-2 ring-stone-900 ring-offset-1 scale-105'
                      : 'border border-stone-900/25 hover:scale-110'
                  }`}
                  style={
                    isCustomActive
                      ? {
                          backgroundColor: activeColorPalette.hex,
                          color: activeColorPalette.textOnColor,
                        }
                      : {
                          background:
                            'conic-gradient(from 0deg, #EF4444, #F59E0B, #10B981, #3B82F6, #8B5CF6, #EC4899, #EF4444)',
                        }
                  }
                >
                  <input
                    type="color"
                    aria-label="Crear tu propio color"
                    value={preferredCustomHex ?? activeColorPalette.hex}
                    onChange={(e) =>
                      onPreferredColorChange(preferredColor, e.target.value)
                    }
                    className="sr-only"
                  />
                  {isCustomActive ? (
                    <Pipette className="w-3 h-3 pointer-events-none" />
                  ) : (
                    <span className="w-3.5 h-3.5 rounded-full bg-white/95 text-stone-900 flex items-center justify-center pointer-events-none shadow-2xs">
                      <Plus className="w-2.5 h-2.5 stroke-[2.5]" />
                    </span>
                  )}
                </label>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Flat borderless desktop control hint (hidden on mobile where bottom sheet sits) */}
      <div className="hidden lg:flex text-xs text-stone-500 items-center gap-2 select-none">
        <span>Arrastrar: rotar tablero 3D</span>
        <span aria-hidden="true">·</span>
        <span>Rueda: acercar</span>
        <span aria-hidden="true">·</span>
        <span>Espacio / Enter: jugar</span>
      </div>
    </div>
  );
}
