import { useState, type InputHTMLAttributes } from "react";
import { cn } from "../../lib/utils";
import { moneyText, readMoney } from "../../money";
import { Input } from "./input";

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type">;

function money(value: number, unit: string): string {
  return `${unit} ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Linha de formulário alinhada por baixo: quando um campo ganha o aviso, a linha passa
// a alinhar por cima, para o campo não subir e sair do lugar dos vizinhos.
export const moneyRow =
  "items-end has-[.money-note]:items-start has-[.money-note]:[&>button]:mt-5 has-[.money-note]:[&>.no-label]:mt-5";

// echoOf é a linha cinza embaixo do campo: o valor que o painel leu do texto, para
// "4890" não virar R$ 4.890,00 sem a pessoa ver. Fica nula quando não há o que mostrar.
export function echoOf(text: string, unit: "R$" | "US$" = "R$", label: (read: string) => string = (read) => `= ${read}`): string | null {
  const r = readMoney(text);
  return r.kind === "ok" && !r.guessed ? label(money(r.value, unit)) : null;
}

// MoneyInput é o campo de dinheiro do painel: guarda o texto do jeito que foi
// digitado e mostra embaixo o valor lido ("= R$ 4.890,00"), o que não entendeu, ou
// o valor entendido quando o texto pode ser lido de dois jeitos. echo={null} tira a
// linha do valor lido; echo recebe o valor já escrito ("R$ 890,00") e devolve a frase.
// reserveNote guarda o lugar da linha embaixo mesmo vazia: em formulário em grade, a
// fileira de baixo não desce enquanto se digita (lote 143).
export function MoneyInput({
  value,
  onChange,
  unit = "R$",
  echo,
  echoClassName,
  reserveNote = false,
  className,
  ...props
}: InputProps & {
  value: string;
  onChange: (text: string) => void;
  unit?: "R$" | "US$";
  echo?: ((read: string) => string) | null;
  echoClassName?: string;
  reserveNote?: boolean;
}) {
  const r = readMoney(value);
  const bad = r.kind === "bad";
  const said = echo === null ? null : echoOf(value, unit, echo);
  const notes = (
    <>
      {bad && (
        <span role="alert" className="money-note mt-1.5 block text-[10px] normal-case tracking-normal text-rose-300">
          {r.reason}
        </span>
      )}
      {said && (
        <span
          aria-live="polite"
          className={cn(
            "money-note mt-1 block text-[11px] normal-case tracking-normal tabular-nums text-slate-400",
            echoClassName,
          )}
        >
          {said}
        </span>
      )}
      {r.kind === "ok" && r.guessed && (
        <span role="status" className="money-note mt-1.5 block text-[10px] normal-case tracking-normal text-amber-300">
          Vale {money(r.value, unit)}
        </span>
      )}
    </>
  );
  return (
    <>
      <Input
        {...props}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        inputMode="decimal"
        autoComplete="off"
        aria-invalid={bad || undefined}
        className={cn(className, bad && "border-rose-500")}
      />
      {reserveNote ? <span className="flex min-h-[22px] flex-col">{notes}</span> : notes}
    </>
  );
}

// PriceInput é o MoneyInput de quem guarda número. Enquanto a pessoa digita, o campo
// mostra o texto dela, e "34,0" não vira "34" no meio de 34,05. Texto que não dá para
// entender sai como NaN: quem grava tem que barrar. O texto vai junto no onChange: numa
// lista com filtro o campo sai da tela e volta, e quem guarda o devolve em unread.
export function PriceInput({
  value,
  onChange,
  zeroText = "",
  unread = "",
  ...props
}: InputProps & {
  value: number;
  onChange: (value: number, text: string) => void;
  unit?: "R$" | "US$";
  zeroText?: string;
  unread?: string;
  echo?: ((read: string) => string) | null;
  echoClassName?: string;
}) {
  const [draft, setDraft] = useState<{ text: string; value: number } | null>(null);
  // O valor mudou por fora (sugestão de preço, dados relidos): o rascunho não vale mais.
  const typing = draft && Object.is(draft.value, value);
  const text = typing ? draft.text : Number.isNaN(value) ? unread : value ? moneyText(value) : zeroText;
  // Número guardado já aparece escrito do jeito do painel: a linha do valor lido só
  // aparece enquanto a pessoa digita, para não dobrar a altura de toda linha de tabela.
  return (
    <MoneyInput
      {...props}
      echo={typing ? props.echo : null}
      value={text}
      onChange={(next) => {
        const r = readMoney(next);
        const read = r.kind === "ok" ? r.value : r.kind === "empty" ? 0 : Number.NaN;
        setDraft({ text: next, value: read });
        onChange(read, next);
      }}
      onBlur={(e) => {
        if (!Number.isNaN(value)) {
          setDraft(null);
        }
        props.onBlur?.(e);
      }}
    />
  );
}

// FilterPriceInput alimenta um filtro de tela: enquanto o texto não faz sentido, a
// lista fica com o último valor bom.
export function FilterPriceInput({
  value,
  onChange,
  ...props
}: InputProps & { value: number; onChange: (value: number) => void; unit?: "R$" | "US$" }) {
  const [own, setOwn] = useState(value);
  return (
    <PriceInput
      zeroText="0"
      {...props}
      value={own}
      onChange={(next) => {
        setOwn(next);
        if (!Number.isNaN(next)) {
          onChange(next);
        }
      }}
    />
  );
}
