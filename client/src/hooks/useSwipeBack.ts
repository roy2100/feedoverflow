import { read, type Context, type MaybeReactive } from 'underreact';

// Distance from the left edge (px) where a swipe-back gesture may start.
const EDGE_WIDTH = 40;
// Minimum finger travel (px) before locking to horizontal drag vs. vertical scroll.
const LOCK_PX = 8;
// Commit if dragged at least this fraction of the panel width.
const COMMIT_RATIO = 0.35;
// Commit on a quick rightward flick above this speed (px/ms) and minimum travel.
const VELOCITY_THRESHOLD = 0.45;
const MIN_FLICK_PX = 24;

function hasHorizontalScrollLeft(target: EventTarget | null, boundary: HTMLElement): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== boundary) {
    if (el.scrollLeft > 0 && el.scrollWidth > el.clientWidth + 1) {
      const { overflowX } = window.getComputedStyle(el);
      if (overflowX === 'auto' || overflowX === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

export interface UseSwipeBackOptions {
  getContainer: () => HTMLDivElement | null;
  enabled: MaybeReactive<boolean>;
  canGoBack: MaybeReactive<boolean>;
  onBack: () => void;
}

// Interactive left-edge swipe-back for iOS PWAs. Drives the same CSS custom
// properties (`data-back-gesturing`, `--back-progress`) used by Android's
// Predictive Back so dragging runs at 60fps with zero re-renders and zero
// WebKit history snapshots (allowing immediate, interruptible consecutive swipes).
export function useSwipeBack(
  ctx: Context,
  { getContainer, enabled, canGoBack, onBack }: UseSwipeBackOptions,
): void {
  ctx.onMount(() => {
    ctx.watch(
      () => read(enabled),
      (isEnabled, onCleanup) => {
        const container = getContainer();
        if (!isEnabled || !container) return;

        type Phase = 'idle' | 'pending' | 'dragging' | 'cancelled';
        let phase: Phase = 'idle';
        let startX = 0;
        let startY = 0;
        let lastX = 0;
        let lastTime = 0;
        let velocity = 0;
        let width = 1;

        const clearStyles = () => {
          delete container.dataset.backGesturing;
          container.style.removeProperty('--back-progress');
          container.style.removeProperty('--back-travel');
        };

        const onTouchStart = (e: TouchEvent) => {
          if (!read(canGoBack) || e.touches.length !== 1) return;
          const touch = e.touches[0];
          if (touch.clientX > EDGE_WIDTH) return;
          if (hasHorizontalScrollLeft(e.target, container)) return;
          startX = touch.clientX;
          startY = touch.clientY;
          lastX = touch.clientX;
          lastTime = performance.now();
          velocity = 0;
          width = container.clientWidth || window.innerWidth || 1;
          phase = 'pending';
        };

        const onTouchMove = (e: TouchEvent) => {
          if (phase === 'idle' || phase === 'cancelled') return;
          if (e.touches.length !== 1) {
            if (phase === 'dragging') clearStyles();
            phase = 'cancelled';
            return;
          }
          const touch = e.touches[0];
          const dx = touch.clientX - startX;
          const dy = touch.clientY - startY;

          if (phase === 'pending') {
            if (Math.abs(dx) < LOCK_PX && Math.abs(dy) < LOCK_PX) return;
            if (dx <= 0 || Math.abs(dy) > Math.abs(dx) * 1.1) {
              phase = 'cancelled';
              return;
            }
            phase = 'dragging';
            container.dataset.backGesturing = '1';
            container.style.setProperty('--back-travel', '100%');
          }

          e.preventDefault();
          const now = performance.now();
          const dt = now - lastTime;
          if (dt > 0) {
            const instant = (touch.clientX - lastX) / dt;
            velocity = 0.7 * instant + 0.3 * velocity;
            lastX = touch.clientX;
            lastTime = now;
          }
          const progress = Math.max(0, Math.min(1, dx / width));
          container.style.setProperty('--back-progress', progress.toFixed(4));
        };

        const finish = (commitAllowed: boolean) => {
          if (phase !== 'dragging') {
            phase = 'idle';
            return;
          }
          phase = 'idle';
          const dx = lastX - startX;
          const progress = Math.max(0, Math.min(1, dx / width));
          const shouldCommit =
            commitAllowed &&
            (progress >= COMMIT_RATIO || (velocity >= VELOCITY_THRESHOLD && dx >= MIN_FLICK_PX));

          clearStyles();
          if (shouldCommit) {
            // underreact signal updates flush synchronously to DOM in the same frame,
            // so `data-rel` updates in the same style recalc as clearing `data-back-gesturing`.
            onBack();
          }
        };

        const onTouchEnd = () => finish(true);
        const onTouchCancel = () => finish(false);

        container.addEventListener('touchstart', onTouchStart, { passive: true });
        container.addEventListener('touchmove', onTouchMove, { passive: false });
        container.addEventListener('touchend', onTouchEnd, { passive: true });
        container.addEventListener('touchcancel', onTouchCancel, { passive: true });

        onCleanup(() => {
          clearStyles();
          container.removeEventListener('touchstart', onTouchStart);
          container.removeEventListener('touchmove', onTouchMove);
          container.removeEventListener('touchend', onTouchEnd);
          container.removeEventListener('touchcancel', onTouchCancel);
        });
      },
      { immediate: true },
    );
  });
}
