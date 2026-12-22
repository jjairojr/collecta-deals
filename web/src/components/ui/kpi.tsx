import { Fragment, type ReactNode } from "react";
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
  subWraps,
  missing,
  className,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
  /**
   * A linha de baixo tem números que não podem ser cortados: quebra entre as partes (" · ") em vez de "…".
   * De 1024 a 1535 px, uma parte por linha e sem o ponto (G723). A 1280 a frase não cabe numa linha.
   */
  subWraps?: boolean;
  missing?: Missing;
  /** Tom do quadro (ex.: fundo âmbar quando pede atenção). */
  className?: string;
}) {
  const parts = subWraps && sub ? sub.split(" · ") : null;
  return (
    // No celular o ícone fica na linha do nome: ao lado do valor, ele cortava o dinheiro.
    <div
      className={cn(
        "sticker grid grid-cols-[auto_minmax(0,1fr)] content-center items-center gap-x-2 rounded-[14px] bg-panel p-3 sm:flex sm:gap-3 sm:p-4",
        parts && "lg:max-2xl:gap-2 lg:max-2xl:pr-2",
        className,
      )}
    >
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border-2 border-outline bg-brand text-white max-sm:[&>svg]:size-4 sm:h-10 sm:w-10">
        {icon}
      </div>
      <div className="min-w-0 max-sm:contents">
        <div className="font-pixel text-[8px] uppercase leading-[1.5] text-brand-label">{label}</div>
        <div className="min-w-0 max-sm:col-span-2">
          <KpiValue value={value} missing={missing} className="mt-1 text-[15px] font-bold text-fg sm:text-lg xl:text-xl" />
        </div>
        {sub && !missing && (
          <div className={cn("text-[11px] text-slate-500 max-sm:col-span-2", !parts && "truncate")}>
            {parts
              ? parts.map((part, i) => (
                  <Fragment key={i}>
                    {i > 0 && <span className="lg:max-2xl:hidden"> · </span>}
                    <span className="whitespace-nowrap lg:max-2xl:block">{part}</span>
                  </Fragment>
                ))
              : sub}
          </div>
        )}
      </div>
    </div>
  );
}

export { Kpi, KpiValue };
