"use client";

// Multi-select filter chip: 3px ink border, pink when selected else dark with
// muted text. Also used for the sort toggle.
export default function FilterChip({
  active,
  onClick,
  large = false,
  tight = false,
  children,
}: {
  active: boolean;
  onClick: () => void;
  /** 44px de altura, para a linha de ordenar, que rola de lado no celular. */
  large?: boolean;
  /** Lados de 10 px no celular, para caber mais um botão na linha (lote 234). */
  tight?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-[8px] border-[3px] border-outline px-3 py-2 text-xs font-bold transition-colors ${large ? "min-h-11 shrink-0 whitespace-nowrap" : ""} ${tight ? "max-sm:px-2.5" : ""} ${
        active ? "bg-brand text-white" : "bg-outline text-[#c9c9d1] hover:text-white"
      }`}
    >
      {children}
    </button>
  );
}
