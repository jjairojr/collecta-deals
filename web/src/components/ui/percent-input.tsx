import { useState } from "react";
import { cn } from "../../lib/utils";
import { percentText, readPercent } from "../../percent";
import { Input } from "./input";

// Campo de porcentagem. Enquanto a pessoa digita, mostra o texto dela: "62." não vira
// "62" no meio de 62.5. O que não dá para entender sai como NaN, e quem grava barra.
// Com follows, vazio ou zero quer dizer "segue este valor", e onChange recebe 0; sem
// ele, o campo precisa de um valor.
export function PercentInput({
  value,
  onChange,
  follows,
  label,
  className,
}: {
  value: number;
  onChange: (value: number) => void;
  follows?: number;
  label: string;
  className?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [own, setOwn] = useState(value);
  // O valor mudou por fora (botão de 60%, orçamento relido): o rascunho não vale mais.
  const typing = draft !== null && Object.is(own, value);
  const text = typing ? draft : percentText(value === 0 ? (follows ?? 0) : value);

  const read = (t: string): { value: number; reason?: string } => {
    const r = readPercent(t);
    if (r.kind === "bad") {
      return { value: Number.NaN, reason: r.reason };
    }
    const n = r.kind === "ok" ? r.value : 0;
    if (n > 0) {
      return { value: n };
    }
    return follows === undefined ? { value: Number.NaN, reason: "Escreva quanto pagar." } : { value: 0 };
  };
  const reason = read(text).reason;
  return (
    <div>
      <div className="relative">
        <Input
          value={text}
          onChange={(e) => {
            const next = read(e.target.value).value;
            setDraft(e.target.value);
            setOwn(next);
            onChange(next);
          }}
          onBlur={() => !reason && setDraft(null)}
          placeholder={follows === undefined ? undefined : percentText(follows)}
          inputMode="decimal"
          autoComplete="off"
          aria-label={label}
          aria-invalid={reason ? true : undefined}
          className={cn("pr-7", className, reason && "border-rose-500")}
        />
        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">%</span>
      </div>
      {reason && (
        <span role="alert" className="mt-1.5 block text-[10px] normal-case tracking-normal text-rose-300">
          {reason}
        </span>
      )}
    </div>
  );
}
