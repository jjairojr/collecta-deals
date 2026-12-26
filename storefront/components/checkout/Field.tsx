"use client";

import FieldError from "@/components/checkout/FieldError";
import { pixelText } from "@/lib/format";

// Arcade text input: pixel label on top, white sticker body (same shell as the
// quantity stepper), pink border and error line underneath.
export default function Field({
  label,
  labelNote,
  name,
  value,
  onChange,
  onBlur,
  onEnter,
  error,
  hint,
  placeholder,
  inputMode,
  autoComplete,
  maxLength,
  large = false,
  fitLarge = false,
  className = "",
}: {
  label: string;
  /** Resto do rótulo na fonte do texto, para caber em uma linha no celular. */
  labelNote?: string;
  name: string;
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  onEnter?: () => void;
  error?: string;
  /** Ajuda embaixo do campo, lida junto com ele. */
  hint?: string;
  placeholder?: string;
  inputMode?: "text" | "numeric" | "tel" | "email";
  autoComplete?: string;
  maxLength?: number;
  /** G874 Designer: o campo principal da tela (CEP), com 56 px de altura e fonte de 22 px. */
  large?: boolean;
  /**
   * G1308/G1314: com letra grande (campo abaixo de 12em, o rótulo é @container), menos espaço
   * dos lados e, no CEP, a letra do campo em 1rem, para o "00000-000" caber. A letra fica no
   * contorno e o campo herda, para a classe da letra grande valer. A 100% nunca liga.
   */
  fitLarge?: boolean;
  className?: string;
}) {
  const size = large ? "text-[22px]" : "text-base sm:text-sm";
  return (
    <label className={`block min-w-0 ${className}${fitLarge ? " @container" : ""}`}>
      <span className="mb-1.5 block font-pixel text-[8px] text-brand-soft">
        {pixelText(label)}
        {labelNote && (
          <>
            {" "}
            <span className="inline-block font-body text-[12px] leading-none text-muted">{labelNote}</span>
          </>
        )}
      </span>
      <span
        className={`sticker flex overflow-hidden rounded-[10px] bg-white ${
          error ? "border-brand" : ""
        }${fitLarge ? ` ${size}` : ""}`}
        style={{ ["--sh" as string]: "0px", borderWidth: 3 }}
      >
        <input
          name={name}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          onKeyDown={
            onEnter
              ? (e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    onEnter();
                  }
                }
              : undefined
          }
          placeholder={placeholder}
          inputMode={inputMode}
          autoComplete={autoComplete}
          maxLength={maxLength}
          aria-label={labelNote ? `${label} ${labelNote}` : label}
          aria-invalid={error ? true : undefined}
          aria-describedby={hint ? `${name}-hint` : undefined}
          className={`min-w-0 flex-1 bg-transparent px-3 text-outline outline-none placeholder:text-faint ${
            fitLarge
              ? large
                ? "h-[50px] @max-[12em]:px-2 @max-[12em]:text-[1rem]"
                : "py-2.5 @max-[12em]:px-2"
              : large ? "h-[50px] text-[22px]" : "py-2.5 text-base sm:text-sm"
          }`}
        />
      </span>
      {hint && (
        <span id={`${name}-hint`} className="mt-1.5 block text-[12px] leading-snug text-muted">
          {hint}
        </span>
      )}
      {error && <FieldError>{error}</FieldError>}
    </label>
  );
}
