import { useState } from "react";
import { ChevronDown, Clock } from "lucide-react";
import { getLatestSnapshot, getRecentSnapshots } from "../api";
import { fullStamp, hasTime, stampLabel, timeAgo } from "../format";
import { cn } from "../lib/utils";
import { useLoad } from "../useLoad";

const recent = () => getRecentSnapshots(12);

export default function SnapshotIndicator() {
  const latest = useLoad(getLatestSnapshot);
  const recents = useLoad(recent);
  const [open, setOpen] = useState(false);
  const dates = recents.data?.dates ?? [];
  const capturedAt = latest.data && hasTime(latest.data.capturedAt) ? latest.data.capturedAt : "";
  const stamp = capturedAt
    ? fullStamp(capturedAt)
    : latest.data
      ? stampLabel(latest.data.date) || "nunca"
      : latest.error
        ? "não carregou"
        : "…";

  const toggle = () => {
    if (!open) {
      void latest.load();
      void recents.load();
    }
    setOpen((o) => !o);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={toggle}
        aria-label={`Leitura${/^\d/.test(stamp) ? " de " : ": "}${stamp}${capturedAt ? `, ${timeAgo(capturedAt)}` : ""}`}
        className="flex whitespace-nowrap items-center gap-2 rounded-[8px] border-2 border-outline bg-panel px-3 py-1.5 transition-colors hover:bg-raised max-sm:h-11 max-[259px]:w-11 max-[259px]:justify-center max-[259px]:px-0"
      >
        <Clock className="h-3.5 w-3.5 text-brand-label" />
        <span className="hidden font-pixel text-[9px] uppercase text-brand-label sm:inline">
          Leitura
        </span>
        <span className={cn("text-sm font-semibold tabular-nums text-slate-200 max-[259px]:hidden", capturedAt && "hidden sm:inline")}>
          {stamp}
        </span>
        {capturedAt && <span className="text-xs text-slate-400 max-[259px]:hidden sm:text-[10px] sm:text-slate-500">{timeAgo(capturedAt)}</span>}
        <ChevronDown
          className={`h-3 w-3 text-slate-500 transition-transform max-[259px]:hidden ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <>
          <button
            type="button"
            aria-hidden
            tabIndex={-1}
            className="fixed inset-0 z-10 cursor-default"
            onClick={() => setOpen(false)}
          />
          <div className="absolute right-0 z-20 mt-1 w-56 sticker sticker-sm rounded-[12px] bg-panel">
            <div className="border-b-2 border-outline px-3 py-2 font-pixel text-[9px] uppercase text-brand-label">
              Leituras recentes
            </div>
            {dates.length === 0 ? (
              <div className="px-3 py-3 text-sm text-slate-500">
                {recents.data ? "Nenhuma leitura ainda" : recents.error ? "Não carregou as leituras." : "Carregando…"}
              </div>
            ) : (
              <ul className="max-h-72 overflow-y-auto py-1">
                {dates.map((d, i) => (
                  <li
                    key={d}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 text-sm hover:bg-raised/70"
                  >
                    <span className="tabular-nums text-slate-200">{stampLabel(d)}</span>
                    {i === 0 && (
                      <span className="rounded-[6px] border-2 border-outline bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                        atual
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
