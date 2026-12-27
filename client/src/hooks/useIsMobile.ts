import { signal, type Context, type ReadonlySignal } from 'underreact';

export function useIsMobile(ctx: Context): ReadonlySignal<boolean> {
  const isMobile = signal(window.innerWidth <= 768);
  const handler = () => isMobile.set(window.innerWidth <= 768);
  window.addEventListener('resize', handler);
  ctx.defer(() => window.removeEventListener('resize', handler));
  return isMobile;
}
