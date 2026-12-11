import { cn } from "../../lib/utils";
import { readQty } from "../../quantity";
import { Input } from "./input";

// QtyInput é o campo de quantidade: mostra embaixo o que não vale e, quando o texto tem
// ponto, quantas unidades ele entendeu. Com saved, o valor gravado que ninguém mexeu não
// é apontado como erro. Com max, avisa que só sai o que há no lote.
export function QtyInput({
  value,
  onChange,
  saved,
  max,
  className,
}: {
  value: string;
  onChange: (text: string) => void;
  saved?: number;
  max?: number;
  className?: string;
}) {
  const r = readQty(value);
  const bad = r.kind === "bad" && value !== String(saved);
  const over = r.kind === "ok" && max !== undefined && r.value > max;
  return (
    <>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode="numeric"
        autoComplete="off"
        aria-invalid={bad || undefined}
        className={cn(className, bad && "border-rose-500")}
      />
      {bad && (
        <span role="alert" className="money-note mt-1.5 block text-[10px] normal-case tracking-normal text-rose-300">
          {r.reason}
        </span>
      )}
      {over && (
        <span role="status" className="money-note mt-1.5 block text-[10px] normal-case tracking-normal text-amber-300">
          Só há {max.toLocaleString("pt-BR")} no lote
        </span>
      )}
      {r.kind === "ok" && r.dotted && !over && (
        <span role="status" className="money-note mt-1.5 block text-[10px] normal-case tracking-normal text-amber-300">
          Vale {r.value.toLocaleString("pt-BR")} unidades
        </span>
      )}
    </>
  );
}
