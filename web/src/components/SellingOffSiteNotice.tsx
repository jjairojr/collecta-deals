import { AlertTriangle } from "lucide-react";
import { useState } from "react";
import type { TradeView } from "../api";
import { sellingNote, sellingTitle, type SellingOffSite } from "../sellingOffSite";

const SHOWN = 5;

// G1211: aviso só na tela. Cada nome leva ao item na lista; nada é gravado daqui.
export default function SellingOffSiteNotice({
  items,
  nameOf,
  onOpen,
}: {
  items: SellingOffSite[];
  nameOf: (t: TradeView) => string;
  onOpen: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  if (items.length === 0) return null;
  const shown = all ? items : items.slice(0, SHOWN);
  const byName = items.some((s) => s.byName > 0);
  return (
    <div role="status" className="rounded-[14px] border-2 border-amber-900/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
      <p className="flex items-start gap-2 font-semibold">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {sellingTitle(items.length)}
      </p>
      <ul className="mt-1 list-disc space-y-1 pl-11">
        {shown.map((s) => (
          <li key={s.item.id}>
            <button
              type="button"
              onClick={() => onOpen(s.item.id)}
              className="inline-flex items-center text-left font-semibold underline underline-offset-2 hover:text-amber-200 max-md:min-h-11"
            >
              {nameOf(s.item)}
            </button>{" "}
            <span className="text-amber-300/80">· {sellingNote(s)}</span>
          </li>
        ))}
      </ul>
      {items.length > SHOWN && !all && (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="mt-1 inline-flex items-center pl-6 font-semibold underline underline-offset-2 hover:text-amber-200 max-md:min-h-11"
        >
          Ver os outros {items.length - SHOWN}
        </button>
      )}
      <p className="mt-1 pl-6 text-[11px] text-amber-300/70">
        Para aparecer no site, o item precisa de Pix e de Na vitrine.
        {byName && " Venda sem lastro não baixa o estoque: confira a quantidade antes."}
      </p>
    </div>
  );
}
