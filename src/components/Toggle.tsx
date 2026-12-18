interface ToggleProps {
  checked: boolean;
  label: string;
  onChange: (value: boolean) => void;
}

export function Toggle({ checked, label, onChange }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 ${
        checked ? "bg-accent" : "bg-neutral-700"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-neutral-50 transition-transform duration-150 ${
          checked ? "translate-x-5" : "translate-x-1"
        }`}
      />
    </button>
  );
}
