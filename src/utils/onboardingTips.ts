export type TipTourId = 'title' | 'lobby' | 'playing';

export type TipPlacementSide = 'top' | 'bottom' | 'left' | 'right' | 'center';

export interface TipStep {
  id: string;
  targetSelector: string | null;
  title: string;
  body: string;
  preferredPlacement?: TipPlacementSide;
}

export interface RectLike {
  top: number;
  left: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

export interface TipPlacementResult {
  top: number;
  left: number;
  placement: TipPlacementSide;
  /** Offset in pixels from the card's left edge (used for top/bottom arrows) */
  arrowX: number | null;
  /** Offset in pixels from the card's top edge (used for left/right arrows) */
  arrowY: number | null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const TIP_STORAGE_KEYS: Record<TipTourId, string> = {
  title: 'nte3d_tips_seen_title_v1',
  lobby: 'nte3d_tips_seen_lobby_v1',
  playing: 'nte3d_tips_seen_playing_v1',
};

function resolveStorage(explicit?: StorageLike | null): StorageLike | null {
  if (explicit !== undefined) return explicit;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isTipTourSeen(
  tourId: TipTourId,
  storage?: StorageLike | null,
): boolean {
  const store = resolveStorage(storage);
  if (!store) return false;
  try {
    return store.getItem(TIP_STORAGE_KEYS[tourId]) === '1';
  } catch {
    return false;
  }
}

export function markTipTourSeen(
  tourId: TipTourId,
  storage?: StorageLike | null,
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    store.setItem(TIP_STORAGE_KEYS[tourId], '1');
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

export function resetAllTipTours(storage?: StorageLike | null): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    for (const key of Object.values(TIP_STORAGE_KEYS)) {
      store.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

export function getTipStepsForTour(
  tourId: TipTourId,
  options: { isOnline?: boolean; isHost?: boolean } = {},
): TipStep[] {
  if (tourId === 'title') {
    return [
      {
        id: 'title-name',
        targetSelector: '[data-tip="title-name"]',
        title: 'Tu nombre y nombre de sala',
        body: 'Tu nombre se guarda automáticamente para tus próximas partidas. Si creas sala online, también puedes ponerle nombre.',
        preferredPlacement: 'right',
      },
      {
        id: 'title-actions',
        targetSelector: '[data-tip="title-actions"]',
        title: 'Juega solo o con tu familia',
        body: 'Juega contra bots en Partida rápida, crea una sala con código o usa Unirse con código para entrar (o volver si te saliste).',
        preferredPlacement: 'right',
      },
      {
        id: 'title-customize',
        targetSelector: '[data-tip="title-customize"]',
        title: 'Personaliza tablero y canicas',
        body: 'Prueba tableros de 3 a 8 brazos, cambia el acabado de la mesa y elige o crea el color de tus canicas.',
        preferredPlacement: 'right',
      },
      {
        id: 'title-board-orbit',
        targetSelector: null,
        title: 'Gira el tablero en 3D',
        body: 'Arrastra sobre la mesa para girar el tablero alrededor del centro y acércalo o aléjalo cuando quieras.',
        preferredPlacement: 'center',
      },
    ];
  }

  if (tourId === 'lobby') {
    return [
      {
        id: 'lobby-code',
        targetSelector: '[data-tip="lobby-code"]',
        title: 'Código de invitación y regreso',
        body: 'Comparte este código o enlace con tu familia. Si alguien se desconecta o se sale, puede volver a entrar con el mismo código.',
        preferredPlacement: 'right',
      },
      {
        id: 'lobby-settings',
        targetSelector: '[data-tip="lobby-settings"]',
        title: 'Configura tablero y reglas',
        body: options.isHost
          ? 'Ajusta cuántos jugadores participan, los brazos del tablero (3 a 8), el color de la mesa y las reglas especiales.'
          : 'Aquí ves el tablero y las reglas que eligió el anfitrión antes de empezar la partida.',
        preferredPlacement: 'right',
      },
      {
        id: 'lobby-voice',
        targetSelector: '[data-tip="lobby-voice"]',
        title: 'Elige tu color y chat de voz',
        body: 'Escoge o crea el color de tus canicas y conéctate al chat de voz si quieren platicar durante el juego.',
        preferredPlacement: 'right',
      },
    ];
  }

  // 'playing' tour
  const steps: TipStep[] = [
    {
      id: 'playing-roll',
      targetSelector: '[data-testid="roll-dice-btn"]',
      title: 'Tira el dado en tu turno',
      body: 'Presiona aquí (o toca el dado 3D / barra Espaciadora). Necesitas sacar 1 o 6 para sacar una canica por la derecha.',
      preferredPlacement: 'top',
    },
    {
      id: 'playing-dock',
      targetSelector: '[data-tip="hud-dock"]',
      title: 'Elige qué canica mover',
      body: 'Al tirar, tus jugadas aparecerán aquí abajo y se iluminarán en el tablero. Toca un botón o directamente tu canica.',
      preferredPlacement: 'top',
    },
    {
      id: 'playing-camera',
      targetSelector: '[data-tip="hud-camera"]',
      title: 'Cambia la vista de cámara',
      body: 'Alterna entre vista Clásica, Cenital (desde arriba) y Mi brazo. También puedes arrastrar para rotar el tablero.',
      preferredPlacement: 'bottom',
    },
    {
      id: 'playing-resync',
      targetSelector: '[data-tip="hud-resync"]',
      title: 'Recargar si se traba',
      body: 'Si el internet falla o sientes que el turno se quedó congelado, toca aquí para resincronizar el tablero al instante.',
      preferredPlacement: 'bottom',
    },
  ];

  if (options.isOnline) {
    steps.push({
      id: 'playing-voice',
      targetSelector: '[data-tip="hud-voice"]',
      title: 'Voz y regreso con código',
      body: 'Conecta tu micrófono aquí para hablar en la sala. Si te sales, un Bot cuida tu lugar y puedes volver con el código de arriba.',
      preferredPlacement: 'bottom',
    });
  }

  steps.push({
    id: 'playing-rules-pause',
    targetSelector: '[data-tip="hud-rules-pause"]',
    title: 'Sonido, reglas y pausa',
    body: 'Silencia el audio, repasa las reglas o pausa la partida. Desde Pausa puedes volver a abrir esta guía cuando quieras.',
    preferredPlacement: 'bottom',
  });

  return steps;
}

function clamp(val: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, val));
}

/**
 * Pure placement calculator for anchored popup tips.
 * Always keeps the popover strictly inside the visible viewport with safe padding
 * across both desktop (1440x900) and mobile (390x844) screens.
 */
export function computeTipPlacement(
  targetRect: RectLike | null,
  viewport: { width: number; height: number },
  cardWidth: number,
  cardHeight: number,
  preferredPlacement: TipPlacementSide = 'bottom',
): TipPlacementResult {
  const pad = 12;
  const gap = 12;
  const safeW = Math.min(cardWidth, Math.max(200, viewport.width - pad * 2));
  const safeH = Math.min(cardHeight, Math.max(120, viewport.height - pad * 2));

  const centerResult = (): TipPlacementResult => ({
    top: Math.round(clamp((viewport.height - safeH) / 2, pad, viewport.height - safeH - pad)),
    left: Math.round(clamp((viewport.width - safeW) / 2, pad, viewport.width - safeW - pad)),
    placement: 'center',
    arrowX: null,
    arrowY: null,
  });

  if (
    !targetRect ||
    targetRect.width <= 0 ||
    targetRect.height <= 0 ||
    preferredPlacement === 'center'
  ) {
    return centerResult();
  }

  const targetCx = targetRect.left + targetRect.width / 2;
  const targetCy = targetRect.top + targetRect.height / 2;

  const spaceTop = targetRect.top - pad;
  const spaceBottom = viewport.height - targetRect.bottom - pad;
  const spaceLeft = targetRect.left - pad;
  const spaceRight = viewport.width - targetRect.right - pad;

  const canFit = (side: Exclude<TipPlacementSide, 'center'>): boolean => {
    if (side === 'top') return spaceTop >= safeH + gap;
    if (side === 'bottom') return spaceBottom >= safeH + gap;
    if (side === 'left') return spaceLeft >= safeW + gap;
    return spaceRight >= safeW + gap;
  };

  // On narrow viewports, prefer vertical (top/bottom) before horizontal sides
  const isNarrow = viewport.width < 640;
  const candidates: Array<Exclude<TipPlacementSide, 'center'>> = isNarrow
    ? preferredPlacement === 'top'
      ? ['top', 'bottom']
      : ['bottom', 'top']
    : preferredPlacement === 'right'
      ? ['right', 'bottom', 'top', 'left']
      : preferredPlacement === 'left'
        ? ['left', 'bottom', 'top', 'right']
        : preferredPlacement === 'top'
          ? ['top', 'bottom', 'right', 'left']
          : ['bottom', 'top', 'right', 'left'];

  let chosen: TipPlacementSide = 'center';
  for (const side of candidates) {
    if (canFit(side)) {
      chosen = side;
      break;
    }
  }

  // If neither side has full room, pick whichever vertical side has more clearance
  if (chosen === 'center') {
    if (Math.max(spaceTop, spaceBottom) >= 110) {
      chosen = spaceTop >= spaceBottom ? 'top' : 'bottom';
    } else {
      return centerResult();
    }
  }

  if (chosen === 'top' || chosen === 'bottom') {
    const rawTop =
      chosen === 'top'
        ? targetRect.top - safeH - gap
        : targetRect.bottom + gap;
    const top = Math.round(clamp(rawTop, pad, viewport.height - safeH - pad));
    const left = Math.round(
      clamp(targetCx - safeW / 2, pad, viewport.width - safeW - pad),
    );
    const arrowX = Math.round(clamp(targetCx - left, 20, safeW - 20));
    return { top, left, placement: chosen, arrowX, arrowY: null };
  }

  const rawLeft =
    chosen === 'right'
      ? targetRect.right + gap
      : targetRect.left - safeW - gap;
  const left = Math.round(clamp(rawLeft, pad, viewport.width - safeW - pad));
  const top = Math.round(
    clamp(targetCy - safeH / 2, pad, viewport.height - safeH - pad),
  );
  const arrowY = Math.round(clamp(targetCy - top, 20, safeH - 20));
  return { top, left, placement: chosen, arrowX: null, arrowY };
}
