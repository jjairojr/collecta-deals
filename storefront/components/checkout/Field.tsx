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
  invalid = false,
  className = "",
  inputRef,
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
  /** Lote 249: borda rosa sem a linha de erro embaixo (o recado fica em outro lugar). */
  invalid?: boolean;
  className?: string;
  /** Lote 249: para pôr o cursor no campo no mesmo toque que o abre (o iPhone só abre o teclado assim). */
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <label className={`block min-w-0 ${className}`}>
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
        }${invalid && !error ? " border-brand" : ""}`}
        style={{ ["--sh" as string]: "0px", borderWidth: 3 }}
      >
        <input
          ref={inputRef}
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
          aria-invalid={error || invalid ? true : undefined}
          aria-describedby={hint ? `${name}-hint` : undefined}
          className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-base text-outline outline-none placeholder:text-faint sm:text-sm"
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
