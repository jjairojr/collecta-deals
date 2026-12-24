"use client";

import { useId } from "react";
import { Trash2 } from "lucide-react";

// Arcade quantity stepper: white sticker body, light-pink −/+ pads, pixel value.
// Floors at `min` (default 1) and caps at `max`. With `onRemove` (only the cart), the "−"
// at the floor turns into a trash can that takes the line out.
export default function Stepper({
  value,
  onChange,
  min = 1,
  max = 99,
  size = "md",
  touch = false,
  onRemove,
  removeLabel,
  capNote,
}: {
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  size?: "sm" | "md";
  /** Botões de 40px de largura no celular. */
  touch?: boolean;
  /** Só no carrinho: no mínimo, o "−" vira lixeira e chama isto. */
  onRemove?: () => void;
  /** aria-label da lixeira: "Tirar <nome> do carrinho". */
  removeLabel?: string;
  /** G1074: lido pelo leitor de tela quando o valor chega no teto ("Temos 4 no estoque."). */
  capNote?: string;
}) {
  const statusId = useId();
  const atCap = value >= max;
  const trash = onRemove !== undefined && value <= min;
  const pad = size === "sm" ? "px-2.5 py-1.5" : "px-3 py-2";
  const val = size === "sm" ? "min-w-6 text-[12px]" : "min-w-7 text-[14px]";
  const wide = touch ? "max-lg:w-10 max-lg:px-0" : "";
  // No carrinho (com a lixeira) o próprio "−" (ou a lixeira) e o "+" têm 44 px de altura;
  // com a borda de 4 px em cima e embaixo, a caixa fica com 52 px (CEO, 11/12 17h04).
  const tall = onRemove ? "min-h-11" : "";
  // G1074: sem overflow-hidden na caixa, para o anel de foco do − e do + aparecer inteiro.
  // Os cantos de fora dos dois botões seguem a borda (10 px − 4 px de borda = 6 px).
  // No teto, o + clareia com cores já misturadas no branco (o mesmo tom da opacidade 0,4),
  // e não com opacidade, que apagava o anel junto.
  return (
    <div
      className={`sticker flex shrink-0 items-stretch rounded-[10px] bg-white`}
      style={{ ["--sh" as string]: "0px" }}
    >
      <button
        type="button"
        aria-label={trash ? (removeLabel ?? "Tirar do carrinho") : "Diminuir quantidade"}
        disabled={value <= min && !trash}
        onClick={() => (trash ? onRemove() : onChange(Math.max(min, value - 1)))}
        className={`grid place-items-center rounded-l-[6px] border-r-4 border-outline bg-brand-soft font-pixel text-[14px] text-outline disabled:opacity-40 px-3 ${tall} ${wide}`}
      >
        {trash ? <Trash2 size={15} strokeWidth={2.6} aria-hidden /> : "−"}
      </button>
      <span
        className={`grid place-items-center font-pixel text-outline ${val} ${pad} ${wide}`}
      >
        {value}
      </span>
      <button
        type="button"
        aria-label="Aumentar quantidade"
        // G1074: aria-disabled, e não disabled, para o foco ficar no + quando chega no teto.
        aria-disabled={atCap || undefined}
        aria-describedby={atCap && capNote ? statusId : undefined}
        onClick={() => {
          if (!atCap) onChange(Math.min(max, value + 1));
        }}
        className={`grid place-items-center rounded-r-[6px] border-l-4 border-outline bg-brand-soft font-pixel text-[14px] text-outline aria-disabled:border-[color:color-mix(in_srgb,var(--color-outline)_40%,white)] aria-disabled:bg-[color:color-mix(in_srgb,var(--color-brand-soft)_40%,white)] aria-disabled:text-[color:color-mix(in_srgb,var(--color-outline)_40%,white)] px-3 ${tall} ${wide}`}
      >
        +
      </button>
      {capNote !== undefined && (
        <span id={statusId} role="status" className="sr-only">
          {atCap ? capNote : ""}
        </span>
      )}
    </div>
  );
}
