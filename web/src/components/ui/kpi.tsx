import type { ReactNode } from "react";
import { cn } from "../../lib/utils";

// Quadro que ainda não leu, ou não conseguiu ler, nunca mostra zero: R$ 0,00 só
// aparece quando o servidor respondeu que é zero.
export type Missing = "loading" | "failed" | undefined;

export function missingOf(loaded: boolean, failed: boolean): Missing {
  return loaded ? undefined : failed ? "failed" : "loading";
}

function KpiValue({ value, missing, className }: { value: string; missing?: Missing; className?: string }) {
  if (missing === "failed") {
    return <div className="mt-1 text-sm font-bold leading-tight text-rose-300">Não carregou</div>;
  }
  return <div className={cn("truncate tabular-nums", className)}>{missing ? "…" : value}</div>;
}

function Kpi({
  icon,
  label,
  value,
  sub,
  missing,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
  missing?: Missing;
}) {
  return (
    <div className="sticker flex items-center gap-3 rounded-[14px] bg-panel p-4">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border-2 border-outline bg-brand text-white">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="font-pixel text-[8px] uppercase leading-[1.5] text-brand-label">{label}</div>
        <KpiValue value={value} missing={missing} className="mt-1 text-lg font-bold text-fg xl:text-xl" />
        {sub && !missing && <div className="truncate text-[11px] text-slate-500">{sub}</div>}
      </div>
    </div>
  );
}

export { Kpi, KpiValue };
