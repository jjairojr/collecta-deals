import { Coins, ShoppingBag, Store, TrendingDown, TrendingUp } from "lucide-react";
import type { CardTrend } from "../api";
import { brl0 } from "../format";
import { KpiValue, type Missing } from "./ui/kpi";

function cleanName(n: string): string {
  return n.replace(/\s*\([^)]*\)\s*$/, "");
}

function Kpi({
  icon,
  label,
  value,
  sub,
  missing,
  tone = "slate",
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
  missing?: Missing;
  tone?: "slate" | "emerald" | "sky";
}) {
  const valueTone =
    tone === "emerald" ? "text-emerald-300" : tone === "sky" ? "text-brand-label" : "text-fg";
  return (
    <div className="sticker flex items-center gap-3 rounded-[14px] bg-panel p-4">
      <div className="hidden h-10 w-10 shrink-0 items-center justify-center sm:flex rounded-[8px] border-2 border-outline bg-brand text-white">
        {icon}
      </div>
      <div className="min-w-0">
        <div className="font-pixel text-[8px] uppercase leading-[1.5] text-brand-label">{label}</div>
        <KpiValue value={value} missing={missing} className={`mt-1 text-xl font-bold ${valueTone}`} />
        {sub && !missing && <div className="text-[11px] leading-tight text-slate-500 [overflow-wrap:anywhere]">{sub}</div>}
      </div>
    </div>
  );
}

export default function KpiStrip({
  units,
  revenueBRL,
  storesSelling,
  topMover,
  salesMissing,
  moversMissing,
}: {
  units: number;
  revenueBRL: number;
  storesSelling: number;
  topMover: CardTrend | null;
  salesMissing: Missing;
  moversMissing: Missing;
}) {
  const up = (topMover?.deltaPct ?? 0) >= 0;
  return (
    <div className="grid grid-cols-2 gap-3 max-[259px]:grid-cols-1 lg:grid-cols-4">
      <Kpi
        icon={<Coins className="h-5 w-5" />}
        label="Valor vendido"
        value={brl0(revenueBRL)}
        sub="estimado pela queda do estoque"
        missing={salesMissing}
        tone="emerald"
      />
      <Kpi
        icon={<ShoppingBag className="h-5 w-5" />}
        label="Unidades vendidas"
        value={units.toLocaleString("pt-BR")}
        missing={salesMissing}
        tone="sky"
      />
      <Kpi
        icon={<Store className="h-5 w-5" />}
        label="Lojas vendendo"
        value={storesSelling.toLocaleString("pt-BR")}
        missing={salesMissing}
      />
      <Kpi
        icon={up ? <TrendingUp className="h-5 w-5" /> : <TrendingDown className="h-5 w-5" />}
        label="Maior variação"
        value={topMover ? `${up ? "+" : ""}${Math.round(topMover.deltaPct)}%` : "—"}
        sub={topMover ? cleanName(topMover.name) : "nenhum preço mudou"}
        missing={moversMissing}
        tone={topMover ? (up ? "emerald" : "slate") : "slate"}
      />
    </div>
  );
}
