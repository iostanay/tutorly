import type { ButtonHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { type LanguageInfo, fontFor, getLanguage } from '@/lib/languages';

export function Button({
  variant = 'secondary',
  size = 'md',
  busy,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'teal'; size?: 'sm' | 'md' | 'lg'; busy?: boolean }) {
  const base = 'focus-ring inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap';
  const sizes = { sm: 'px-2.5 py-1 text-xs', md: 'px-3 py-1.5 text-sm', lg: 'px-4 py-3 text-[15px] rounded-xl' }[size];
  const styles = {
    primary: 'btn-grad',
    secondary: 'btn-secondary',
    ghost: 'btn-ghost',
    danger: 'text-white',
    teal: 'text-white',
  }[variant];
  const inline =
    variant === 'primary'
      ? {}
      : variant === 'teal'
        ? { background: 'var(--teal)' }
        : variant === 'danger'
          ? { background: '#dc2626' }
          : variant === 'ghost'
            ? { color: 'var(--accent)' }
            : { background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)' };
  return (
    <button type="button" className={`${base} ${sizes} ${styles} ${className}`} style={inline} aria-busy={busy || undefined} disabled={rest.disabled || busy} {...rest}>
      {busy && <Spinner />}
      {children}
    </button>
  );
}

export function Spinner({ label }: { label?: string }) {
  return <span role="status" aria-label={label ?? 'Loading'} className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />;
}

export function Banner({ tone = 'info', children, action }: { tone?: 'info' | 'warn' | 'error' | 'success'; children: ReactNode; action?: ReactNode }) {
  const style = {
    info: { background: 'var(--accent-soft)', color: 'var(--accent-text)', borderColor: 'transparent' },
    warn: { background: 'var(--warn-soft)', color: 'var(--warn-text)', borderColor: 'var(--warn-border)' },
    error: { background: 'var(--danger-soft)', color: 'var(--danger-text)', borderColor: 'var(--danger-border)' },
    success: { background: 'var(--ok-soft)', color: 'var(--ok-text)', borderColor: 'var(--ok-border)' },
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className="fade-in flex items-start justify-between gap-2 rounded-lg border px-3 py-2 text-[13px]" style={style}>
      <div className="min-w-0 flex-1 break-words">{children}</div>
      {action}
    </div>
  );
}

export function Card({ title, children, aside, className = '', id }: { title?: ReactNode; children: ReactNode; aside?: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={`card p-3 ${className}`}>
      {(title || aside) && (
        <div className="mb-2 flex items-center justify-between gap-2">
          {title && <h2 className="text-[13.5px] font-semibold tracking-tight" style={{ color: 'var(--text)' }}>{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Chip({ children, tone = 'default', title }: { children: ReactNode; tone?: 'default' | 'accent' | 'teal' | 'warn'; title?: string }) {
  const cls = { default: '', accent: 'chip-accent', teal: 'chip-teal', warn: 'chip-warn' }[tone];
  return (
    <span className={`chip ${cls}`} title={title}>
      {children}
    </span>
  );
}

export function Skeleton({ lines = 3, className = '' }: { lines?: number; className?: string }) {
  return (
    <div className={`flex flex-col gap-2 ${className}`} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <div key={i} className="skeleton h-3.5" style={{ width: `${[92, 78, 85, 60][i % 4]}%` }} />
      ))}
    </div>
  );
}

export function Empty({ children, icon }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <div className="card-2 flex flex-col items-center gap-2 px-4 py-6 text-center text-[13px]" style={{ color: 'var(--text-2)', borderStyle: 'dashed' }}>
      {icon && (
        <div className="grid h-10 w-10 place-items-center rounded-full text-xl" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }} aria-hidden="true">
          {icon}
        </div>
      )}
      <p className="max-w-[28ch]">{children}</p>
    </div>
  );
}

export function LanguageSelect({
  id,
  label,
  value,
  onChange,
  languages,
  capability,
  ...rest
}: { id: string; label: string; value: string; onChange: (code: string) => void; languages: LanguageInfo[]; capability?: 'translate' | 'explain' | 'practice' } & Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value' | 'id'>) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-xs font-medium" style={{ color: 'var(--text-2)' }}>
      {label}
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="focus-ring w-full rounded-lg px-2 py-1.5 text-sm"
        style={{ background: 'var(--surface)', color: 'var(--text)', border: '1px solid var(--border-strong)' }}
        {...rest}
      >
        {languages.map((l) => {
          const off = capability ? !l.capabilities[capability] : false;
          return (
            <option key={l.code} value={l.code} lang={l.code} disabled={off}>
              {l.nativeName} — {l.name}
              {off ? ' (n/a)' : ''}
            </option>
          );
        })}
      </select>
    </label>
  );
}

/** Text in a given language: correct lang/dir and a script-aware font stack. */
export function LangText({ code, children, className = '', as: Tag = 'p', style }: { code: string | null | undefined; children: ReactNode; className?: string; as?: 'p' | 'span' | 'div'; style?: React.CSSProperties }) {
  const info = getLanguage(code);
  return (
    <Tag lang={info?.code ?? undefined} dir={info?.dir ?? 'auto'} className={`whitespace-pre-wrap break-words ${className}`} style={{ fontFamily: info ? fontFor(info.code) : undefined, ...style }}>
      {children}
    </Tag>
  );
}

/** Renders text with `code` spans for backtick segments and preserved line breaks. Safe: text nodes only. */
export function RichText({ text, code, className = '', as = 'p' }: { text: string; code: string | null | undefined; className?: string; as?: 'p' | 'span' | 'div' }) {
  const parts = text.split(/(`[^`\n]+`)/g);
  return (
    <LangText code={code} className={className} as={as}>
      {parts.map((p, i) =>
        p.startsWith('`') && p.endsWith('`') && p.length > 2 ? (
          <code key={i} className="rounded px-1" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)' }}>
            {p.slice(1, -1)}
          </code>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </LangText>
  );
}

export function IconButton({ label, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button type="button" aria-label={label} title={label} className={`focus-ring inline-flex h-7 w-7 items-center justify-center rounded-md text-sm ${className}`} style={{ color: 'var(--text-2)' }} {...rest}>
      {children}
    </button>
  );
}
