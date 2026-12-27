"use client";

import { Check } from "lucide-react";
import { pixelText } from "@/lib/format";
import { STEPS, type StepNumber } from "@/lib/checkout-steps";

export { STEPS, type StepNumber };

// The four steps across the top. A finished step can be tapped to go back to it;
// the ones ahead stay locked until the current step validates.
export function StepIndicator({
  current,
  reached,
  onGo,
}: {
  current: StepNumber;
  reached: StepNumber;
  onGo: (n: StepNumber) => void;
}) {
  return (
    <ol className="grid grid-cols-4 gap-2" aria-label="Etapas do checkout">
      {STEPS.map((s) => {
        const done = s.n < current;
        const active = s.n === current;
        const canGo = s.n <= reached && !active;
        return (
          <li key={s.n}>
            <button
              type="button"
              onClick={() => canGo && onGo(s.n)}
              disabled={!canGo}
              aria-current={active ? "step" : undefined}
              className={`sticker flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-2 text-center [--sh:3px] ${
                active
                  ? "bg-brand text-white"
                  : done
                    ? "bg-outline text-brand-soft hover:text-white"
                    : "bg-outline text-faint"
              } disabled:cursor-default`}
            >
              <span className="flex items-center gap-1 font-pixel text-[10px]">
                {done ? <Check size={12} strokeWidth={3} aria-hidden /> : s.n}
              </span>
              <span className="text-[11px] leading-none sm:text-xs">{s.label}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function StepCard({
  step,
  title,
  headingRef,
  children,
}: {
  step: StepNumber;
  title: string;
  headingRef?: React.Ref<HTMLHeadingElement>;
  children: React.ReactNode;
}) {
  return (
    <section className="sticker rounded-[14px] bg-surface p-5 sm:p-6 [--sh:5px]">
      <div className="mb-5 flex items-baseline gap-3">
        <span className="font-pixel text-[9px] text-brand">{`0${step}`}</span>
        <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-6 font-display text-2xl font-bold leading-none text-white outline-none">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

// A large tap target for one choice in a radio group (shipping, payment). Price
// sits on the right, an optional struck-through "was" price under it. A note goes
// below, in the whole width of the card. Below 360px the price drops under the title,
// lined up with the text after the dot: at 320 "R$ 9.900,00" passed the right edge
// (Designer, lote 167). `details` opens under the card once it is picked (lote 216): it stays out
// of the button, so the option name is not the whole address. Whoever passes it, even false,
// always gets the same box around: if the box came only on picking, the button would be
// created again and lose the keyboard focus.
export function ChoiceCard({
  title,
  lines,
  price,
  was,
  priceNote,
  note,
  notePlain = false,
  details,
  selected,
  onSelect,
}: {
  title: string;
  lines: React.ReactNode[];
  price?: string;
  was?: string;
  /** Under the price, not struck: "+ frete" while the price has no shipping yet (lote 167). */
  priceNote?: string;
  note?: React.ReactNode;
  /** Lote 258: a nota em peso normal, para o trecho em negrito aparecer (nota do cofre). */
  notePlain?: boolean;
  details?: React.ReactNode;
  selected: boolean;
  onSelect: () => void;
}) {
  const boxed = details !== undefined;
  const frame = !boxed ? "sticker rounded-[12px] [--sh:3px]" : details ? "rounded-t-[8px]" : "rounded-[8px]";
  const button = (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`${frame} @container flex min-h-[64px] w-full flex-col items-stretch justify-center px-3.5 py-3 text-left transition-colors ${
        selected ? "bg-brand text-white" : "bg-outline text-[#c9c9d1] hover:text-white"
      }`}
    >
      <span className="flex w-full items-center gap-3 max-[399px]:flex-wrap max-[399px]:gap-y-1">
        <span
          aria-hidden
          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[3px] ${
            selected ? "border-white bg-white text-brand" : "border-[#6b6b74]"
          }`}
        >
          {selected && <span className="h-2.5 w-2.5 rounded-full bg-brand" />}
        </span>
        <span className="min-w-0 flex-1 @max-[12em]:basis-full">
          <span className="block font-pixel text-[9px] leading-relaxed">{pixelText(title)}</span>
          {lines.map((l, i) => (
            <span key={i} className={`block text-[13px] leading-snug ${selected ? "text-white/90" : "text-muted"}`}>
              {l}
            </span>
          ))}
        </span>
        {price && (
          <span data-preco-escolha className="flex shrink-0 flex-col items-end max-[399px]:basis-full max-[399px]:items-start max-[399px]:pl-9 @max-[12em]:pl-0">
            <span className="font-pixel text-[12px]">{price}</span>
            {was && <span className={`text-xs line-through ${selected ? "text-white/70" : "text-faint"}`}>{was}</span>}
            {priceNote && <span className={`text-xs ${selected ? "text-white/90" : "text-muted"}`}>{priceNote}</span>}
          </span>
        )}
      </span>
      {note && (
        <span
          className={`mt-2.5 block border-t-2 pt-2 text-[13px] ${notePlain ? "" : "font-bold "}leading-snug text-white ${
            selected ? "border-white/35" : "border-white/10"
          }`}
        >
          {note}
        </span>
      )}
    </button>
  );
  if (!boxed) {
    return button;
  }
  return (
    <div data-escolha-caixa className="sticker rounded-[12px] bg-outline [--sh:3px] max-lg:scroll-mb-[calc(var(--barra-fixa)+12px)]">
      {button}
      {details && <div className="px-3.5 pb-3 pt-2.5 text-[13px] leading-snug">{details}</div>}
    </div>
  );
}

// Review block in step 4: what was chosen, with a link back to change it.
export function ReviewBlock({
  title,
  onEdit,
  children,
}: {
  title: string;
  onEdit: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[12px] border-[3px] border-outline p-4">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="font-pixel text-[9px] text-brand-soft">{pixelText(title)}</h3>
        <button
          type="button"
          onClick={onEdit}
          className="min-h-[44px] px-2 text-sm text-brand-soft underline-offset-4 hover:underline"
        >
          Alterar
        </button>
      </div>
      <div className="space-y-1 text-sm text-white">{children}</div>
    </div>
  );
}
