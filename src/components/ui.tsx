import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import type { Toast } from '../types';

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  full,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  full?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="overlay" role="presentation" onClick={onClose}>
      <div
        className={`sheet ${full ? 'sheet--full' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet__grip" aria-hidden="true" />
        {(title || subtitle) && (
          <div className="sheet__head">
            <div>
              {title && <h2 className="sheet__title">{title}</h2>}
              {subtitle && <p className="sheet__subtitle">{subtitle}</p>}
            </div>
            <button className="icon-btn" onClick={onClose} aria-label="关闭">
              <Icon name="x" size={20} />
            </button>
          </div>
        )}
        <div className="sheet__body">{children}</div>
        {footer && <div className="sheet__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Dialog({
  open,
  title,
  children,
  actions,
  onClose,
}: {
  open: boolean;
  title: string;
  children?: ReactNode;
  actions: ReactNode;
  onClose: () => void;
}) {
  if (!open) return null;
  return createPortal(
    <div className="overlay overlay--center" role="presentation" onClick={onClose}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <h2 className="dialog__title">{title}</h2>
        {children && <div className="dialog__body">{children}</div>}
        <div className="dialog__actions">{actions}</div>
      </div>
    </div>,
    document.body,
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
  compact,
}: {
  value: T;
  options: Array<{ value: T; label: string; disabled?: boolean }>;
  onChange: (v: T) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={`segmented ${compact ? 'segmented--compact' : ''} ${disabled ? 'is-disabled' : ''}`}>
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={`segmented__item ${value === opt.value ? 'is-active' : ''}`}
          onClick={() => !disabled && !opt.disabled && onChange(opt.value)}
          disabled={disabled || opt.disabled}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`toggle ${checked ? 'is-on' : ''}`}
      onClick={() => !disabled && onChange(!checked)}
      disabled={disabled}
    >
      <span className="toggle__knob" />
    </button>
  );
}

export function Field({
  label,
  hint,
  value,
  onChange,
  placeholder,
  type = 'text',
  secret,
  onToggleSecret,
  right,
  inputMode,
  autoComplete,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  secret?: boolean;
  onToggleSecret?: () => void;
  right?: ReactNode;
  inputMode?: 'text' | 'url' | 'email' | 'numeric';
  autoComplete?: string;
}) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <span className="field__input-wrap">
        <input
          className="field__input"
          type={type}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          inputMode={inputMode}
          autoComplete={autoComplete}
        />
        {secret && (
          <button type="button" className="field__suffix" onClick={onToggleSecret}>
            {type === 'password' ? '显示' : '隐藏'}
          </button>
        )}
        {right}
      </span>
      {hint && <span className="field__hint">{hint}</span>}
    </label>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-label="加载中" />;
}

export function ProgressOverlay({
  open,
  title,
  label,
  ratio,
  onCancel,
}: {
  open: boolean;
  title: string;
  label: string;
  ratio: number;
  onCancel?: () => void;
}) {
  if (!open) return null;
  return createPortal(
    <div className="overlay overlay--center overlay--solid">
      <div className="progress-card">
        <Spinner size={26} />
        <h2>{title}</h2>
        <p>{label}</p>
        <div className="progress-bar">
          <span style={{ width: `${Math.round(Math.max(0.02, Math.min(1, ratio)) * 100)}%` }} />
        </div>
        {onCancel && (
          <button className="btn btn--ghost btn--small" onClick={onCancel}>
            取消
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}

export function ToastHost({ toasts, dismiss }: { toasts: Toast[]; dismiss: (id: string) => void }) {
  return createPortal(
    <div className="toast-host" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} className={`toast toast--${t.kind}`} onClick={() => dismiss(t.id)}>
          <Icon name={t.kind === 'error' ? 'alert' : t.kind === 'success' ? 'check' : 'info'} size={17} />
          <span>{t.text}</span>
        </button>
      ))}
    </div>,
    document.body,
  );
}

export function EmptyState({ icon, title, text, action }: { icon: string; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty__icon">
        <Icon name={icon} size={26} />
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function StatusDot({ ok }: { ok: boolean }) {
  return <span className={`status-dot ${ok ? 'is-ok' : 'is-bad'}`} />;
}
