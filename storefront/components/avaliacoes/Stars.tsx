"use client";

import { useRef } from "react";
import { Star } from "lucide-react";
import { starLabel } from "@/lib/avaliacoes";

// Lote 257: estrela pelo SVG do lucide, nunca a estrela de texto (muda de tamanho com a
// fonte do celular). Cheia: rosa com contorno preto. Vazia: só o contorno. Sem
// animação: só a troca de cor.

const FILLED = "#f6559b";
const OUTLINE = "#0b0b0c";

/** Estrelas só para ver (listas e resumo). O número vai em texto ao lado. */
export function StarRow({
  value,
  size,
  empty = "#6f6f77",
  className = "",
}: {
  value: number;
  size: number;
  empty?: string;
  className?: string;
}) {
  return (
    <span aria-hidden="true" className={`inline-flex shrink-0 items-center gap-0.5 ${className}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={size}
          strokeWidth={2}
          fill={n <= value ? FILLED : "none"}
          stroke={n <= value ? OUTLINE : empty}
        />
      ))}
    </span>
  );
}

/**
 * Escolher de 1 a 5: um grupo de rádios. Setas mudam a nota; Tab entra na marcada
 * (ou na primeira) e sai do grupo.
 */
export function StarPicker({
  value,
  onChange,
  label,
  big = false,
  firstRef,
  describedBy,
}: {
  value: number;
  onChange: (n: number) => void;
  label: string;
  big?: boolean;
  firstRef?: React.Ref<HTMLButtonElement>;
  describedBy?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const pick = (n: number) => {
    const next = Math.min(5, Math.max(1, n));
    onChange(next);
    refs.current[next - 1]?.focus();
  };
  const onKey = (e: React.KeyboardEvent) => {
    const current = value || 0;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") {
      e.preventDefault();
      pick(current + 1);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
      e.preventDefault();
      pick(current - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      pick(1);
    } else if (e.key === "End") {
      e.preventDefault();
      pick(5);
    }
  };
  // Toque: 52x52 com ícone 44 na nota da loja; 44x44 com ícone 28 nos itens.
  const box = big ? "h-[52px] w-[52px]" : "h-11 w-11";
  const icon = big ? 44 : 28;
  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-describedby={describedBy}
      onKeyDown={onKey}
      className={`flex ${big ? "gap-1" : "gap-0"}`}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const on = n <= value;
        return (
          <button
            key={n}
            ref={(el) => {
              refs.current[n - 1] = el;
              if (n === 1 && firstRef) {
                if (typeof firstRef === "function") {
                  firstRef(el);
                } else {
                  (firstRef as React.RefObject<HTMLButtonElement | null>).current = el;
                }
              }
            }}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={starLabel(n)}
            tabIndex={value === n || (value === 0 && n === 1) ? 0 : -1}
            onClick={() => onChange(n)}
            className={`inline-flex ${box} shrink-0 cursor-pointer items-center justify-center rounded-[10px] focus-visible:outline-3 focus-visible:outline-brand-soft`}
          >
            <Star
              size={icon}
              strokeWidth={big ? 1.6 : 2}
              fill={on ? FILLED : "none"}
              stroke={on ? OUTLINE : "#9a9aa2"}
              aria-hidden="true"
            />
          </button>
        );
      })}
    </div>
  );
}
