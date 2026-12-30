import type { MarbleColorId } from '../game/types';
import { getHexLuminance, resolvePlayerPalette } from '../game/types';

export function TitleEmblem() {
  return (
    <div className="flex items-center gap-3.5">
      <svg
        width="44"
        height="44"
        viewBox="0 0 44 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect
          x="2"
          y="2"
          width="40"
          height="40"
          rx="11"
          fill="#1C1917"
        />
        {/* 6-arm minimalist star geometry */}
        <g stroke="#E8D8BE" strokeWidth="1.5" strokeLinecap="round" opacity="0.55">
          <line x1="22" y1="9" x2="22" y2="35" />
          <line x1="10.7" y1="15.5" x2="33.3" y2="28.5" />
          <line x1="33.3" y1="15.5" x2="10.7" y2="28.5" />
        </g>
        {/* Colored glass marbles around star */}
        <circle cx="22" cy="9.5" r="3.4" fill="#EAB308" />
        <circle cx="32.8" cy="15.7" r="3.4" fill="#2563EB" />
        <circle cx="32.8" cy="28.3" r="3.4" fill="#16A34A" />
        <circle cx="22" cy="34.5" r="3.4" fill="#D92D20" />
        <circle cx="11.2" cy="28.3" r="3.4" fill="#F5F5F4" />
        <circle cx="11.2" cy="15.7" r="3.4" fill="#EA580C" />
        {/* Center shortcut brass medallion */}
        <circle cx="22" cy="22" r="4.2" fill="#1C1917" stroke="#D9B566" strokeWidth="1.8" />
        <circle cx="22" cy="22" r="1.4" fill="#D9B566" />
      </svg>
      <div>
        <h1
          className="text-3xl sm:text-4xl font-bold tracking-tight text-stone-900 leading-none"
          style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
        >
          No te Enojes
        </h1>
        <p className="mt-1 text-xs font-medium text-stone-500 tracking-wide">
          Tablero 3D · Multijugador en línea
        </p>
      </div>
    </div>
  );
}

const PIP_POSITIONS: Record<number, Array<[number, number]>> = {
  1: [[16, 16]],
  2: [
    [9.5, 9.5],
    [22.5, 22.5],
  ],
  3: [
    [9, 9],
    [16, 16],
    [23, 23],
  ],
  4: [
    [9.5, 9.5],
    [22.5, 9.5],
    [9.5, 22.5],
    [22.5, 22.5],
  ],
  5: [
    [9, 9],
    [23, 9],
    [16, 16],
    [9, 23],
    [23, 23],
  ],
  6: [
    [9.5, 8.5],
    [22.5, 8.5],
    [9.5, 16],
    [22.5, 16],
    [9.5, 23.5],
    [22.5, 23.5],
  ],
};

export function DieFaceSvg({
  value,
  color,
  customHex,
  size = 30,
}: {
  value: number;
  color: MarbleColorId;
  customHex?: string | null;
  size?: number;
}) {
  const palette = resolvePlayerPalette(color, customHex);
  const pips = PIP_POSITIONS[value] ?? PIP_POSITIONS[1];
  const borderStroke =
    getHexLuminance(palette.hex) > 0.62
      ? 'rgba(28, 25, 23, 0.28)'
      : 'rgba(255, 255, 255, 0.26)';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="6.5"
        fill={palette.hex}
        stroke={borderStroke}
        strokeWidth="1.5"
      />
      {pips.map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r="2.6" fill={palette.pipHex} />
      ))}
    </svg>
  );
}
