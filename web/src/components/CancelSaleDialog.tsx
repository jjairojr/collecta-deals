import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { cancelSale, type CancelOption, type PurchasesResponse, type TradeView } from "../api";
import {
  cancelReasons,
  choiceFor,
  confirmLabel,
  isLigaSale,
  isSiteSale,
  ligaSaleText,
  optionBlocked,
  optionLabels,
  optionNote,
  reasonOf,
  saleFacts,
  siteSaleText,
  type CancelReason,
} from "../cancelSale";
import { lotOf } from "../undoSale";
import { useWrite } from "../useWrite";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Select } from "./ui/select";

// CancelSaleDialog é a confirmação do painel para cancelar uma venda (G1331), no lugar do
// confirm() do navegador. Venda do site só mostra o aviso: ela se cancela no pedido.
export default function CancelSaleDialog({
  sale,
  game,
  read,
  onDone,
  onClose,
}: {
  sale: TradeView;
  game?: string;
  read: () => Promise<PurchasesResponse>;
  onDone: () => void;
  onClose: () => void;
}) {
  const site = isSiteSale(sale);
  const [lot, setLot] = useState<TradeView>(sale);
  const [option, setOption] = useState<CancelOption | null>(null);
  const [choice, setChoice] = useState<CancelReason | "">("");
  const [other, setOther] = useState("");
  const [by, setBy] = useState("");
  const { busy, failed, write } = useWrite();
  const reason = reasonOf(choice, other);

  // O lote pode ter saído do site depois da venda: lê o estoque de agora. Falhou, vale a venda.
  useEffect(() => {
    if (!sale.splitFrom || site) {
      return;
    }
    let live = true;
    read().then(
      (all) => live && setLot(lotOf(sale, all)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [sale, site, read]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const send = async () => {
    if (!option || !reason) {
      return;
    }
    const ok = await write(() => cancelSale(sale.id, { option, reason, by: by.trim() || undefined }, game));
    if (ok) {
      onDone();
      onClose();
    }
  };

  const tall = "h-11 sm:h-9";
  // C4 (G1333): campos com 44 px e letra de 16 px no celular, sem o zoom do iPhone.
  const field = "h-11 text-base sm:h-9 sm:text-sm";

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-outline/60 p-4" onClick={() => !busy && onClose()}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Cancelar venda"
        className="win sticker-5 flex max-h-full w-full max-w-lg flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="border-b-2 border-outline/20 px-4 pb-3 pt-4 sm:px-6">
          <h2 className="font-display text-lg font-extrabold text-fg">Cancelar venda</h2>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            {saleFacts(sale).map((f) => (
              <div key={f.label} className="contents">
                <dt className="text-slate-400">{f.label}</dt>
                <dd className="min-w-0 break-words font-semibold text-slate-100">{f.value}</dd>
              </div>
            ))}
          </dl>
          {site ? (
            <p role="alert" className="rounded-[10px] border-2 border-amber-400 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-300">
              {siteSaleText}
            </p>
          ) : (
            <>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-semibold text-slate-300">O que fazer</legend>
                {(["devolver", "duplicada"] as const).map((o) => (
                  <label
                    key={o}
                    className={cn(
                      "flex items-start gap-2 rounded-[10px] border-2 px-3 py-2",
                      optionBlocked(o, sale) ? "cursor-not-allowed opacity-60" : "cursor-pointer",
                      option === o ? "border-fg bg-panel" : "border-outline/30",
                    )}
                  >
                    <input
                      type="radio"
                      name="cancel-option"
                      className="mt-1"
                      checked={option === o}
                      disabled={busy || optionBlocked(o, sale)}
                      onChange={() => {
                        setOption(o);
                        setChoice((c) => choiceFor(o, c));
                      }}
                    />
                    <span>
                      <span className="block text-sm font-bold text-slate-100">{optionLabels[o]}</span>
                      <span className="block text-xs text-slate-400">{optionNote(o, sale, lot)}</span>
                    </span>
                  </label>
                ))}
              </fieldset>
              {isLigaSale(sale) && option === "devolver" && (
                <p role="note" className="rounded-[10px] border-2 border-sky-400 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-200">
                  {ligaSaleText}
                </p>
              )}
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-300">Motivo</span>
                <Select className={field} value={choice} disabled={busy} onChange={(e) => setChoice(e.target.value as CancelReason | "")}>
                  <option value="">Escolha o motivo</option>
                  {cancelReasons.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              </label>
              {choice === "Outro" && (
                <Input
                  className={field}
                  aria-label="Escreva o motivo"
                  placeholder="Escreva o motivo"
                  maxLength={200}
                  value={other}
                  disabled={busy}
                  onChange={(e) => setOther(e.target.value)}
                />
              )}
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-slate-300">Quem está cancelando (opcional)</span>
                <Input className={field} maxLength={60} value={by} disabled={busy} onChange={(e) => setBy(e.target.value)} placeholder="ex.: Ana" />
              </label>
            </>
          )}
          {failed && (
            <p role="alert" className="rounded-[10px] border-2 border-rose-500 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-fg">
              {failed}
            </p>
          )}
        </div>
        {/* C3 (G1333): numa linha só quando cabe (px-3 no celular, para caber a 320). Com letra ou
            zoom grande, o botão principal desce para a linha de baixo e quebra o texto, sem tirar o
            Voltar da tela. */}
        <div className="flex flex-wrap justify-end gap-2 border-t-2 border-outline/20 px-4 pb-4 pt-3 sm:px-6">
          <Button variant="outline" autoFocus className={cn(tall, "shrink-0 px-3 sm:px-4")} disabled={busy} onClick={onClose}>
            {site ? "Fechar" : "Voltar"}
          </Button>
          {!site && (
            <Button
              variant="primary"
              className="h-auto min-h-11 min-w-0 max-w-full whitespace-normal px-3 text-center sm:min-h-9 sm:px-4"
              disabled={busy || !option || !reason}
              onClick={send}
            >
              {busy ? "Salvando…" : confirmLabel(option)}
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
