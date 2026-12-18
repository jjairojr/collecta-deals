import type { ReactNode } from "react";

function Chip({
  active,
  onClick,
  children,
  className = "",
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`${className} rounded-[8px] border-2 border-outline px-3 py-1 text-xs font-bold transition-colors max-sm:min-h-11 max-sm:px-4 ${
        active ? "bg-sky-500/20 text-sky-200" : "bg-panel text-slate-400 hover:text-slate-200"
      }`}
    >
      {children}
    </button>
  );
}

export { Chip };
