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
  subWraps,
  missing,
  narrowLg,
  className,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub?: string;
  /** A linha de baixo tem números que não podem ser cortados: quebra em vez de "…". */
  subWraps?: boolean;
  missing?: Missing;
  /**
   * Os 4 quadros dividem a linha de 1024 a 1279 com o menu aberto (~165 px cada): ao lado
   * do ícone, o dinheiro cortava ("R$ 15.…", G758). Nessa faixa o ícone sobe para a linha
   * do nome, como no celular, e o valor usa o quadro inteiro.
   */
  narrowLg?: boolean;
  /** Tom do quadro (ex.: fundo âmbar quando pede atenção). */
  className?: string;
}) {
  return (
    // No celular o ícone fica na linha do nome: ao lado do valor, ele cortava o dinheiro.
    <div
      className={cn(
        "sticker grid grid-cols-[auto_minmax(0,1fr)] content-center items-center gap-x-2 rounded-[14px] bg-panel p-3 sm:flex sm:gap-3 sm:p-4",
        narrowLg && "lg:max-xl:grid lg:max-xl:gap-x-2 lg:max-xl:p-3",
        className,
      )}
    >
      <div
        className={cn(
          "flex h-7 w-7 shrink-0 items-center justify-center rounded-[8px] border-2 border-outline bg-brand text-white max-sm:[&>svg]:size-4 sm:h-10 sm:w-10",
          narrowLg && "lg:max-xl:h-7 lg:max-xl:w-7 lg:max-xl:[&>svg]:size-4",
        )}
      >
        {icon}
      </div>
      <div className={cn("min-w-0 max-sm:contents", narrowLg && "lg:max-xl:contents")}>
        <div className="font-pixel text-[8px] uppercase leading-[1.5] text-brand-label">{label}</div>
        <div className={cn("min-w-0 max-sm:col-span-2", narrowLg && "lg:max-xl:col-span-2")}>
          <KpiValue value={value} missing={missing} className="mt-1 text-[15px] font-bold text-fg sm:text-lg xl:text-xl" />
        </div>
        {sub && !missing && (
          <div className={cn("text-[11px] text-slate-500 max-sm:col-span-2", narrowLg && "lg:max-xl:col-span-2", !subWraps && "truncate")}>
            {sub}
          </div>
        )}
      </div>
    </div>
  );
}

export { Kpi, KpiValue };
