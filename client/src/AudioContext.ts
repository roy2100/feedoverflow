import type { Context } from 'underreact';
import { createContextKey, inject, provide } from 'underreact/x/context';

import type { AudioCtxValue } from './types';

export const AudioContextKey = createContextKey<AudioCtxValue>('AudioContext');

export function provideAudio(ctx: Context, value: AudioCtxValue): void {
  provide(ctx, AudioContextKey, value);
}

export function useAudio(ctx: Context): AudioCtxValue {
  return inject(ctx, AudioContextKey);
}
