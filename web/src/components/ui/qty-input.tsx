import { useState } from "react";
import { cn } from "../../lib/utils";
import { readQty } from "../../quantity";
import { Input } from "./input";

// QtyInput é o campo de quantidade: mostra embaixo o que não vale e, quando o texto tem
// ponto, quantas unidades ele entendeu. Com saved, o valor gravado que ninguém mexeu não
// é apontado como erro. Com max, avisa que só sai o que há no lote. reserveNote guarda o
// lugar do aviso mesmo sem aviso, como no campo de dinheiro: em formulário em grade, a
// fileira de baixo não desce enquanto se digita (lote 146).
export function QtyInput({
  value,
  onChange,
  saved,
  max,
  className,
  label,
  reserveNote = false,
}: {
  value: string;
  onChange: (text: string) => void;
  saved?: number;
  max?: number;
  className?: string;
  label?: string;
  reserveNote?: boolean;
}) {
  const r = readQty(value);
  const bad = r.kind === "bad" && value !== String(saved);
  const over = r.kind === "ok" && max !== undefined && r.value > max;
  const notes = (
    <>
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
  return (
    <>
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        aria-invalid={bad || undefined}
        className={cn(className, bad && "border-rose-500")}
      />
      {reserveNote ? <span className="flex min-h-[22px] flex-col">{notes}</span> : notes}
    </>
  );
}

// CountInput é o QtyInput de quem guarda número. O que não vale sai como NaN e fica
// escrito no campo: quem grava tem que barrar.
export function CountInput({
  value,
  onChange,
  className,
  label,
}: {
  value: number;
  onChange: (value: number) => void;
  className?: string;
  label: string;
}) {
  const [draft, setDraft] = useState<{ text: string; value: number } | null>(null);
  // O valor mudou por fora (a mesma carta somada de novo): o rascunho não vale mais.
  const typing = draft && Object.is(draft.value, value);
  return (
    <QtyInput
      value={typing ? draft.text : Number.isNaN(value) ? "" : String(value)}
      onChange={(text) => {
        const r = readQty(text);
        const read = r.kind === "ok" ? r.value : Number.NaN;
        setDraft({ text, value: read });
        onChange(read);
      }}
      className={className}
      label={label}
    />
  );
}
