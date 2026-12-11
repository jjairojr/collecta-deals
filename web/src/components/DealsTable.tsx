import { useEffect } from "react";
import { BadgeCheck } from "lucide-react";
import { dealSelection, type Deal } from "../api";
import { brl, pct, usd } from "../format";
import { useSelection } from "../selection";
import { Badge, type BadgeProps } from "./ui/badge";
import { Checkbox } from "./ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { BrSupply, UsTrust } from "./DealDepth";

const rarityVariant: Record<string, BadgeProps["variant"]> = {
  L: "amber",
  SEC: "fuchsia",
  SR: "violet",
  R: "sky",
  UC: "emerald",
  C: "default",
  P: "rose",
};

function RarityBadge({ rarity }: { rarity: string }) {
  return <Badge variant={rarityVariant[rarity] ?? "default"}>{rarity || "—"}</Badge>;
}

function marginColor(margin: number): string {
  if (margin >= 100) return "text-emerald-400";
  if (margin >= 30) return "text-emerald-300";
  if (margin >= 0) return "text-amber-300";
  return "text-rose-400";
}

function sourceLabel(source: string): string {
  if (source.startsWith("liga")) return "Liga";
  if (source === "mypcards") return "MYP";
  return "BR";
}

export default function DealsTable({ deals, showDepth = true }: { deals: Deal[]; showDepth?: boolean }) {
  const { has, toggle, backfill } = useSelection();
  useEffect(() => {
    backfill(deals.map(dealSelection).filter((c): c is NonNullable<typeof c> => c !== null));
  }, [deals, backfill]);
  return (
    <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel">
      <Table className="min-w-[1040px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="px-3"></TableHead>
            <TableHead>Número</TableHead>
            <TableHead>Nome</TableHead>
            <TableHead>Raridade</TableHead>
            <TableHead className="text-right">Brasil</TableHead>
            {showDepth && <TableHead>Oferta no Brasil</TableHead>}
            <TableHead className="text-right">Compra (US$)</TableHead>
            <TableHead className="text-right">Venda (US$)</TableHead>
            <TableHead>Anúncios nos EUA</TableHead>
            <TableHead className="text-right">Margem</TableHead>
            <TableHead className="text-right">Lucro</TableHead>
            <TableHead className="text-right">Abrir</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {deals.map((d) => {
            const pick = dealSelection(d);
            return (
            <TableRow key={`${d.number}-${d.tcgUrl}`}>
              <TableCell className="px-3 py-2.5">
                {pick && (
                  <Checkbox
                    accent="emerald"
                    checked={has(pick.set, pick.number)}
                    onChange={() => toggle(pick)}
                  />
                )}
              </TableCell>
              <TableCell className="whitespace-nowrap font-mono text-xs text-slate-300">
                <span className="flex items-center gap-1">
                  {d.set && <span className="text-slate-500">{d.set} ·</span>}
                  {d.number}
                  {showDepth && d.verified && (
                    <BadgeCheck
                      className="h-3.5 w-3.5 text-emerald-400"
                      aria-label="Estoque conferido"
                    />
                  )}
                </span>
              </TableCell>
              <TableCell className="text-slate-100">{d.name}</TableCell>
              <TableCell>
                <RarityBadge rarity={d.rarity} />
                {d.variant && d.variant !== "Normal" ? (
                  <span className="ml-1 text-xs text-slate-500">{d.variant}</span>
                ) : null}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums text-slate-300">
                {brl(d.lowBRL)}
              </TableCell>
              {showDepth && (
                <TableCell className="whitespace-nowrap">
                  <BrSupply copies={d.brCopies} sellers={d.brSellers} />
                </TableCell>
              )}
              <TableCell className="whitespace-nowrap text-right tabular-nums text-slate-400">
                {usd(d.buyUSD)}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right tabular-nums text-slate-100">
                {usd(d.sellUSD)}
              </TableCell>
              <TableCell className="whitespace-nowrap">
                <UsTrust listings={d.usListings} qty={d.usQty} />
              </TableCell>
              <TableCell
                className={`whitespace-nowrap text-right font-semibold tabular-nums ${marginColor(d.marginPct)}`}
              >
                {pct(d.marginPct)}
              </TableCell>
              <TableCell
                className={`whitespace-nowrap text-right tabular-nums ${d.profitUSD >= 0 ? "text-emerald-300" : "text-rose-400"}`}
              >
                {usd(d.profitUSD)}
              </TableCell>
              <TableCell className="whitespace-nowrap text-right">
                <div className="flex justify-end gap-1.5">
                  <a
                    href={d.tcgUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-[8px] border-2 border-outline bg-sky-500/15 px-2 py-1 text-xs font-bold text-sky-300 hover:bg-sky-500/25"
                  >
                    TCG
                  </a>
                  <a
                    href={d.buyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-[8px] border-2 border-outline bg-emerald-500/15 px-2 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-500/25"
                  >
                    {sourceLabel(d.source)}
                  </a>
                </div>
              </TableCell>
            </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
