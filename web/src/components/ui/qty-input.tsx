import { cn } from "../../lib/utils";
import { readQty } from "../../quantity";
import { Input } from "./input";

// QtyInput é o campo de quantidade: mostra embaixo o que não vale e, quando o texto tem
// ponto, quantas unidades ele entendeu. Com saved, o valor gravado que ninguém mexeu não
// é apontado como erro.
export function QtyInput({
  value,
  onChange,
  saved,
}: {
  value: string;
  onChange: (text: string) => void;
  saved?: number;
}) {
  const r = readQty(value);
  const bad = r.kind === "bad" && value !== String(saved);
  return (
    <>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode="numeric"
        autoComplete="off"
        aria-invalid={bad || undefined}
        className={cn(bad && "border-rose-500")}
      />
      {bad && (
        <span role="alert" className="money-note mt-1.5 block text-[10px] normal-case tracking-normal text-rose-300">
          {r.reason}
        </span>
      )}
      {r.kind === "ok" && r.dotted && (
        <span role="status" className="money-note mt-1.5 block text-[10px] normal-case tracking-normal text-amber-300">
          Vale {r.value.toLocaleString("pt-BR")} unidades
        </span>
      )}
    </>
  );
}
