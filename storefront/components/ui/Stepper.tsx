"use client";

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
}) {
  const trash = onRemove !== undefined && value <= min;
  const pad = size === "sm" ? "px-2.5 py-1.5" : "px-3 py-2";
  const val = size === "sm" ? "min-w-6 text-[12px]" : "min-w-7 text-[14px]";
  const wide = touch ? "max-lg:w-10 max-lg:px-0" : "";
  // O "−" (ou a lixeira) e o "+" têm 44 px de altura; com a borda de 4 px em cima e
  // embaixo, a caixa fica com 52 px (CEO, 11/12 17h04). Desde o G510 (lote 158) também
  // na página do produto, onde mediam 40.
  const tall = "min-h-11";
  return (
    <div
      className={`sticker flex shrink-0 items-stretch overflow-hidden rounded-[10px] bg-white`}
      style={{ ["--sh" as string]: "0px" }}
    >
      <button
        type="button"
        aria-label={trash ? (removeLabel ?? "Tirar do carrinho") : "Diminuir quantidade"}
        disabled={value <= min && !trash}
        onClick={() => (trash ? onRemove() : onChange(Math.max(min, value - 1)))}
        className={`grid place-items-center border-r-4 border-outline bg-brand-soft font-pixel text-[14px] text-outline disabled:opacity-40 px-3 ${tall} ${wide}`}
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
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        className={`grid place-items-center border-l-4 border-outline bg-brand-soft font-pixel text-[14px] text-outline disabled:opacity-40 px-3 ${tall} ${wide}`}
      >
        +
      </button>
    </div>
  );
}
