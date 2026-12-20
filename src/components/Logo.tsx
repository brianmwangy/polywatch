// PolyWatch mark: a watch ring with a price line breaking out of it, ending in
// a live (green) pip. Colours follow the theme: ring = accent, line = text, pip = green.
// The same drawing, with a dark tile behind it, is src/app/icon.svg and the PNG icons.

export function LogoMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="8 8 48 48" className={className} aria-hidden="true">
      <circle
        cx="32"
        cy="32"
        r="20"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeDasharray="96 29.7"
        transform="rotate(-6 32 32)"
      />
      <path d="M17 40 L26 32 L33 36.5 L44.5 23" fill="none" stroke="var(--text-primary)" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="47" cy="20" r="5.5" fill="var(--green)" />
    </svg>
  );
}

/** Mark + wordmark: POLY in text colour, WATCH in accent. */
export default function Logo({ tagline = true }: { tagline?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <LogoMark size={30} />
      <span className="flex flex-col leading-none">
        <span className="text-[19px] font-bold tracking-[2px]">
          POLY<span className="text-(--accent)">WATCH</span>
        </span>
        {tagline && (
          <span className="mt-1 text-[10px] text-(--text-secondary) tracking-[2px] hidden sm:block">AI MARKETS · NEWS-BACKED ODDS</span>
        )}
      </span>
    </span>
  );
}
