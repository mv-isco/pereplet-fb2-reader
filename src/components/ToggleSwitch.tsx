import React from 'react';

interface ToggleSwitchProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}

export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  label,
  description,
  checked,
  onChange,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-paper-panel/70"
    >
      <span className="min-w-0">
        <span className="block text-xs font-medium text-paper-text">{label}</span>
        {description && (
          <span className="mt-0.5 block text-[11px] text-paper-muted">{description}</span>
        )}
      </span>

      <span
        aria-hidden="true"
        className={`relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors duration-200 ${
          checked
            ? 'border-paper-accent bg-paper-accent'
            : 'border-paper-borderStrong bg-paper-panel'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 rounded-full transition-transform duration-200 ${
            checked
              ? 'translate-x-5 bg-paper-accentText'
              : 'translate-x-1 bg-paper-muted'
          }`}
        />
      </span>
    </button>
  );
};
