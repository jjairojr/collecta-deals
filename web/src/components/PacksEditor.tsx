import { useState } from "react";
import { Link2, PackageOpen, Trash2 } from "lucide-react";
import { createPack, deletePack, type PackLink, type TradeView } from "../api";
import type { OpenedNote } from "../packOpening";
import { useWrite } from "../useWrite";
import DoneNotice from "./DoneNotice";
import OpenPackForm from "./OpenPackForm";
import WriteError from "./WriteError";
import { useStale } from "../staleList";
import StaleNotice from "./StaleNotice";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

interface Content {
  content: string;
  units: number;
  fresh: boolean;
}

export function packStockNote(link: PackLink): string {
  const inside = link.parentQty * link.units;
  return `${link.childQty} solta${link.childQty === 1 ? "" : "s"} + ${inside} em ${link.parentQty} fechada${link.parentQty === 1 ? "" : "s"}`;
}

export default function PacksEditor({
  trade,
  asParent,
  asChild,
  candidates,
  opened,
  onOpened,
  onChanged,
}: {
  trade: TradeView;
  asParent: PackLink | undefined;
  asChild: PackLink | undefined;
  candidates: TradeView[];
  opened: OpenedNote | null;
  onOpened: (note: OpenedNote | null) => void;
  onChanged: (unsure?: boolean) => Promise<void>;
}) {
  const stale = useStale();
  const [parentID, setParentID] = useState("");
  const [units, setUnits] = useState("");
  // O que o formulário aberto vai abrir, guardado até ele fechar. A lista relida depois de
  // uma resposta perdida já pode trazer o vínculo novo: se o formulário passasse a abrir o
  // vinculado, tocar de novo seria outro envio e abriria outra caixa.
  const [opening, setOpening] = useState<Content | null>(null);
  const [childName, setChildName] = useState("");
  const [childUnits, setChildUnits] = useState("");
  const { busy, failed, write } = useWrite();

  const run = (action: () => Promise<unknown>) =>
    write(async () => {
      await action();
      await onChanged();
    });

  const linkUnits = Math.floor(Number(units)) || 0;
  const newUnits = Math.floor(Number(childUnits)) || 0;

  const startOpening = () => {
    onOpened(null);
    setOpening(
      asParent
        ? { content: asParent.childName, units: asParent.units, fresh: false }
        : { content: childName.trim(), units: newUnits, fresh: true },
    );
  };

  return (
    <div className="mt-5 border-t-2 border-outline/30 pt-4">
      <div className="flex items-center gap-2">
        <PackageOpen className="h-4 w-4 text-brand-label" />
        <span className="font-pixel text-[8px] uppercase text-brand-label">Embalagem</span>
      </div>
      <p className="mt-1 text-[11px] text-slate-500">
        Vincule o case à box (ou a box ao booster). A vitrine passa a vender o conteúdo das embalagens
        fechadas, e a venda abre uma embalagem sozinha quando acaba o solto.
      </p>

      {asChild && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-[10px] border-2 border-outline bg-page px-3 py-2">
          <div className="min-w-0 text-xs text-slate-300">
            <div className="truncate font-bold text-fg">
              {asChild.units} por {asChild.parentName}
            </div>
            <div className="tabular-nums text-slate-400">{packStockNote(asChild)}</div>
          </div>
          <button
            type="button"
            onClick={() => run(() => deletePack(asChild.id))}
            disabled={busy || stale}
            title="Desfazer vínculo"
            aria-label={`Desfazer vínculo com ${asChild.parentName}`}
            className="inline-flex items-center rounded-[8px] border-2 border-outline bg-panel p-1 text-slate-500 hover:bg-raised hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {!asChild && (
        <div className="mt-3 grid grid-cols-[1fr_72px_auto] items-end gap-2">
          <div className="min-w-0">
            <label className="font-pixel text-[7px] uppercase text-brand-label">Vem dentro de</label>
            <select
              value={parentID}
              onChange={(e) => setParentID(e.target.value)}
              className="mt-1 h-9 w-full rounded-[8px] border-2 border-outline bg-page px-2 text-sm text-fg"
            >
              <option value="">Escolha a embalagem…</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({Math.max(c.qty, 1)})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-pixel text-[7px] uppercase text-brand-label">Unidades</label>
            <Input
              type="number"
              min={2}
              value={units}
              onChange={(e) => setUnits(e.target.value)}
              placeholder="12"
              className="mt-1 w-full"
            />
          </div>
          <Button
            variant="outline"
            onClick={() => run(() => createPack({ parentTradeID: parentID, childTradeID: trade.id, units: linkUnits }))}
            disabled={busy || !parentID || linkUnits < 2}
          >
            <Link2 /> Vincular
          </Button>
        </div>
      )}

      {opened && (
        <DoneNotice className="mt-3" detail={opened.detail}>
          {opened.title}
        </DoneNotice>
      )}

      {opening && (
        <div className="mt-3 rounded-[10px] border-2 border-outline bg-page px-3 py-2">
          <OpenPackForm
            trade={trade}
            {...opening}
            onCancel={() => setOpening(null)}
            onOpened={async (note) => {
              onOpened(note);
              setOpening(null);
              await onChanged();
            }}
            reread={() => onChanged(true)}
          />
        </div>
      )}

      {!opening && asParent && (
        <div className="mt-3 flex items-end justify-between gap-2 rounded-[10px] border-2 border-outline bg-page px-3 py-2">
          <div className="min-w-0 text-xs text-slate-300">
            <div className="line-clamp-2 font-bold text-fg">
              Contém {asParent.units} × {asParent.childName}
            </div>
            <div className="tabular-nums text-slate-400">{packStockNote(asParent)}</div>
          </div>
          <Button variant="outline" className="shrink-0" onClick={startOpening} disabled={busy}>
            <PackageOpen /> Abrir caixa
          </Button>
        </div>
      )}

      {!opening && !asParent && (
        <div className="mt-3 grid grid-cols-[1fr_72px_auto] items-end gap-2">
          <div className="min-w-0">
            <label className="font-pixel text-[7px] uppercase text-brand-label">Abrir em produto novo</label>
            <Input
              value={childName}
              onChange={(e) => setChildName(e.target.value)}
              placeholder="Nome do conteúdo (ex.: Booster Box OP18)"
              className="mt-1 w-full"
            />
          </div>
          <div>
            <label className="font-pixel text-[7px] uppercase text-brand-label">Unidades</label>
            <Input
              type="number"
              min={2}
              value={childUnits}
              onChange={(e) => setChildUnits(e.target.value)}
              placeholder="12"
              className="mt-1 w-full"
            />
          </div>
          <Button
            variant="outline"
            onClick={startOpening}
            disabled={busy || !childName.trim() || newUnits < 2}
          >
            <PackageOpen /> Abrir 1
          </Button>
        </div>
      )}
      <WriteError className="mt-2">{failed}</WriteError>
      <StaleNotice at="packs" className="mt-3" />
    </div>
  );
}
