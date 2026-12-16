import type { ReactNode } from 'react';

/** A large (44 px) checkbox row for the registration steps. */
export function Checkbox({
  checked,
  onChange,
  error,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-gray-900">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{children}</span>
      </label>
      {error && <p className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
