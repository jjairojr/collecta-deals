import { useMemo, useState, type ReactNode } from "react";
import { ShoppingBag } from "lucide-react";
import type { SnapshotSales } from "../api";
import { mergeSnapshotCards } from "../salesutil";
import SoldCardTile from "./SoldCardTile";
import SalesBySnapshot from "./SalesBySnapshot";
import { ToggleGroup } from "./ui/toggle-group";

type View = "totals" | "snapshot";

function isView(v: string): v is View {
  return v === "totals" || v === "snapshot";
}

export default function SalesSection({
  snapshots,
  set,
  loaded,
  failure,
}: {
  snapshots: SnapshotSales[];
  set: string;
  loaded: boolean;
  failure: ReactNode;
}) {
  const [view, setView] = useState<View>("totals");
  const totals = useMemo(() => mergeSnapshotCards(snapshots), [snapshots]);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-brand-label">
            <ShoppingBag className="h-4 w-4" />
          </span>
          <h2 className="font-display text-base font-extrabold text-fg">O que está vendendo</h2>
          <span className="text-xs text-slate-500">
            · {view === "totals" ? "mais vendidas no período, por valor" : "cartas vendidas em cada leitura"}
          </span>
        </div>
        <ToggleGroup
          value={view}
          onChange={(v) => isView(v) && setView(v)}
          options={[
            { value: "totals", label: "Total" },
            { value: "snapshot", label: "Por leitura" },
          ]}
        />
      </div>

      {!loaded ? (
        <div className="sticker sticker-sm rounded-[12px] bg-panel px-4 py-10 text-center text-sm text-slate-500">
          Carregando as vendas…
        </div>
      ) : failure ? (
        failure
      ) : view === "totals" ? (
        totals.length === 0 ? (
          <Empty />
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
            {totals.map((c) => (
              <SoldCardTile key={`${c.set ?? ""}${c.number}`} card={c} set={set} />
            ))}
          </div>
        )
      ) : (
        <SalesBySnapshot snapshots={snapshots} set={set} />
      )}
    </section>
  );
}

function Empty() {
  return (
    <div className="flex flex-col items-center gap-2 sticker sticker-sm rounded-[12px] bg-raised py-12 text-center">
      <p className="font-medium text-slate-300">Nenhuma venda neste período ainda</p>
      <p className="max-w-md text-sm text-slate-500">
        As vendas são deduzidas da queda de estoque de cada loja de um dia para o outro: aparecem quando
        há pelo menos duas leituras no período escolhido.
      </p>
    </div>
  );
}
