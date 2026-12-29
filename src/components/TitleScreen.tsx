import { useState } from 'react';
import { ArrowRight, Play, Plus, Users } from 'lucide-react';
import type { BoardArms, BoardFinish } from '../game/types';
import { TitleEmblem } from './TitleEmblem';

interface TitleScreenProps {
  playerName: string;
  onPlayerNameChange: (name: string) => void;
  initialJoinCode: string;
  previewArms: BoardArms;
  previewFinish: BoardFinish;
  onPreviewArmsChange: (arms: BoardArms) => void;
  onPreviewFinishChange: (finish: BoardFinish) => void;
  onQuickPlay: () => void;
  onCreateOnlineRoom: () => void;
  onJoinOnlineRoom: (code: string) => void;
  errorMessage: string | null;
  connecting: boolean;
}

export function TitleScreen({
  playerName,
  onPlayerNameChange,
  initialJoinCode,
  previewArms,
  previewFinish,
  onPreviewArmsChange,
  onPreviewFinishChange,
  onQuickPlay,
  onCreateOnlineRoom,
  onJoinOnlineRoom,
  errorMessage,
  connecting,
}: TitleScreenProps) {
  const [showJoin, setShowJoin] = useState(Boolean(initialJoinCode));
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [localError, setLocalError] = useState<string | null>(null);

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
        <div className="bg-[#faf8f4]/95 backdrop-blur-xs border border-stone-900/12 rounded-2xl shadow-lg p-4 sm:p-6 lg:p-7 max-h-[60dvh] lg:max-h-[calc(100dvh-5rem)] overflow-y-auto thin-scroll">
          <TitleEmblem />

          <div className="mt-4 sm:mt-5">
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
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-stone-300 text-base sm:text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 transition-colors"
            />
          </div>

          {/* Primary Actions */}
          <div className="mt-4 flex flex-col gap-2">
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
              className="mt-3.5 pt-3.5 border-t border-stone-200 flex gap-2"
            >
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

          {/* Minimalist live 3D board showcase switcher */}
          <div className="mt-4 sm:mt-5 pt-4 border-t border-stone-200/90 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-stone-500">
                Vista tablero
              </span>
              <div
                role="group"
                aria-label="Seleccionar tablero de vista previa"
                className="flex items-center gap-1 p-0.5 bg-stone-200/75 rounded-lg"
              >
                {([4, 5, 6, 8] as BoardArms[]).map((arms) => (
                  <button
                    key={arms}
                    type="button"
                    onClick={() => onPreviewArmsChange(arms)}
                    className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
              <span className="text-xs font-medium text-stone-500">
                Material
              </span>
              <div
                role="group"
                aria-label="Seleccionar acabado del tablero"
                className="flex items-center gap-1 p-0.5 bg-stone-200/75 rounded-lg"
              >
                {(
                  [
                    { id: 'birch', label: 'Madera' },
                    { id: 'acrylic', label: 'Acrílico' },
                    { id: 'walnut', label: 'Nogal' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onPreviewFinishChange(item.id)}
                    className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      previewFinish === item.id
                        ? 'bg-white text-stone-900 shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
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
