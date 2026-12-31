import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Lightbulb, X } from 'lucide-react';
import type { RectLike, TipPlacementResult, TipStep } from '../utils/onboardingTips';
import { computeTipPlacement } from '../utils/onboardingTips';

interface GuidedTipsPopoverProps {
  steps: TipStep[];
  open: boolean;
  onFinish: () => void;
  onDismiss: () => void;
}

const DEFAULT_CARD_WIDTH = 312;
const DEFAULT_CARD_HEIGHT = 186;

export function GuidedTipsPopover({
  steps,
  open,
  onFinish,
  onDismiss,
}: GuidedTipsPopoverProps) {
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<RectLike | null>(null);
  const [placement, setPlacement] = useState<TipPlacementResult>({
    top: 24,
    left: 24,
    placement: 'center',
    arrowX: null,
    arrowY: null,
  });
  const cardRef = useRef<HTMLDivElement | null>(null);

  // Reset to step 0 whenever the tour opens or switches step list
  useEffect(() => {
    if (open) {
      setStepIndex(0);
    }
  }, [open, steps]);

  const currentStep = open && steps.length > 0 ? steps[Math.min(stepIndex, steps.length - 1)] : null;
  const isFirst = stepIndex <= 0;
  const isLast = stepIndex >= steps.length - 1;

  const measureAndPlace = useCallback(() => {
    if (!open || !currentStep) return;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardW = cardRef.current?.offsetWidth || Math.min(DEFAULT_CARD_WIDTH, vw - 24);
    const cardH = cardRef.current?.offsetHeight || DEFAULT_CARD_HEIGHT;

    let rect: RectLike | null = null;
    if (currentStep.targetSelector) {
      const el = document.querySelector<HTMLElement>(currentStep.targetSelector);
      if (el) {
        const domRect = el.getBoundingClientRect();
        if (domRect.width > 0 && domRect.height > 0) {
          rect = {
            top: domRect.top,
            left: domRect.left,
            width: domRect.width,
            height: domRect.height,
            right: domRect.right,
            bottom: domRect.bottom,
          };
        }
      }
    }

    setTargetRect(rect);
    setPlacement(
      computeTipPlacement(
        rect,
        { width: vw, height: vh },
        cardW,
        cardH,
        currentStep.preferredPlacement ?? 'bottom',
      ),
    );
  }, [open, currentStep]);

  // Gently scroll target element into view inside scrollable panels when switching step
  useEffect(() => {
    if (!open || !currentStep?.targetSelector) return;
    const el = document.querySelector<HTMLElement>(currentStep.targetSelector);
    if (el) {
      try {
        el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      } catch {
        // Ignore browsers without smooth scrollIntoView options
      }
    }
  }, [open, currentStep]);

  useLayoutEffect(() => {
    if (!open || !currentStep) return;
    measureAndPlace();
    const raf = requestAnimationFrame(measureAndPlace);
    const settleTimer = window.setTimeout(measureAndPlace, 180);

    window.addEventListener('resize', measureAndPlace);
    window.addEventListener('scroll', measureAndPlace, true);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(settleTimer);
      window.removeEventListener('resize', measureAndPlace);
      window.removeEventListener('scroll', measureAndPlace, true);
    };
  }, [open, currentStep, measureAndPlace]);

  // Keyboard shortcuts while tips are open (Escape dismisses, Left/Right navigate)
  useEffect(() => {
    if (!open || !currentStep) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onDismiss();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        if (isLast) {
          onFinish();
        } else {
          setStepIndex((i) => Math.min(steps.length - 1, i + 1));
        }
      } else if (e.key === 'ArrowLeft' && !isFirst) {
        e.preventDefault();
        e.stopPropagation();
        setStepIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, currentStep, isFirst, isLast, steps.length, onFinish, onDismiss]);

  if (!open || !currentStep) return null;

  return (
    <div
      data-testid="guided-tips-layer"
      className="fixed inset-0 z-40 pointer-events-none"
    >
      {/* Light unobtrusive scrim so the 3D board & target button stay clearly visible */}
      <div
        className="fixed inset-0 bg-stone-950/15 pointer-events-auto"
        onClick={onDismiss}
        aria-hidden="true"
      />

      {/* Crisp spotlight ring around the currently explained button/control */}
      {targetRect && (
        <div
          data-testid="guided-tip-spotlight"
          aria-hidden="true"
          className="fixed pointer-events-none rounded-xl ring-2 ring-amber-500 shadow-[0_0_0_5px_rgba(245,158,11,0.22)] transition-all duration-200"
          style={{
            top: Math.max(2, targetRect.top - 4),
            left: Math.max(2, targetRect.left - 4),
            width: targetRect.width + 8,
            height: targetRect.height + 8,
          }}
        />
      )}

      {/* Anchored Popover Card */}
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="false"
        aria-labelledby="guided-tip-title"
        data-testid="guided-tip-card"
        data-tip-step={currentStep.id}
        className="fixed pointer-events-auto w-[min(312px,calc(100vw-24px))] bg-[#faf8f4] border border-stone-900/18 rounded-2xl shadow-xl p-4 space-y-3 transition-[top,left] duration-200"
        style={{
          top: placement.top,
          left: placement.left,
        }}
      >
        {/* Directional caret pointing toward the highlighted button */}
        {placement.placement === 'bottom' && placement.arrowX !== null && (
          <span
            aria-hidden="true"
            className="absolute -top-2 w-3.5 h-3.5 rotate-45 bg-[#faf8f4] border-l border-t border-stone-900/18"
            style={{ left: placement.arrowX - 7 }}
          />
        )}
        {placement.placement === 'top' && placement.arrowX !== null && (
          <span
            aria-hidden="true"
            className="absolute -bottom-2 w-3.5 h-3.5 rotate-45 bg-[#faf8f4] border-r border-b border-stone-900/18"
            style={{ left: placement.arrowX - 7 }}
          />
        )}
        {placement.placement === 'right' && placement.arrowY !== null && (
          <span
            aria-hidden="true"
            className="absolute -left-2 w-3.5 h-3.5 rotate-45 bg-[#faf8f4] border-l border-b border-stone-900/18"
            style={{ top: placement.arrowY - 7 }}
          />
        )}
        {placement.placement === 'left' && placement.arrowY !== null && (
          <span
            aria-hidden="true"
            className="absolute -right-2 w-3.5 h-3.5 rotate-45 bg-[#faf8f4] border-r border-t border-stone-900/18"
            style={{ top: placement.arrowY - 7 }}
          />
        )}

        {/* Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-lg bg-amber-100 border border-amber-300/80 text-amber-800 flex items-center justify-center shrink-0">
              <Lightbulb className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <p
                data-testid="guided-tip-counter"
                className="text-[11px] font-semibold text-amber-800 tabular-nums leading-none"
              >
                Tip {stepIndex + 1} de {steps.length}
              </p>
              <h3
                id="guided-tip-title"
                className="text-sm font-bold text-stone-900 leading-snug mt-0.5"
              >
                {currentStep.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label="Cerrar tips"
            className="w-7 h-7 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-200/70 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <p className="text-xs sm:text-[13px] text-stone-700 leading-relaxed">
          {currentStep.body}
        </p>

        {/* Progress dots + Actions */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-stone-200/90">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDismiss}
              className="text-xs font-medium text-stone-500 hover:text-stone-900 cursor-pointer transition-colors"
            >
              Omitir
            </button>
            <div className="flex items-center gap-1" aria-hidden="true">
              {steps.map((s, idx) => (
                <span
                  key={s.id}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === stepIndex
                      ? 'w-3.5 bg-stone-900'
                      : 'w-1.5 bg-stone-300'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                aria-label="Tip anterior"
                className="h-8 px-2.5 rounded-lg border border-stone-300 bg-white text-xs font-medium text-stone-700 hover:bg-stone-100 flex items-center gap-0.5 cursor-pointer transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Atrás
              </button>
            )}
            <button
              type="button"
              data-testid="guided-tip-next-btn"
              onClick={() => {
                if (isLast) {
                  onFinish();
                } else {
                  setStepIndex((i) => Math.min(steps.length - 1, i + 1));
                }
              }}
              className="h-8 px-3 rounded-lg bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800 flex items-center gap-0.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              {isLast ? '¡Listo!' : 'Siguiente'}
              {!isLast && <ChevronRight className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
