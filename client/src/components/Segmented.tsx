import { read, type Context, type MaybeReactive } from 'underreact';

// Small pill-style segmented control, shared by the list header toggles and the
// trend chart's range picker.
export default function Segmented<T extends string | number>(
  {
    value,
    onSet,
    options,
  }: {
    value: MaybeReactive<T>;
    onSet: (value: T) => void;
    options: { value: T; label: string; title?: string }[];
  },
  _ctx: Context,
) {
  return (
    <div
      style={{
        display: 'flex',
        flexShrink: 0,
        marginLeft: '8px',
        gap: '2px',
        padding: '2px',
        borderRadius: 'var(--radius-md)',
        background: 'var(--bg-selected)',
        border: '1px solid var(--border)',
      }}
    >
      {options.map((o) => (
        <button
          onClick={() => onSet(o.value)}
          title={o.title}
          style={() => {
            const active = read(value) === o.value;
            return {
              fontSize: 'var(--text-xs)',
              fontWeight: active ? 'var(--weight-semibold)' : 'var(--weight-medium)',
              lineHeight: 1.4,
              padding: '4px 10px',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              cursor: 'pointer',
              transition: 'color 0.15s, background 0.15s, box-shadow 0.15s',
              background: active ? 'var(--bg)' : 'transparent',
              color: active ? 'var(--accent)' : 'var(--text-tertiary)',
              boxShadow: active ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
            };
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
