import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus } from "lucide-react";
import type { Order, ReturnChoice } from "../api";
import { brl2 } from "../format";
import { cn } from "../lib/utils";
import { stockOnly } from "../orderRefund";
import { choicesOf, outOf, resaleNote, returnRow, returnWindow, sendLabel, wholeOrder } from "../orderReturn";
import { Button } from "./ui/button";

// ReturnDialog pergunta o que voltou do pedido, item por item. order é o pedido como estava
// quando a janela abriu: se ele mudar, o servidor recusa e refused traz o motivo.
export default function ReturnDialog({
  order,
  busy,
  refused,
  onSend,
  onReload,
  onCancel,
}: {
  order: Order;
  busy: boolean;
  refused: string | null;
  onSend: (chosen: ReturnChoice[] | null, units: number) => void;
  onReload: () => void;
  onCancel: () => void;
}) {
  const text = returnWindow(order);
  const [picked, setPicked] = useState(() => order.lines.map((l) => (text.startsFull ? outOf(l) : 0)));
  const total = picked.reduce((n, u) => n + u, 0);
  const whole = wholeOrder(order, total);
  const warning = stockOnly(order);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const step = (at: number, by: number) => setPicked((all) => all.map((u, i) => (i === at ? u + by : u)));
  const stepper = "h-11 w-11 shrink-0 rounded-[10px] border-2 border-outline bg-panel p-0 sm:h-9 sm:w-9";

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-outline/60 p-4" onClick={onCancel}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={text.title}
        className="win sticker-5 flex max-h-full w-full max-w-xl flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b-2 border-outline/20 px-4 pb-3 pt-4 sm:px-6">
          <h2 className="font-display text-lg font-extrabold text-fg">{text.title}</h2>
          <p className="mt-1 text-sm text-slate-300">{text.intro}</p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6">
          <p className="pt-2 text-[11px] text-slate-400">{text.values}</p>
          <ul className="divide-y-2 divide-outline/20">
            {order.lines.map((l, i) => {
              const row = returnRow(order, l, brl2);
              const resale = resaleNote(l, picked[i], brl2);
              return (
                <li key={l.sku} className="py-2 sm:flex sm:flex-wrap sm:items-center sm:gap-x-3">
                  <div className="min-w-0 sm:flex-1">
                    <p className={cn("font-display text-sm font-bold leading-tight", row.max > 0 ? "text-slate-100" : "text-slate-400")}>
                      {l.name}
                    </p>
                    {l.meta && <p className="text-[11px] text-slate-400">{l.meta}</p>}
                    {row.kit && <p className="text-[11px] font-semibold text-slate-200">{row.kit}</p>}
                    {row.max > 0 && row.note && <p className="text-[11px] font-semibold text-slate-200">{row.note}</p>}
                  </div>
                  <div className="mt-1 flex items-center justify-between gap-3 sm:mt-0">
                    <span className="text-xs text-slate-300">{row.paid}</span>
                    {row.max === 0 ? (
                      <span className="py-3 text-right text-xs font-semibold text-slate-400">{row.note}</span>
                    ) : (
                      <div className="flex items-center gap-1" role="group" aria-label={`Quantas unidades de ${l.name}`}>
                        <Button variant="ghost" className={stepper} disabled={busy || picked[i] === 0} aria-label="Menos uma" onClick={() => step(i, -1)}>
                          <Minus />
                        </Button>
                        <span
                          aria-live="polite"
                          className={cn("min-w-14 text-center text-sm tabular-nums", picked[i] > 0 ? "font-bold text-slate-100" : "text-slate-400")}
                        >
                          {picked[i]} de {row.max}
                        </span>
                        <Button variant="ghost" className={stepper} disabled={busy || picked[i] === row.max} aria-label="Mais uma" onClick={() => step(i, 1)}>
                          <Plus />
                        </Button>
                      </div>
                    )}
                  </div>
                  {resale && (
                    <p role="status" className="mt-1 w-full text-xs font-semibold text-amber-300">
                      {resale}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        <div className="space-y-2 border-t-2 border-outline/20 px-4 pb-4 pt-3 sm:px-6">
          {warning && <p className="text-xs font-semibold text-amber-300">{warning}</p>}
          {text.trade && <p className="text-[11px] text-slate-400">{text.trade}</p>}
          {whole && !refused && (
            <p role="alert" className="rounded-[10px] border-2 border-amber-400 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-300">
              {whole}
            </p>
          )}
          {refused && (
            <p role="alert" className="rounded-[10px] border-2 border-rose-500 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-fg">
              {refused}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="outline" autoFocus className="h-11 sm:h-9" onClick={onCancel}>
              Cancelar
            </Button>
            {refused ? (
              <Button variant="primary" className="h-11 sm:h-9" disabled={busy} onClick={onReload}>
                Atualizar
              </Button>
            ) : (
              <Button
                variant="primary"
                className="h-11 sm:h-9"
                disabled={busy || total === 0 || whole !== null}
                onClick={() => onSend(choicesOf(order, picked), total)}
              >
                {busy ? "Salvando…" : sendLabel(order, total)}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
