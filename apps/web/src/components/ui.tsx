import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { Link } from 'react-router';
import { errorMessage } from '../api/errors';
import { Icon, type IconName } from './icons';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-blue-700 text-white shadow-sm shadow-blue-700/30 hover:bg-blue-800 hover:shadow-md disabled:bg-blue-300 disabled:shadow-none',
  secondary:
    'border border-gray-300 bg-white text-gray-900 shadow-sm hover:border-blue-300 hover:bg-blue-50/50 disabled:text-gray-400',
  danger:
    'bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-sm shadow-red-600/30 hover:from-red-700 hover:to-rose-700 disabled:from-red-300 disabled:to-rose-300',
  ghost: 'text-blue-800 hover:bg-blue-50 disabled:text-gray-400',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  loading?: boolean;
}

/** At least 44 px tall so it is easy to tap on a phone. */
export function Button({
  variant = 'primary',
  loading = false,
  className = '',
  disabled,
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed ${buttonVariants[variant]} ${className}`}
      {...rest}
    >
      {loading && <Spinner small />}
      {children}
    </button>
  );
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
  hint?: ReactNode;
}

export function Field({ label, error, hint, className = '', ...rest }: FieldProps) {
  const id = useId();
  return (
    <div className={`space-y-1 ${className}`}>
      <label htmlFor={id} className="block text-sm font-medium text-gray-800">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`block min-h-11 w-full rounded-lg border px-3 text-base text-gray-900 read-only:bg-gray-100 disabled:bg-gray-100 ${error ? 'border-red-500' : 'border-gray-300'}`}
        {...rest}
      />
      {hint && !error && <p className="text-xs text-gray-600">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  error?: string | undefined;
  hint?: ReactNode;
}

export function TextAreaField({ label, error, hint, className = '', ...rest }: TextAreaFieldProps) {
  const id = useId();
  return (
    <div className={`space-y-1 ${className}`}>
      <label htmlFor={id} className="block text-sm font-medium text-gray-800">
        {label}
      </label>
      <textarea
        id={id}
        rows={4}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={`block w-full rounded-lg border px-3 py-2 text-base text-gray-900 disabled:bg-gray-100 ${error ? 'border-red-500' : 'border-gray-300'}`}
        {...rest}
      />
      {hint && !error && <p className="text-xs text-gray-600">{hint}</p>}
      {error && (
        <p id={`${id}-error`} className="text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  error?: string | undefined;
  hint?: ReactNode;
  children: ReactNode;
}

export function SelectField({
  label,
  error,
  hint,
  className = '',
  children,
  ...rest
}: SelectFieldProps) {
  const id = useId();
  return (
    <div className={`space-y-1 ${className}`}>
      <label htmlFor={id} className="block text-sm font-medium text-gray-800">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error ? true : undefined}
        className={`block min-h-11 w-full rounded-lg border bg-white px-3 text-base text-gray-900 disabled:bg-gray-100 ${error ? 'border-red-500' : 'border-gray-300'}`}
        {...rest}
      >
        {children}
      </select>
      {hint && !error && <p className="text-xs text-gray-600">{hint}</p>}
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={`rounded-2xl border border-gray-200/80 bg-white/95 p-4 shadow-[0_1px_2px_rgb(15_23_42/0.04),0_4px_16px_-4px_rgb(29_78_216/0.10)] ${className}`}
    >
      {children}
    </section>
  );
}

/**
 * Colours mean the same thing on every page (docs/SCREENS.md, "Colours"):
 * - red: needs you now (an open alert, until it is acknowledged);
 * - green: something new to read (unread updates and messages), or done / all clear;
 * - amber: waiting or a warning (idle, blockers, requests waiting for an answer);
 * - blue: information and actions; grey: past or inactive.
 */
export type Tone = 'green' | 'amber' | 'blue' | 'grey' | 'red';

/** What each kind of thing is shown in (one place, so pages stay consistent). */
export const TONE_FOR = {
  alert: 'red',
  newMessage: 'green',
  waiting: 'amber',
  info: 'blue',
} as const satisfies Record<string, Tone>;

const badgeTones: Record<Tone, string> = {
  green: 'bg-green-50 text-green-800 border-green-200',
  amber: 'bg-amber-50 text-amber-900 border-amber-300',
  blue: 'bg-blue-50 text-blue-800 border-blue-200',
  grey: 'bg-gray-100 text-gray-700 border-gray-200',
  red: 'bg-red-50 text-red-800 border-red-300',
};

/** Solid count bubbles (menu badges, unread chats): white text, AA contrast on every tone. */
const countTones: Record<Tone, string> = {
  green: 'bg-green-700 text-white',
  amber: 'bg-amber-400 text-amber-950',
  blue: 'bg-blue-700 text-white',
  grey: 'bg-gray-500 text-white',
  red: 'bg-red-700 text-white',
};

/** A small count, e.g. "3" unread; hidden when 0 or missing; "99+" above 99. */
export function CountBadge({
  count,
  tone = 'blue',
  label,
  testId,
}: {
  count: number | undefined;
  tone?: Tone;
  /** Read by screen readers instead of the number, e.g. "3 new". */
  label?: string;
  testId?: string;
}) {
  if (!count) return null;
  return (
    <span
      className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-xs font-semibold ${countTones[tone]}`}
      aria-label={label ?? `${count} new`}
      data-testid={testId}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

/** Tinted tiles: the colour says whether the number needs attention. */
const tileTones: Record<Tone, string> = {
  green: 'border-green-300 bg-gradient-to-br from-green-50 to-emerald-100/80',
  amber: 'border-amber-300 bg-gradient-to-br from-yellow-50 to-amber-100/80',
  blue: 'border-blue-200 bg-gradient-to-br from-blue-50 to-sky-100/80',
  grey: 'border-gray-200 bg-white',
  red: 'border-red-300 bg-gradient-to-br from-red-50 to-rose-100/80 ring-1 ring-red-200',
};
/** The icon beside a tile's label: its colour repeats the meaning. */
const tileIcons: Record<Tone, string> = {
  green: 'text-green-700',
  amber: 'text-amber-600',
  blue: 'text-blue-700',
  grey: 'text-blue-700',
  red: 'text-red-700',
};
const tileValueTones: Record<Tone, string> = {
  green: 'text-green-800',
  amber: 'text-amber-800',
  blue: 'text-blue-800',
  grey: 'text-gray-900',
  red: 'text-red-800',
};

/**
 * A number with its label (use inside a <dl>). With `to` the whole tile is a link (at least
 * 44 px tall); `hint` is a short line under the number ("Tap to see them"). `icon` sits before
 * the label in the tile's colour (or blue on a plain tile).
 */
export function StatTile({
  label,
  value,
  tone = 'grey',
  to,
  hint,
  icon,
  testId,
}: {
  label: string;
  value: string;
  tone?: Tone;
  to?: string;
  hint?: string;
  icon?: IconName | undefined;
  testId?: string;
}) {
  const body = (
    <>
      <dt className="flex items-center gap-2 text-sm font-semibold text-gray-800">
        {icon ? (
          <Icon name={icon} className={`h-6 w-6 ${tileIcons[tone]}`} />
        ) : (
          <span
            aria-hidden
            className={`inline-block h-2 w-2 shrink-0 rounded-full ${tone === 'grey' ? 'bg-gray-300' : tileIcons[tone].replace('text-', 'bg-')}`}
          />
        )}
        {label}
      </dt>
      <dd
        className={`mt-2 text-3xl font-extrabold tracking-tight tabular-nums ${tileValueTones[tone]}`}
        data-testid={testId}
      >
        {value}
      </dd>
      {hint && <dd className="mt-0.5 text-xs font-medium text-gray-700">{hint}</dd>}
    </>
  );
  const box = `block rounded-2xl border p-4 shadow-[0_1px_2px_rgb(15_23_42/0.05),0_6px_18px_-8px_rgb(29_78_216/0.18)] ${tileTones[tone]}`;
  return to ? (
    <div>
      <Link
        to={to}
        className={`${box} min-h-11 transition-all hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-2 focus-visible:outline-blue-700`}
      >
        {body}
      </Link>
    </div>
  ) : (
    <div className={box}>{body}</div>
  );
}

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${badgeTones[tone]}`}
    >
      {children}
    </span>
  );
}

export function Spinner({ small = false, label }: { small?: boolean; label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2 text-gray-600">
      <span
        aria-hidden
        className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${small ? 'h-4 w-4' : 'h-6 w-6'}`}
      />
      {label ? <span>{label}</span> : <span className="sr-only">Loading</span>}
    </span>
  );
}

export function FullPageSpinner() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <Spinner label="Loading…" />
    </div>
  );
}

/** Shows an error from the api layer (or a plain string) in a red box. */
export function ErrorBox({ error, children }: { error?: unknown; children?: ReactNode }) {
  if (!error && !children) return null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
    >
      {typeof error === 'string' ? error : error ? errorMessage(error) : null}
      {children}
    </div>
  );
}

export function Notice({ children, tone = 'blue' }: { children: ReactNode; tone?: Tone }) {
  return (
    <div className={`rounded-lg border p-3 text-sm ${badgeTones[tone]}`} role="note">
      {children}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-blue-200 bg-white/80 p-6 text-center">
      <p className="font-medium text-gray-900">{title}</p>
      {children && <div className="mt-2 text-sm text-gray-600">{children}</div>}
    </div>
  );
}

/** A section title inside a page ("Needs your attention"): bold, with the brand bar. */
export function SectionTitle({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="flex items-center gap-2 text-base font-bold text-gray-900">
      <span
        aria-hidden
        className="h-4 w-1 rounded-full bg-gradient-to-b from-blue-600 to-sky-500"
      />
      {children}
    </h2>
  );
}

export function PageHeader({
  title,
  actions,
  description,
}: {
  title: string;
  actions?: ReactNode;
  /** One plain sentence under the title saying what the page is for. */
  description?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-bold tracking-tight text-gray-900 md:text-2xl">{title}</h1>
        {description && <p className="mt-1 text-sm text-gray-600">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/**
 * A native <dialog>. Full screen on phones, a centred box from 768 px up.
 * Esc and the Close button call `onClose`.
 */
export function Modal({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // If the browser closes the dialog by itself, keep React in step.
      onClose={() => {
        if (open) onClose();
      }}
      className="m-0 h-full max-h-none w-full max-w-none bg-white p-0 backdrop:bg-slate-900/40 backdrop:backdrop-blur-sm md:m-auto md:h-auto md:max-h-[90vh] md:max-w-lg md:rounded-2xl md:shadow-2xl"
    >
      {open && (
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-gray-200 px-4 py-2">
            <h2 id={titleId} className="text-lg font-semibold text-gray-900">
              {title}
            </h2>
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto p-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}
