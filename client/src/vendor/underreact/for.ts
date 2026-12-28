import {
  dispatchContextError,
  flushChildMounts,
  isContextDisposed,
  type Context,
} from "./context";
import {
  isInSvgContext,
  isSvgParent,
  materializeChild,
  removeNodes,
  syncControlledSelect,
  type ChildValue,
  type JSXElement,
} from "./dom";
import {
  effect,
  isSignal,
  signal,
  untrack,
  type ReadonlySignal,
  type Signal,
} from "./signal";

export interface ForProps<T> {
  each: ReadonlySignal<readonly T[]> | (() => readonly T[]);
  key: (item: T, index: number) => string | number;
  children: (item: ReadonlySignal<T>, itemCtx: Context) => ChildValue;
}

interface KeyedEntry<T> {
  ctx: Context;
  item: Signal<T>;
  startAnchor: Comment;
  endAnchor: Comment;
}

function collectEntryNodes<T>(entry: KeyedEntry<T>): Node[] {
  const start = entry.startAnchor;
  const end = entry.endAnchor;
  if (start.parentNode === null) {
    return [];
  }
  const out: Node[] = [];
  let cur: Node | null = start;
  while (cur !== null) {
    out.push(cur);
    if (cur === end) {
      break;
    }
    cur = cur.nextSibling;
  }
  return out;
}

function disposeEntry<T>(entry: KeyedEntry<T>): void {
  const liveNodes = collectEntryNodes(entry);
  entry.ctx.dispose();
  removeNodes(liveNodes);
}

export function For<T>(props: ForProps<T>, ctx: Context): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const anchor = document.createComment("for");
  fragment.appendChild(anchor);

  const initialIsSvg = isInSvgContext();
  const entries = new Map<string | number, KeyedEntry<T>>();
  let orderedKeys: Array<string | number> = [];
  let initialized = false;

  const each = props.each;
  const getItems = isSignal(each) ? () => each.get() : each;

  const onError = (err: unknown) => {
    if (!initialized) {
      return false;
    }
    return dispatchContextError(ctx, err);
  };

  const disposeEffect = effect(() => {
    if (isContextDisposed(ctx)) return;
    const items = getItems() ?? [];
    const nextKeys: Array<string | number> = [];
    const seenIndex = new Map<string | number, number>();

    for (let i = 0; i < items.length; i += 1) {
      const k = props.key(items[i], i);
      const prevIdx = seenIndex.get(k);
      if (prevIdx !== undefined) {
        throw new Error(
          `underreact: duplicate <For> key "${String(k)}" at indices ${prevIdx} and ${i}`,
        );
      }
      seenIndex.set(k, i);
      nextKeys.push(k);
    }

    const parent = initialized ? anchor.parentNode : fragment;
    const isSvg = isSvgParent(parent, initialIsSvg);

    // 1. Prepare all new entries first so a mid-list throw rolls back cleanly
    //    without leaving orphaned entries or corrupting existing rows.
    // Later row refs can synchronously replace earlier dynamic siblings.
    // Give anchors a live parent without exposing uncommitted rows.
    let staging: DocumentFragment | undefined;
    const newlyCreatedEntries: Array<{ key: string | number; entry: KeyedEntry<T> }> = [];
    const entryForIndex: Array<KeyedEntry<T>> = new Array(items.length);

    try {
      for (let i = 0; i < items.length; i += 1) {
        const k = nextKeys[i];
        const nextItem = items[i];
        const existing = entries.get(k);
        if (existing === undefined) {
          const itemCtx = ctx.derive();
          const itemSignal = signal(nextItem);
          const startAnchor = document.createComment("");
          const endAnchor = document.createComment("");
          try {
            const renderedNodes = untrack(() =>
              materializeChild(props.children(itemSignal, itemCtx), itemCtx, isSvg),
            );
            staging ??= document.createDocumentFragment();
            staging.appendChild(startAnchor);
            for (const node of renderedNodes) staging.appendChild(node);
            staging.appendChild(endAnchor);
          } catch (err) {
            untrack(() => itemCtx.dispose());
            throw err;
          }
          const entry: KeyedEntry<T> = {
            ctx: itemCtx,
            item: itemSignal,
            startAnchor,
            endAnchor,
          };
          newlyCreatedEntries.push({ key: k, entry });
          entryForIndex[i] = entry;
        } else {
          entryForIndex[i] = existing;
        }
      }
    } catch (err) {
      untrack(() => {
        for (let i = newlyCreatedEntries.length - 1; i >= 0; i -= 1) {
          disposeEntry(newlyCreatedEntries[i].entry);
        }
      });
      throw err;
    }

    // 2. Dispose and remove entries whose keys are no longer present.
    untrack(() => {
      for (let i = 0; i < orderedKeys.length; i += 1) {
        const oldKey = orderedKeys[i];
        if (!seenIndex.has(oldKey)) {
          const oldEntry = entries.get(oldKey);
          if (oldEntry !== undefined) {
            disposeEntry(oldEntry);
            entries.delete(oldKey);
          }
        }
      }
    });

    // 3. Commit newly created entries into the map and update existing item signals.
    for (let i = 0; i < newlyCreatedEntries.length; i += 1) {
      const { key, entry } = newlyCreatedEntries[i];
      entries.set(key, entry);
    }

    // 4. Reorder/insert live DOM ranges in reverse order before `anchor`.
    let cursor: Node = anchor;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const entry = entryForIndex[i];
      entry.item.set(items[i]);

      if (parent !== null) {
        // Fast path: row is already mounted in the exact expected position.
        if (
          entry.startAnchor.parentNode === parent &&
          entry.endAnchor.parentNode === parent &&
          entry.endAnchor.nextSibling === cursor
        ) {
          cursor = entry.startAnchor;
          continue;
        }
        const nodes = collectEntryNodes(entry);
        for (let j = nodes.length - 1; j >= 0; j -= 1) {
          const node = nodes[j];
          if (node.nextSibling !== cursor) {
            parent.insertBefore(node, cursor);
          }
          cursor = node;
        }
      }
    }

    orderedKeys = nextKeys;
    syncControlledSelect(parent);

    if (initialized && newlyCreatedEntries.length > 0) {
      untrack(() => {
        for (let i = 0; i < newlyCreatedEntries.length; i += 1) {
          flushChildMounts(newlyCreatedEntries[i].entry.ctx);
        }
      });
    }
  }, onError);

  initialized = true;

  ctx.defer(() => {
    disposeEffect();
    for (const entry of entries.values()) {
      disposeEntry(entry);
    }
    entries.clear();
    orderedKeys = [];
    if (anchor.parentNode !== null) {
      anchor.parentNode.removeChild(anchor);
    }
  });

  return fragment;
}

export type { JSXElement };
