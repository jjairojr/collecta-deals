"use client";

import { pixelText } from "@/lib/format";

// Arcade text input: pixel label on top, white sticker body (same shell as the
// quantity stepper), pink error line underneath.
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
  className?: string;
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
        }`}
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
          className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-base text-outline outline-none placeholder:text-faint sm:text-sm"
        />
      </span>
      {hint && (
        <span id={`${name}-hint`} className="mt-1.5 block text-[12px] leading-snug text-muted">
          {hint}
        </span>
      )}
      {error && (
        <span className="mt-1 block font-pixel text-[7px] text-brand">
          {pixelText(error)}
        </span>
      )}
    </label>
  );
}
