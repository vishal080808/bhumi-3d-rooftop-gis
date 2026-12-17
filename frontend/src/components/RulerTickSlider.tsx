interface RulerTickSliderProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (next: number) => void;
  ariaLabel: string;
  tickCount?: number;
  disabled?: boolean;
}

export function RulerTickSlider({
  min,
  max,
  step = 1,
  value,
  onChange,
  ariaLabel,
  tickCount = 41,
  disabled = false,
}: RulerTickSliderProps) {
  const span = Math.max(1e-6, max - min);
  const pct = Math.max(0, Math.min(100, ((value - min) / span) * 100));

  return (
    <div
      className={`relative pt-3.5 pb-1 select-none ${
        disabled ? 'opacity-65' : ''
      }`}
    >
      <div
        className="pointer-events-none absolute top-0 -translate-x-1/2 flex flex-col items-center"
        style={{ left: `${pct}%` }}
      >
        <svg
          width="9"
          height="7"
          viewBox="0 0 9 7"
          className={`block ${disabled ? 'text-[#9CA3AF]' : 'text-[#F59E0B]'}`}
          aria-hidden="true"
        >
          <polygon points="0,0 9,0 4.5,7" fill="currentColor" />
        </svg>
      </div>

      <div className="relative h-4 flex items-end justify-between border-b border-[#26292E]">
        {Array.from({ length: tickCount }).map((_, idx) => {
          const isMajor = idx % 5 === 0;
          const tickPct = (idx / (tickCount - 1)) * 100;
          const isPassed = tickPct <= pct + 0.5;
          return (
            <span
              key={idx}
              className={`block w-px ${isMajor ? 'h-3.5' : 'h-2'} ${
                isPassed
                  ? disabled
                    ? 'bg-[#9CA3AF]/70'
                    : 'bg-[#F59E0B]/85'
                  : 'bg-[#2E343D]'
              }`}
            />
          );
        })}

        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            if (!disabled) {
              onChange(Number(e.target.value));
            }
          }}
          aria-label={ariaLabel}
          className={`absolute inset-0 w-full h-full opacity-0 z-10 ${
            disabled ? 'cursor-not-allowed' : 'cursor-ew-resize'
          }`}
        />
      </div>
    </div>
  );
}
