"use client";

import { useId } from "react";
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
  // G1291: com letra grande (abaixo de 12.5em no @container, 200 px a 100%), só o passo atual
  // mostra o nome, na mesma linha do número; os outros viram quadrados de 44 px com o número, e o
  // nome fica para o leitor de tela. A 100% nunca liga: as 4 colunas de hoje.
  // G1315: o passo atual não é "desativado" para o leitor de tela (aria-disabled em vez de
  // disabled), e os feitos dizem "concluída". Os passos ainda não liberados seguem disabled.
  // G1369: com zoom 150% e 200% sobrava pouco para o passo atual e o número e o nome saíam do
  // botão. A fila quebra de linha e o passo atual nunca fica menor que o próprio conteúdo.
  return (
    <div className="@container">
      <ol className="grid grid-cols-4 gap-2 @max-[12.5em]:flex @max-[12.5em]:flex-wrap @max-[12.5em]:gap-1.5" aria-label="Etapas do checkout">
        {STEPS.map((s) => {
          const done = s.n < current;
          const active = s.n === current;
          const canGo = s.n <= reached && !active;
          return (
            <li key={s.n} className={active ? "@max-[12.5em]:min-w-fit @max-[12.5em]:flex-1" : "@max-[12.5em]:w-11 @max-[12.5em]:shrink-0"}>
              <button
                type="button"
                onClick={() => canGo && onGo(s.n)}
                disabled={!canGo && !active}
                aria-disabled={active ? true : undefined}
                aria-current={active ? "step" : undefined}
                aria-label={done ? `${s.label}, concluída` : undefined}
                className={`sticker flex min-h-[52px] w-full flex-col items-center justify-center gap-1 rounded-[10px] px-1 py-2 text-center [--sh:3px] ${
                  active
                    ? "bg-brand text-white @max-[12.5em]:flex-row @max-[12.5em]:gap-1.5"
                    : done
                      ? "bg-outline text-brand-soft hover:text-white"
                      : "bg-outline text-faint"
                } disabled:cursor-default aria-disabled:cursor-default @max-[12.5em]:min-h-11`}
              >
                <span className="flex items-center gap-1 font-pixel text-[10px]">
                  {done ? <Check size={12} strokeWidth={3} aria-hidden /> : s.n}
                </span>
                <span className={`text-[11px] leading-none sm:text-xs${active ? "" : " @max-[12.5em]:sr-only"}`}>{s.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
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
    // G1313: com letra grande (abaixo de 12em no @container do cartão), o número da etapa fica em
    // cima do título, e o título pode hifenizar em vez de passar da borda. A 100% nunca liga.
    // G1369: abaixo de 200 px (só com zoom 200%) o p-5 deixava o CEP cortado.
    <section className="sticker rounded-[14px] bg-surface p-5 sm:p-6 [--sh:5px] @container max-[199px]:p-2">
      <div className="mb-5 flex items-baseline gap-3 @max-[12em]:flex-col @max-[12em]:items-start @max-[12em]:gap-2">
        <span className="font-pixel text-[9px] text-brand">{`0${step}`}</span>
        <h2 ref={headingRef} tabIndex={-1} className="scroll-mt-6 font-display text-2xl font-bold leading-none text-white outline-none @max-[12em]:max-w-full @max-[12em]:hyphens-auto">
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
  srLabel,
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
  /**
   * G1316: nome curto, com acento, para o leitor de tela (o título em letra pixel sai sem acento).
   * As linhas e a nota viram a descrição (aria-describedby). Sem ele, o nome é o texto do botão.
   */
  srLabel?: string;
}) {
  const id = useId();
  const described = srLabel
    ? [...lines.map((_, i) => `${id}-l${i}`), ...(note ? [`${id}-nota`] : [])].join(" ")
    : undefined;
  const boxed = details !== undefined;
  const frame = !boxed ? "sticker rounded-[12px] [--sh:3px]" : details ? "rounded-t-[8px]" : "rounded-[8px]";
  const button = (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={srLabel}
      aria-describedby={described}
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
            <span key={i} id={srLabel ? `${id}-l${i}` : undefined} className={`block text-[13px] leading-snug ${selected ? "text-white/90" : "text-muted"}`}>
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
          id={srLabel ? `${id}-nota` : undefined}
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
    // G1312: com letra grande (o grid da Revisão é @container), menos espaço por dentro e o
    // "Alterar" desce se não couber ao lado do título.
    <div className="rounded-[12px] border-[3px] border-outline p-4 @max-[12em]:p-3">
      <div className="mb-2 flex items-center justify-between gap-3 @max-[12em]:flex-wrap">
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
