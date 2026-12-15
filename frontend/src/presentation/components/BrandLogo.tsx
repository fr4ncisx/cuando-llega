export function BrandLogo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      width={32}
      height={32}
      aria-hidden="true"
      className={className}
    >
      <rect x={1} y={1} width={30} height={30} rx={8} fill="var(--cl-accent)" />
      <path
        d="M8 23.5V15.5a8 8 0 0 1 16 0v8"
        fill="none"
        stroke="var(--cl-accent-fg)"
        strokeWidth={2.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M16 13v4.5l3 2"
        fill="none"
        stroke="var(--cl-accent-fg)"
        strokeWidth={2.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11.5 23.5h9"
        fill="none"
        stroke="var(--cl-accent-fg)"
        strokeWidth={2.4}
        strokeLinecap="round"
      />
    </svg>
  );
}
