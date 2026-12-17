interface ViewfinderFrameProps {
  className?: string;
  size?: number;
}

export function ViewfinderFrame({
  className = '',
  size = 16,
}: ViewfinderFrameProps) {
  const s = `${size}px`;
  return (
    <div
      className={`pointer-events-none absolute inset-2.5 z-20 ${className}`}
      aria-hidden="true"
    >
      <span
        className="absolute top-0 left-0 border-t border-l border-[#3A414E]"
        style={{ width: s, height: s }}
      />
      <span
        className="absolute top-0 right-0 border-t border-r border-[#3A414E]"
        style={{ width: s, height: s }}
      />
      <span
        className="absolute bottom-0 left-0 border-b border-l border-[#3A414E]"
        style={{ width: s, height: s }}
      />
      <span
        className="absolute bottom-0 right-0 border-b border-r border-[#3A414E]"
        style={{ width: s, height: s }}
      />
    </div>
  );
}
