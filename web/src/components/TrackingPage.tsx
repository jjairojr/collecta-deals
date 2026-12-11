import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getLatestSnapshot,
  getLeaderboard,
  getSalesBySnapshot,
  getTrends,
  triggerCapture,
  type CardTrend,
  type TrendRange,
} from "../api";
import { Boxes, Camera, Clock } from "lucide-react";
import KpiStrip from "./KpiStrip";
import SalesSection from "./SalesSection";
import PriceMovers from "./PriceMovers";
import StoreLeaderboard from "./StoreLeaderboard";
import InventoryPanel from "./InventoryPanel";
import SetSelect, { ALL_SETS } from "./SetSelect";
import { useLoad } from "../useLoad";
import { useSets } from "../useSets";
import { useWrite } from "../useWrite";
import WriteError from "./WriteError";
import { salesTotals } from "../salesutil";
import { fullStamp, hasTime, stampLabel, timeAgo } from "../format";
import LoadError from "./LoadError";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { missingOf } from "./ui/kpi";
import { ToggleGroup } from "./ui/toggle-group";

type Window = "24h" | "7d" | "30d" | "all";

const windowOptions = [
  { value: "24h", label: "24h" },
  { value: "7d", label: "7d" },
  { value: "30d", label: "30d" },
  { value: "all", label: "Tudo" },
];

function isWindow(v: string): v is Window {
  return v === "24h" || v === "7d" || v === "30d" || v === "all";
}

function windowFrom(win: Window, latestKey: string): string {
  if (win === "all" || !latestKey) {
    return "";
  }
  const m = latestKey.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) {
    return "";
  }
  const days = win === "24h" ? 1 : win === "7d" ? 7 : 30;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  dt.setDate(dt.getDate() - days);
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}-${mm}-${dd}`;
}

function moverRange(win: Window): TrendRange {
  return win === "24h" ? "daily" : win === "7d" ? "weekly" : "monthly";
}

const SEALED_SET = "SEALED";

export default function TrackingPage({ mode = "singles" }: { mode?: "singles" | "sealed" }) {
  const isSealed = mode === "sealed";
  const source = useSets();
  const { sets: allSets } = source;
  const sets = useMemo(
    () => (isSealed ? allSets.filter((s) => s === SEALED_SET) : allSets.filter((s) => s !== SEALED_SET)),
    [allSets, isSealed],
  );
  const [set, setSet] = useState(isSealed ? SEALED_SET : ALL_SETS);
  const [win, setWin] = useState<Window>("all");
  const [sort, setSort] = useState<"units" | "revenue">("revenue");
  const { busy: capturing, failed: captureFailed, write } = useWrite();

  const isAll = !isSealed && set === ALL_SETS;
  const latest = useLoad(getLatestSnapshot);
  const capturedAt = latest.data && hasTime(latest.data.capturedAt) ? latest.data.capturedAt : "";

  // O período conta para trás a partir da última captura: sem saber qual é, a conta
  // sairia do histórico inteiro com o rótulo de 7 dias.
  const dateUnknown = win !== "all" && !latest.data;
  const from = windowFrom(win, latest.data?.date ?? "");

  const salesLoad = useLoad(
    useMemo(() => (dateUnknown ? null : () => getSalesBySnapshot(set, from, "")), [set, from, dateUnknown]),
  );
  const storesLoad = useLoad(
    useMemo(
      () => (isAll || dateUnknown ? null : () => getLeaderboard(set, sort, from, "")),
      [set, isAll, sort, from, dateUnknown],
    ),
  );
  const moves = useLoad(useCallback(() => getTrends(set, moverRange(win)), [set, win]));
  const sales = dateUnknown ? latest : salesLoad;
  const ranking = dateUnknown ? latest : storesLoad;
  const snapshots = useMemo(() => salesLoad.data?.snapshots ?? [], [salesLoad.data]);
  const trends = useMemo(() => moves.data?.trends ?? [], [moves.data]);

  useEffect(() => {
    if (sets.length > 0 && set !== ALL_SETS && !sets.includes(set)) {
      setSet(sets[0]);
    }
  }, [sets, set]);

  const onCapture = () =>
    write(async () => {
      await triggerCapture(isSealed);
      await new Promise((done) => window.setTimeout(done, 2000));
      await latest.load();
    });

  const totals = useMemo(() => salesTotals(snapshots), [snapshots]);
  const topMover = useMemo(() => {
    let best: CardTrend | null = null;
    for (const t of trends) {
      if (t.prevBRL > 0 && t.deltaPct !== 0 && (!best || Math.abs(t.deltaPct) > Math.abs(best.deltaPct))) {
        best = t;
      }
    }
    return best;
  }, [trends]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-base font-extrabold text-fg">
          {isSealed ? "Produtos selados" : "Pulso do mercado"}
        </h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">
          {isSealed
            ? "Caixas de booster, boosters e decks — unidades vendidas e variação de preço, deduzidas das leituras de cada loja."
            : "O que está saindo — unidades vendidas e variação de preço, deduzidas das leituras diárias de cada loja."}
        </p>
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex flex-wrap items-center gap-3">
          {!isSealed && <SetSelect source={source} sets={sets} value={set} onChange={setSet} allowAll />}
          <div className="flex items-center gap-2">
            <span className="font-pixel text-[9px] uppercase text-brand-label">
              Período
            </span>
            <ToggleGroup value={win} onChange={(v) => isWindow(v) && setWin(v)} options={windowOptions} />
          </div>
          {isAll && sets.length > 0 && (
            <span className="rounded-[8px] border-2 border-outline bg-panel px-3 py-1.5 text-xs text-slate-400">
              <span className="font-semibold text-slate-200">{sets.length}</span> {sets.length === 1 ? "coleção somada" : "coleções somadas"}
            </span>
          )}
          {isSealed && (
            <span className="rounded-[8px] border-2 border-outline bg-panel px-3 py-1.5 text-xs text-slate-400">
              Caixas · boosters · decks
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 rounded-[8px] border-2 border-outline bg-panel px-3 py-1.5">
            <Clock className="h-3.5 w-3.5 text-brand-label" />
            <span className="font-pixel text-[9px] uppercase text-brand-label">
              Última leitura
            </span>
            {capturedAt ? (
              <>
                <span className="text-sm font-semibold tabular-nums text-slate-200">
                  {fullStamp(capturedAt)}
                </span>
                <span className="text-[10px] text-slate-500">{timeAgo(capturedAt)}</span>
              </>
            ) : (
              <span className={`text-sm font-semibold ${latest.error ? "text-rose-300" : "text-slate-400"}`}>
                {latest.error ? "não carregou" : latest.data ? stampLabel(latest.data.date) || "nunca" : "…"}
              </span>
            )}
          </div>
          <Button onClick={onCapture} disabled={capturing}>
            <Camera className={capturing ? "animate-pulse" : ""} />
            {capturing ? "Lendo…" : "Ler agora"}
          </Button>
        </div>
        <WriteError className="w-full text-right">{captureFailed}</WriteError>
      </Card>

      <KpiStrip
        units={totals.units}
        revenueBRL={totals.revenueBRL}
        storesSelling={totals.storesSelling}
        topMover={topMover}
        salesMissing={missingOf(sales.data !== null, sales.error !== null)}
        moversMissing={missingOf(moves.data !== null, moves.error !== null)}
      />

      <SalesSection
        snapshots={snapshots}
        set={set}
        loaded={!sales.loading}
        failure={
          sales.error && <LoadError onRetry={sales.load}>{`Não carregou as vendas do mercado. ${sales.error}`}</LoadError>
        }
      />

      <PriceMovers
        trends={trends}
        prevDate={moves.data?.prevDate ?? ""}
        set={set}
        loaded={!moves.loading}
        failure={
          moves.error && <LoadError onRetry={moves.load}>{`Não carregou a variação de preço. ${moves.error}`}</LoadError>
        }
      />

      {!isAll && (
        <section className="space-y-3">
          <StoreLeaderboard
            stores={storesLoad.data?.stores ?? []}
            loaded={ranking.data !== null}
            failure={
              ranking.error && (
                <LoadError onRetry={ranking.load}>{`Não carregou o ranking das lojas. ${ranking.error}`}</LoadError>
              )
            }
            sort={sort}
            onSortChange={setSort}
          />
        </section>
      )}

      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <span className="text-brand-label">
            <Boxes className="h-4 w-4" />
          </span>
          <h2 className="font-display text-base font-extrabold text-fg">Estoque das lojas</h2>
          <span className="text-xs text-slate-500">· quem tem o quê, e as cartas mais caras</span>
        </div>
        <InventoryPanel key={set} set={set} />
      </section>
    </div>
  );
}
