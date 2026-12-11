import { useState } from "react";
import { PackageOpen } from "lucide-react";
import { openPack, type TradeView } from "../api";
import { openedNote, openingText, type OpenedNote, type Opening } from "../packOpening";
import { unitsToSell } from "../quantity";
import { useFormWrite } from "../useWrite";
import StaleNotice from "./StaleNotice";
import WriteError from "./WriteError";
import { Button } from "./ui/button";
import { EnterForm, Missing } from "./ui/enter-form";
import { QtyInput } from "./ui/qty-input";

// OpenPackForm diz o que sai e o que entra antes de abrir a caixa. Nada é gravado até
// "Confirmar abertura". staleAt é onde a lista desta tela avisa que ficou velha.
export default function OpenPackForm({
  trade,
  game,
  content,
  units,
  fresh = false,
  staleAt,
  onCancel,
  onOpened,
  reread,
}: {
  trade: TradeView;
  game?: string;
  content: string;
  units: number;
  // Cria o produto do conteúdo e o vínculo. Só de uma caixa por vez.
  fresh?: boolean;
  staleAt?: string;
  onCancel: () => void;
  onOpened: (note: OpenedNote) => Promise<void> | void;
  reread: () => Promise<void>;
}) {
  const lot = Math.max(trade.qty, 1);
  const [text, setText] = useState("1");
  const { busy, failed, write, release, inDoubt } = useFormWrite(reread);
  // O lote na hora do envio: com a resposta perdida, a lista relida pode já mostrar menos, e
  // repetir ainda é a mesma abertura.
  const [sent, setSent] = useState<{ text: string; lot: number } | null>(null);
  const before = inDoubt && sent?.text === text ? sent.lot : lot;
  const qty = fresh ? 1 : unitsToSell(text, before);
  const opening: Opening | null = qty === null ? null : { box: trade.name, lot: before, qty, content, units, fresh };

  const submit = async () => {
    if (!opening) {
      return;
    }
    if (!inDoubt) {
      setSent({ text, lot });
    }
    await write(async (code) => {
      const saved = await openPack(trade.id, fresh ? { qty: 1, units, childName: content } : { qty: opening.qty }, code, game);
      await onOpened(openedNote(opening, saved));
    });
  };

  return (
    <EnterForm onSubmit={submit} className="space-y-2">
      {!fresh && before > 1 && (
        <label className="flex w-36 flex-col gap-1">
          <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">Caixas (de {before})</span>
          <QtyInput value={text} onChange={setText} max={before} label="Quantas caixas abrir" />
        </label>
      )}
      {opening && <p className="text-sm text-slate-100">{openingText(opening)}</p>}
      {!trade.delivered && <p className="text-xs text-amber-300">Esta caixa não está marcada como entregue.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" variant="primary" size="sm" disabled={busy || !opening}>
          <PackageOpen /> {busy ? "Abrindo…" : "Confirmar abertura"}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy} whileStale>
          Cancelar
        </Button>
      </div>
      <WriteError onRelease={release}>{failed}</WriteError>
      {!busy && <Missing>{opening ? null : "quantidade de caixas"}</Missing>}
      {inDoubt && !busy && sent && sent.lot !== lot && (
        <p className="text-[11px] text-slate-300">
          Antes do envio havia {sent.lot} no lote; agora há {lot}.
        </p>
      )}
      {staleAt && <StaleNotice at={staleAt} />}
    </EnterForm>
  );
}
