export function WebFrameDecor({ onHiddenDevTrigger }: { onHiddenDevTrigger?: () => void }) {
  return (
    <div
      data-layer="frame-decor"
      className="pointer-events-none select-none absolute inset-x-0 top-0 bottom-0 z-30"
    >
      {/* Top-center discreet crimson ribbon bow — hidden Dev panel trigger */}
      <svg
        className="hidden sm:block fixed top-0 left-1/2 -translate-x-1/2 w-16 h-8"
        viewBox="0 0 64 32"
        fill="none"
      >
        <g
          onClick={onHiddenDevTrigger}
          className={onHiddenDevTrigger ? 'pointer-events-auto cursor-default' : undefined}
          role={onHiddenDevTrigger ? 'button' : undefined}
          tabIndex={-1}
        >
          <rect x="2" y="0" width="60" height="32" fill="transparent" />
          <path
            d="M8 12 C16 3, 26 4, 32 12 C38 4, 48 3, 56 12 C47 18, 38 16, 32 12 C26 16, 17 18, 8 12 Z"
            fill="#991B1B"
            fillOpacity="0.92"
          />
          <path
            d="M28 13 L20 26 M36 13 L44 26"
            stroke="#991B1B"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeOpacity="0.92"
          />
          <circle cx="32" cy="12" r="3.2" fill="#D4A359" />
        </g>
      </svg>
    </div>
  );
}
