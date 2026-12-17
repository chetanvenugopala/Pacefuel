import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Info, RotateCcw, Activity } from 'lucide-react';

interface MuscleMapProps {
  recovery: { [key: string]: number };
  onMuscleClick?: (muscle: string) => void;
  selectedMuscle?: string;
}

type BodySide = 'front' | 'back';

type PathShape = {
  d: string;
  mirror?: boolean;
};

type MuscleRegion = {
  id: string;
  label: string;
  side: BodySide;
  shapes: PathShape[];
};

const VIEWBOX_WIDTH = 260;

// Unified half-body path from crown (130, 20) down the left side to foot and back up to crotch (130, 278),
// mirrored cleanly across x = 130 for a single seamless anatomical silhouette.
const HALF_BODY_LEFT =
  'M130 20 C114 20 107 33 109 50 C110 62 117 72 121 77 L119 91 C108 97 87 103 72 112 C60 120 55 138 52 162 L44 206 C40 226 36 244 33 258 C31 267 33 275 39 278 C44 280 48 275 50 267 L56 242 L65 204 C70 182 75 162 79 148 C80 170 85 198 89 222 C90 238 86 254 84 272 C80 302 82 342 89 378 C91 394 88 418 89 444 C90 464 95 482 96 495 C92 504 88 513 92 518 C96 522 108 522 112 516 C114 510 112 498 111 486 C114 462 118 432 117 402 C116 376 121 344 124 306 C126 290 128 280 130 278';

const HALF_BODY_RIGHT =
  'C132 280 134 290 136 306 C139 344 144 376 143 402 C142 432 146 462 149 486 C148 498 146 510 148 516 C152 522 164 522 168 518 C172 513 168 504 164 495 C165 482 170 464 171 444 C172 418 169 394 171 378 C178 342 180 302 176 272 C174 254 170 238 171 222 C175 198 180 170 181 148 C185 162 190 182 195 204 L204 242 L210 267 C212 275 216 280 221 278 C227 275 229 267 227 258 C224 244 220 226 216 206 L208 162 C205 138 200 120 188 112 C173 103 152 97 141 91 L139 77 C143 72 150 62 151 50 C153 33 146 20 130 20 Z';

const FULL_BODY_SILHOUETTE = `${HALF_BODY_LEFT} ${HALF_BODY_RIGHT}`;

const MUSCLE_REGIONS: MuscleRegion[] = [
  // ANTERIOR (FRONT)
  {
    id: 'shoulders',
    label: 'Shoulders',
    side: 'front',
    shapes: [
      { d: 'M96 105 C82 108 71 117 65 131 C70 137 82 135 94 125 C98 119 100 111 96 105 Z' },
      { d: 'M96 105 C82 108 71 117 65 131 C70 137 82 135 94 125 C98 119 100 111 96 105 Z', mirror: true },
    ],
  },
  {
    id: 'chest',
    label: 'Chest',
    side: 'front',
    shapes: [
      { d: 'M126 116 C112 115 97 119 88 128 C84 137 86 149 95 154 C107 158 119 156 126 149 C128 138 128 126 126 116 Z' },
      { d: 'M126 116 C112 115 97 119 88 128 C84 137 86 149 95 154 C107 158 119 156 126 149 C128 138 128 126 126 116 Z', mirror: true },
    ],
  },
  {
    id: 'biceps',
    label: 'Biceps',
    side: 'front',
    shapes: [
      { d: 'M65 139 C58 152 56 170 59 187 C63 195 70 195 74 186 C77 170 76 152 72 140 Z' },
      { d: 'M65 139 C58 152 56 170 59 187 C63 195 70 195 74 186 C77 170 76 152 72 140 Z', mirror: true },
    ],
  },
  {
    id: 'forearms',
    label: 'Forearms',
    side: 'front',
    shapes: [
      { d: 'M56 198 C50 212 46 230 44 246 C46 252 52 252 55 245 C59 230 62 214 63 200 Z' },
      { d: 'M56 198 C50 212 46 230 44 246 C46 252 52 252 55 245 C59 230 62 214 63 200 Z', mirror: true },
    ],
  },
  {
    id: 'abs',
    label: 'Abs & Core',
    side: 'front',
    shapes: [
      // Upper 4-pack + lower V
      { d: 'M111 163 C111 160 125 160 127 163 L127 180 C123 183 115 183 111 180 Z' },
      { d: 'M111 163 C111 160 125 160 127 163 L127 180 C123 183 115 183 111 180 Z', mirror: true },
      { d: 'M111 186 C115 185 123 185 127 186 L127 205 C123 208 115 208 111 205 Z' },
      { d: 'M111 186 C115 185 123 185 127 186 L127 205 C123 208 115 208 111 205 Z', mirror: true },
      { d: 'M112 211 C116 210 123 210 127 211 L127 241 C122 245 117 238 113 228 Z' },
      { d: 'M112 211 C116 210 123 210 127 211 L127 241 C122 245 117 238 113 228 Z', mirror: true },
    ],
  },
  {
    id: 'quads',
    label: 'Quads',
    side: 'front',
    shapes: [
      { d: 'M90 278 C84 306 85 340 92 368 C99 375 109 372 114 358 C119 332 120 302 116 278 C108 275 98 275 90 278 Z' },
      { d: 'M90 278 C84 306 85 340 92 368 C99 375 109 372 114 358 C119 332 120 302 116 278 C108 275 98 275 90 278 Z', mirror: true },
    ],
  },
  {
    id: 'calves',
    label: 'Calves',
    side: 'front',
    shapes: [
      { d: 'M94 392 C90 412 91 436 96 458 C101 466 108 464 111 452 C114 432 114 410 109 392 Z' },
      { d: 'M94 392 C90 412 91 436 96 458 C101 466 108 464 111 452 C114 432 114 410 109 392 Z', mirror: true },
    ],
  },

  // POSTERIOR (BACK)
  {
    id: 'traps',
    label: 'Traps',
    side: 'back',
    shapes: [
      { d: 'M121 90 C112 98 100 104 94 112 C104 126 118 138 130 148 C142 138 156 126 166 112 C160 104 148 98 139 90 C134 93 126 93 121 90 Z' },
    ],
  },
  {
    id: 'shoulders',
    label: 'Rear Delts',
    side: 'back',
    shapes: [
      { d: 'M94 107 C80 110 70 119 65 132 C71 138 83 136 93 126 C97 120 98 113 94 107 Z' },
      { d: 'M94 107 C80 110 70 119 65 132 C71 138 83 136 93 126 C97 120 98 113 94 107 Z', mirror: true },
    ],
  },
  {
    id: 'upper-back',
    label: 'Upper Back & Lats',
    side: 'back',
    shapes: [
      { d: 'M95 129 C85 141 82 162 86 184 C91 198 104 205 124 198 C126 178 125 156 118 140 Z' },
      { d: 'M95 129 C85 141 82 162 86 184 C91 198 104 205 124 198 C126 178 125 156 118 140 Z', mirror: true },
    ],
  },
  {
    id: 'triceps',
    label: 'Triceps',
    side: 'back',
    shapes: [
      { d: 'M65 139 C58 152 56 170 59 187 C63 195 70 195 74 186 C77 170 76 152 72 140 Z' },
      { d: 'M65 139 C58 152 56 170 59 187 C63 195 70 195 74 186 C77 170 76 152 72 140 Z', mirror: true },
    ],
  },
  {
    id: 'lower-back',
    label: 'Lower Back',
    side: 'back',
    shapes: [
      { d: 'M105 204 C101 218 101 234 106 248 C114 252 124 252 130 247 C136 252 146 252 154 248 C159 234 159 218 155 204 C146 208 136 208 130 204 C124 208 114 208 105 204 Z' },
    ],
  },
  {
    id: 'glutes',
    label: 'Glutes',
    side: 'back',
    shapes: [
      { d: 'M90 254 C84 268 85 288 94 299 C104 306 118 302 126 290 C128 276 126 262 119 253 Z' },
      { d: 'M90 254 C84 268 85 288 94 299 C104 306 118 302 126 290 C128 276 126 262 119 253 Z', mirror: true },
    ],
  },
  {
    id: 'hamstrings',
    label: 'Hamstrings',
    side: 'back',
    shapes: [
      { d: 'M91 306 C86 330 87 354 93 374 C100 380 110 377 114 364 C118 342 119 320 116 302 Z' },
      { d: 'M91 306 C86 330 87 354 93 374 C100 380 110 377 114 364 C118 342 119 320 116 302 Z', mirror: true },
    ],
  },
  {
    id: 'calves',
    label: 'Calves',
    side: 'back',
    shapes: [
      { d: 'M94 392 C89 412 91 436 96 458 C101 466 108 464 112 452 C115 432 114 410 109 392 Z' },
      { d: 'M94 392 C89 412 91 436 96 458 C101 466 108 464 112 452 C115 432 114 410 109 392 Z', mirror: true },
    ],
  },
];

function getRecoveryPalette(score: number, selected: boolean) {
  if (selected) {
    return {
      fill: 'rgba(13, 99, 27, 0.72)',
      stroke: '#0d631b',
      text: 'text-primary',
      badgeBg: 'bg-primary/15',
      glow: 'drop-shadow(0 0 12px rgba(13, 99, 27, 0.35))',
    };
  }

  if (score > 80) {
    return {
      fill: 'rgba(34, 197, 94, 0.34)',
      stroke: 'rgba(21, 128, 61, 0.85)',
      text: 'text-green-600',
      badgeBg: 'bg-green-500/15',
      glow: 'none',
    };
  }

  if (score > 50) {
    return {
      fill: 'rgba(245, 158, 11, 0.32)',
      stroke: 'rgba(180, 83, 9, 0.85)',
      text: 'text-amber-600',
      badgeBg: 'bg-amber-500/15',
      glow: 'none',
    };
  }

  return {
    fill: 'rgba(239, 68, 68, 0.32)',
    stroke: 'rgba(185, 28, 28, 0.88)',
    text: 'text-red-600',
    badgeBg: 'bg-red-500/15',
    glow: 'none',
  };
}

function getRecoveryLabel(score: number) {
  if (score > 80) return 'Ready';
  if (score > 50) return 'Manage Load';
  return 'Fatigued';
}

function renderShape(shape: PathShape, fill: string, stroke: string, key: string, selected: boolean) {
  return (
    <motion.path
      key={key}
      d={shape.d}
      transform={shape.mirror ? `translate(${VIEWBOX_WIDTH} 0) scale(-1 1)` : undefined}
      fill={fill}
      stroke={stroke}
      strokeWidth={selected ? 1.8 : 1.25}
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  );
}

export default function MuscleMap({
  recovery,
  onMuscleClick,
  selectedMuscle,
}: MuscleMapProps) {
  const [view, setView] = useState<BodySide>('front');
  const [hoveredMuscle, setHoveredMuscle] = useState<string | null>(null);

  const activeMuscleId = hoveredMuscle || selectedMuscle;
  const activeRegion = MUSCLE_REGIONS.find(
    (region) => region.id === activeMuscleId && region.side === view,
  ) || MUSCLE_REGIONS.find((region) => region.id === activeMuscleId);

  const activeRecovery = activeMuscleId ? (recovery[activeMuscleId] ?? 100) : null;

  const renderBody = (side: BodySide) => {
    const visibleRegions = MUSCLE_REGIONS.filter((region) => region.side === side);

    return (
      <motion.div
        key={side}
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: -12, scale: 0.98 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        className="relative w-full"
      >
        <svg viewBox="0 0 260 536" className="mx-auto h-auto w-full max-w-[300px] select-none">
          <defs>
            <linearGradient id={`body-grad-${side}`} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#f8fbf6" />
              <stop offset="55%" stopColor="#edf4e8" />
              <stop offset="100%" stopColor="#dde8d6" />
            </linearGradient>
            <linearGradient id={`body-stroke-${side}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#b5c6ae" />
              <stop offset="100%" stopColor="#8ca287" />
            </linearGradient>
            <filter id={`body-shadow-${side}`} x="-15%" y="-10%" width="130%" height="125%">
              <feDropShadow dx="0" dy="14" stdDeviation="10" floodColor="rgba(13, 40, 18, 0.12)" />
            </filter>
          </defs>

          {/* Subtle floor shadow */}
          <ellipse cx="130" cy="522" rx="52" ry="7" fill="rgba(13, 40, 18, 0.08)" />

          {/* Unified Seamless Anatomical Body Silhouette */}
          <path
            d={FULL_BODY_SILHOUETTE}
            fill={`url(#body-grad-${side})`}
            stroke={`url(#body-stroke-${side})`}
            strokeWidth="1.75"
            strokeLinejoin="round"
            filter={`url(#body-shadow-${side})`}
          />

          {/* Subtle Anatomical Contours */}
          {side === 'front' ? (
            <g stroke="rgba(112, 122, 108, 0.35)" strokeWidth="1.1" fill="none" strokeLinecap="round">
              {/* Collarbone / Clavicle */}
              <path d="M102 104 Q118 112 130 110 Q142 112 158 104" />
              {/* Center linea alba */}
              <path d="M130 116 L130 245" strokeDasharray="3 4" />
              {/* Kneecap subtle arcs */}
              <path d="M97 382 Q103 386 109 382" />
              <path d="M151 382 Q157 386 163 382" />
            </g>
          ) : (
            <g stroke="rgba(112, 122, 108, 0.35)" strokeWidth="1.1" fill="none" strokeLinecap="round">
              {/* Spine line */}
              <path d="M130 94 L130 246" strokeDasharray="3 4" />
              {/* Shoulder blade hint */}
              <path d="M105 135 Q112 155 108 175" />
              <path d="M155 135 Q148 155 152 175" />
            </g>
          )}

          {/* Interactive Muscle Regions */}
          {visibleRegions.map((region) => {
            const score = recovery[region.id] ?? 100;
            const isSelected = selectedMuscle === region.id;
            const isHovered = hoveredMuscle === region.id;
            const palette = getRecoveryPalette(score, isSelected || isHovered);

            return (
              <motion.g
                key={`${side}-${region.id}`}
                onClick={() => onMuscleClick?.(region.id)}
                onMouseEnter={() => setHoveredMuscle(region.id)}
                onMouseLeave={() => setHoveredMuscle(null)}
                className="cursor-pointer"
                style={{ filter: palette.glow, transformBox: 'fill-box', transformOrigin: 'center' }}
                whileHover={{ scale: 1.015 }}
                whileTap={{ scale: 0.985 }}
                animate={isSelected ? { opacity: [0.9, 1, 0.9] } : { opacity: 1 }}
                transition={isSelected ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.15 }}
              >
                {region.shapes.map((shape, index) =>
                  renderShape(shape, palette.fill, palette.stroke, `${region.id}-${index}`, isSelected || isHovered),
                )}
              </motion.g>
            );
          })}
        </svg>
      </motion.div>
    );
  };

  return (
    <div className="relative overflow-hidden rounded-[2.5rem] border border-surface-container bg-[radial-gradient(circle_at_top,_rgba(13,99,27,0.10),_transparent_45%),linear-gradient(180deg,_rgba(255,255,255,0.96),_rgba(241,247,237,0.96))] p-6 shadow-sm">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(13,99,27,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(13,99,27,0.03)_1px,transparent_1px)] bg-[size:28px_28px] opacity-40" />

      <div className="relative z-10 flex items-start justify-between gap-4">
        <div className="space-y-1.5">
          <span className="font-label text-[10px] uppercase tracking-[0.25em] text-primary font-bold flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5" /> Biometric Muscle Atlas
          </span>
          <h3 className="font-headline text-2xl font-black tracking-tight text-on-surface">
            {view === 'front' ? 'Anterior View' : 'Posterior View'}
          </h3>
          <p className="text-xs text-outline font-body">
            Tap any muscle group to inspect recovery &amp; readiness.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setView(view === 'front' ? 'back' : 'front')}
          className="inline-flex items-center gap-2 rounded-2xl border border-surface-container bg-white/85 px-3.5 py-2.5 text-outline transition-colors hover:text-primary shadow-sm"
        >
          <RotateCcw className="h-4 w-4" />
          <span className="font-label text-[10px] uppercase tracking-widest font-bold">
            Flip
          </span>
        </button>
      </div>

      {/* Front / Back Switcher */}
      <div className="relative z-10 mt-5 flex items-center justify-center">
        <div className="flex gap-1.5 rounded-2xl bg-surface-container p-1 border border-white/70 shadow-inner">
          {(['front', 'back'] as BodySide[]).map((side) => (
            <button
              key={side}
              type="button"
              onClick={() => setView(side)}
              className={`rounded-xl px-5 py-2 font-label text-[10px] font-bold uppercase tracking-widest transition-all ${
                view === side
                  ? 'bg-primary text-on-primary shadow-md shadow-primary/20'
                  : 'text-outline hover:bg-white/70'
              }`}
            >
              {side}
            </button>
          ))}
        </div>
      </div>

      {/* Anatomical SVG */}
      <div className="relative z-10 mt-4">
        <AnimatePresence mode="wait">{renderBody(view)}</AnimatePresence>
      </div>

      {/* Legend + Selected Muscle Card */}
      <div className="relative z-10 mt-5 space-y-4">
        <div className="flex flex-wrap items-center justify-center gap-2">
          {[
            { label: 'Ready (80%+)', className: 'bg-green-500/15 text-green-700 border-green-500/20' },
            { label: 'Moderate (51–80%)', className: 'bg-amber-500/15 text-amber-700 border-amber-500/20' },
            { label: 'Fatigued (≤50%)', className: 'bg-red-500/15 text-red-700 border-red-500/20' },
          ].map((item) => (
            <span
              key={item.label}
              className={`rounded-full border px-3 py-1 font-label text-[9px] font-bold uppercase tracking-widest ${item.className}`}
            >
              {item.label}
            </span>
          ))}
        </div>

        <AnimatePresence mode="wait">
          <motion.div
            key={`${view}-${activeRegion?.id ?? 'overview'}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="rounded-3xl border border-white/80 bg-white/85 p-4 shadow-sm"
          >
            {activeRegion && activeRecovery !== null ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="font-label text-[9px] uppercase tracking-[0.2em] text-outline font-bold">
                      Muscle Readiness
                    </p>
                    <h4 className="font-headline text-xl font-black tracking-tight text-on-surface">
                      {activeRegion.label}
                    </h4>
                  </div>
                  <div className={`rounded-2xl px-3.5 py-2 font-headline text-lg font-black ${getRecoveryPalette(activeRecovery, false).text} ${getRecoveryPalette(activeRecovery, false).badgeBg}`}>
                    {activeRecovery}%
                  </div>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-surface-container">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${activeRecovery}%` }}
                    transition={{ duration: 0.45, ease: 'easeOut' }}
                    className={`h-full rounded-full ${
                      activeRecovery > 80
                        ? 'bg-green-500'
                        : activeRecovery > 50
                          ? 'bg-amber-500'
                          : 'bg-red-500'
                    }`}
                  />
                </div>
                <p className="text-xs text-outline">
                  Status: <span className="font-semibold text-on-surface">{getRecoveryLabel(activeRecovery)}</span> — adjust sets &amp; intensity accordingly.
                </p>
              </div>
            ) : (
              <div className="flex items-start gap-3">
                <Info className="mt-0.5 h-4 w-4 text-primary shrink-0" />
                <p className="text-xs text-outline leading-relaxed">
                  Tap or hover any muscle group on the body map to inspect its recovery score and readiness.
                </p>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
