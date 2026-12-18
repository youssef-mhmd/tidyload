interface Props {
  className?: string;
}

/**
 * TidyLoad brand mark: Matte Graphite squircle + Off-White pillar, Steel slot, Signal Coral orb.
 */
export function TidyLoadMark({ className = "h-5 w-5" }: Props) {
  return (
    <svg
      viewBox="0 0 256 256"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect x="8" y="8" width="240" height="240" rx="60" fill="#18181B" />
      <rect x="10" y="10" width="236" height="236" rx="58" stroke="#303036" strokeWidth="4" />
      <rect x="48" y="48" width="68" height="160" rx="22" fill="#EDEDED" />
      <circle cx="171" cy="85" r="37" fill="#FF5A36" />
      <rect x="134" y="136" width="74" height="72" rx="22" fill="#52525B" />
    </svg>
  );
}
