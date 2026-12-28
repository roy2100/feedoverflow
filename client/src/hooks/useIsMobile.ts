import { signal, type Context, type ReadonlySignal } from 'underreact';

const MOBILE_MAX_WIDTH = 768;
// Covers phone landscape viewports (e.g. iPhone 11 is 896×414, Pro Max 932×430)
// without catching tablets (iPad mini's short edge is 744) or short desktop windows.
const PHONE_LANDSCAPE_MAX_HEIGHT = 500;

function isMobileViewport(): boolean {
  if (window.innerWidth <= MOBILE_MAX_WIDTH) return true;
  if (window.innerHeight <= PHONE_LANDSCAPE_MAX_HEIGHT) {
    return window.matchMedia?.('(pointer: coarse)').matches ?? false;
  }
  return false;
}

export function useIsMobile(ctx: Context): ReadonlySignal<boolean> {
  const isMobile = signal(isMobileViewport());
  const handler = () => isMobile.set(isMobileViewport());
  window.addEventListener('resize', handler);
  ctx.defer(() => window.removeEventListener('resize', handler));
  return isMobile;
}
