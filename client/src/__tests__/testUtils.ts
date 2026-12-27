import { fireEvent, screen, waitFor, within } from '@testing-library/dom';
import { type ChildValue, type Component } from 'underreact';
import {
  cleanup,
  render as baseRender,
  renderHook,
  type RenderOptions,
} from 'underreact/x/testing';

export function render(
  ui: Component<Record<string, never>> | Exclude<ChildValue, () => ChildValue>,
  options?: RenderOptions,
) {
  const result = baseRender(ui, options);
  const queries = within(result.container as HTMLElement);
  return {
    ...result,
    ...queries,
  };
}

/** Flushes queued microtasks after async callbacks; sync updates already flush immediately. */
export function act<T>(fn: () => Promise<T>): Promise<T>;
export function act<T>(fn: () => T): T;
export function act<T>(fn: () => T | Promise<T>): T | Promise<T> {
  const result = fn();
  if (result && typeof (result as Promise<T>).then === 'function') {
    return (result as Promise<T>).then(async (val) => {
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
      return val;
    });
  }
  return result;
}

export { cleanup, fireEvent, renderHook, screen, waitFor, within };
