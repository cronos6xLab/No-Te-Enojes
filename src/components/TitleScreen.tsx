import { useState } from 'react';
import { ArrowRight, LogOut, Play, Plus, Users } from 'lucide-react';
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
  signedInLabel: string | null;
  onSignOut: () => void;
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
  signedInLabel,
  onSignOut,
  errorMessage,
  connecting,
}: TitleScreenProps) {
  const [showJoin, setShowJoin] = useState(Boolean(initialJoinCode));
  const [joinCode, setJoinCode] = useState(initialJoinCode);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = joinCode.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
    if (cleaned.length < 4) {
      setLocalError('Escribe el código de 5 caracteres de la sala.');
      return;
    }
    setLocalError(null);
    onJoinOnlineRoom(cleaned);
  };

  const displayError = localError || errorMessage;

  return (
    <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-5 sm:p-8">
      <div className="my-auto w-full max-w-[390px] pointer-events-auto">
        <div className="bg-[#faf8f4]/96 border border-stone-900/12 rounded-2xl shadow-lg p-6 sm:p-7">
          <TitleEmblem />

          <div className="mt-6">
            <label
              htmlFor="player-name-input"
              className="block text-xs font-medium text-stone-600 mb-1.5"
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
              className="w-full h-11 px-3.5 rounded-xl bg-white border border-stone-300 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-900 transition-colors"
            />
          </div>

          {/* Primary Actions (<= 3 crisp actions) */}
          <div className="mt-5 flex flex-col gap-2.5">
            <button
              type="button"
              data-start="true"
              onClick={onQuickPlay}
              disabled={connecting}
              className="w-full h-12 px-5 rounded-xl bg-stone-900 text-stone-50 text-sm font-semibold hover:bg-stone-800 active:scale-[0.99] transition-all flex items-center justify-between cursor-pointer disabled:opacity-60 whitespace-nowrap"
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
              className="w-full h-11 px-5 rounded-xl bg-white border border-stone-300 text-stone-900 text-sm font-semibold hover:bg-stone-100 active:scale-[0.99] transition-all flex items-center justify-between cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <span className="flex items-center gap-2.5">
                <Plus className="w-4 h-4" />
                Crear sala online
              </span>
              <span className="text-xs font-normal text-stone-500">
                Código + voz
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowJoin((v) => !v);
                setLocalError(null);
              }}
              aria-expanded={showJoin}
              className="w-full h-11 px-5 rounded-xl bg-transparent border border-stone-300/80 text-stone-800 text-sm font-medium hover:bg-stone-200/50 transition-colors flex items-center justify-between cursor-pointer whitespace-nowrap"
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
              className="mt-4 pt-4 border-t border-stone-200 flex gap-2"
            >
              <label htmlFor="room-code-input" className="sr-only">
                Código de sala
              </label>
              <input
                id="room-code-input"
                type="text"
                maxLength={6}
                value={joinCode}
                onChange={(e) => {
                  setJoinCode(e.target.value.toUpperCase());
                  setLocalError(null);
                }}
                placeholder="CÓDIGO"
                className="flex-1 h-11 px-3.5 rounded-xl bg-white border border-stone-300 font-mono text-sm tracking-[0.2em] uppercase text-stone-900 placeholder:text-stone-400 placeholder:tracking-normal focus:outline-none focus:border-stone-900"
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

          {signedInLabel && (
            <div className="mt-3.5 flex items-center justify-between gap-2 text-xs text-stone-600 bg-stone-100/90 border border-stone-200/80 rounded-xl px-3 py-2">
              <span className="truncate">
                Online como <strong className="font-semibold text-stone-900">{signedInLabel}</strong>
              </span>
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1 text-stone-500 hover:text-stone-900 font-medium cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Salir
              </button>
            </div>
          )}

          {/* Minimalist live 3D board showcase switcher */}
          <div className="mt-6 pt-5 border-t border-stone-200/90 space-y-3">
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
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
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

      {/* Flat borderless bottom safe-margin control hint */}
      <div className="text-xs text-stone-500 flex items-center gap-2 select-none">
        <span>Arrastrar: rotar tablero 3D</span>
        <span aria-hidden="true">·</span>
        <span>Rueda: acercar</span>
        <span aria-hidden="true">·</span>
        <span>Espacio / Enter: jugar</span>
      </div>
    </div>
  );
}
