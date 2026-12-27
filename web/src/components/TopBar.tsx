import { RefreshCw } from "lucide-react";
import type { Status } from "../api";
import { brandFor } from "../brand";
import { timeAgo } from "../format";
import { useWrite } from "../useWrite";
import { Button } from "./ui/button";
import { SidebarMobileTrigger } from "./ui/sidebar";
import SnapshotIndicator from "./SnapshotIndicator";
import WriteError from "./WriteError";

function StatPill({ label, value, sub, live }: { label: string; value: string; sub?: string; live?: boolean }) {
  return (
    <div className="pill pill-sm flex items-center gap-2 bg-panel px-3 py-1.5">
      {live !== undefined && (
        <span className={`h-2 w-2 rounded-full border border-outline ${live ? "animate-pulse bg-amber-400" : "bg-emerald-400"}`} />
      )}
      <span className="font-pixel text-[8px] uppercase text-brand-label">{label}</span>
      <span className="text-sm font-bold tabular-nums text-fg">{value}</span>
      {sub && <span className="text-[10px] text-slate-500">{sub}</span>}
    </div>
  );
}

export default function TopBar({
  game,
  status,
  onRefresh,
  dealsEnabled,
}: {
  game: string;
  status: Status | null;
  onRefresh: () => Promise<void>;
  dealsEnabled: boolean;
}) {
  const refreshing = status?.refreshing ?? false;
  const brand = brandFor(game);
  const BrandIcon = brand.icon;
  const { busy, failed, write } = useWrite();

  return (
    <header className="sticky top-0 z-30 border-b-4 border-outline bg-page px-4 max-[259px]:px-2 sm:px-6">
      <div className="flex h-[60px] items-center gap-3 max-[259px]:gap-1">
        <SidebarMobileTrigger className="shrink-0" />
        <div className="flex min-w-0 items-center gap-2 max-[259px]:hidden lg:hidden">
          <div className="sticker sticker-sm flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-royal">
            <BrandIcon className="h-4 w-4 text-white" />
          </div>
          <span className="truncate font-display text-sm font-extrabold text-fg">{brand.title}</span>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2 max-[259px]:gap-1">
          {dealsEnabled && status && (
            <>
              <div className="hidden sm:block">
                <StatPill label="Câmbio" value={status.fxRate ? status.fxRate.toFixed(4) : "—"} sub="BRL→USD" />
              </div>
              <div className="hidden md:block">
                <StatPill
                  live={refreshing}
                  label={refreshing ? "Sincronizando" : "Atualizado"}
                  value={refreshing ? "…" : timeAgo(status.updatedAt)}
                />
              </div>
            </>
          )}
          <SnapshotIndicator />
          {dealsEnabled && (
            <Button variant="accent" size="sm" className="max-sm:h-11 max-[259px]:w-11 max-[259px]:px-0" aria-label="Atualizar ofertas" onClick={() => write(onRefresh)} disabled={refreshing || busy}>
              <RefreshCw className={refreshing ? "animate-spin" : ""} />
              <span className="hidden sm:inline">{refreshing ? "Atualizando…" : "Atualizar"}</span>
            </Button>
          )}
        </div>
      </div>
      <WriteError className="pb-2 text-right">{failed}</WriteError>
    </header>
  );
}
