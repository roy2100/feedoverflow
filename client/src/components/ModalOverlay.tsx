import type { ChildValue, Context } from 'underreact';
import { Portal } from 'underreact/x/ui/portal';

interface ModalOverlayProps {
  /** Backdrop press-and-release, and Escape unless `onEscape` overrides it. */
  onClose: () => void;
  /** For modals whose Escape unwinds an inner step first (a sub-editor, say). */
  onEscape?: () => void;
  children?: ChildValue;
}

// The backdrop dismiss deliberately tracks the *press*, not just the click.
// A `click` targets the nearest common ancestor of where the pointer went down
// and where it came up, so drag-selecting text from inside the panel out onto
// the backdrop reports the backdrop itself as the target — an `e.target ===
// e.currentTarget` check alone then closes the modal mid-selection. Requiring
// the backdrop to own the press too makes that impossible.
export default function ModalOverlay({ onClose, onEscape, children }: ModalOverlayProps, ctx: Context) {
  let pressedBackdrop = false;

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') (onEscape ?? onClose)();
  };
  document.addEventListener('keydown', onKey);
  ctx.defer(() => document.removeEventListener('keydown', onKey));

  return (
    <Portal open={true} container={document.body}>
      <div
        onPointerDown={(e) => {
          pressedBackdrop = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && pressedBackdrop) onClose();
        }}
        style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(20,18,16,0.45)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          animation: 'fadeInOverlay 0.15s ease',
        }}
      >
        {children}

        <style>{`
          @keyframes fadeInOverlay { from{opacity:0} to{opacity:1} }
          @keyframes modalSlideUp { from{opacity:0;transform:translateY(12px) scale(0.97)} to{opacity:1;transform:translateY(0) scale(1)} }
        `}</style>
      </div>
    </Portal>
  );
}
