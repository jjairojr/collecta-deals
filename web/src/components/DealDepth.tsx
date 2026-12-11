import { AlertTriangle, Layers, Store } from "lucide-react";

// UsTrust turns the US comparison price from a bare number into a trust signal:
// how many gold-star NM listings back the live floor. One listing is an outlier,
// not a market; many listings mean the gap you see is real. Zero = the card was
// not live-priced (e.g. an arbitrary search result), shown as unknown, never fake.
export function UsTrust({ listings, qty }: { listings: number; qty: number }) {
  if (listings <= 0) {
    return <span className="text-[11px] text-slate-600">Anúncios nos EUA —</span>;
  }
  const thin = listings === 1;
  const deep = listings >= 5;
  const tone = thin
    ? "text-amber-300 bg-amber-500/15"
    : deep
      ? "text-emerald-300 bg-emerald-500/15"
      : "text-sky-300 bg-sky-500/15";
  return (
    <span
      title={`Piso dos EUA com ${listings} anúncio${listings === 1 ? "" : "s"} NM de vendedor estrela dourada${
        qty > 0 ? `, ${qty} cópias à venda` : ""
      }${thin ? " — um só vendedor, desconfie da diferença" : ""}`}
      className={`inline-flex items-center gap-1 rounded-[8px] border-2 border-outline px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${tone}`}
    >
      {thin ? <AlertTriangle className="h-3 w-3" /> : <Layers className="h-3 w-3" />}
      {thin ? "só 1 anúncio nos EUA" : `${listings} anúncios nos EUA`}
    </span>
  );
}

// BrSupply shows how much stock actually sits at the Brazil floor: copies at the
// floor price and distinct sellers. It answers "one lucky flip or real supply I can
// load up on". Zero sellers = stock not verified (unknown).
export function BrSupply({ copies, sellers }: { copies: number; sellers: number }) {
  if (sellers <= 0) {
    return <span className="text-[11px] text-slate-600">Oferta no Brasil —</span>;
  }
  const single = copies <= 1 && sellers <= 1;
  return (
    <span
      title={`${copies} cópia${copies === 1 ? "" : "s"} no piso do Brasil, em ${sellers} vendedor${
        sellers === 1 ? "" : "es"
      }${single ? " — uma unidade só, não um lote" : ""}`}
      className={`inline-flex items-center gap-1 text-[11px] tabular-nums ${
        single ? "text-amber-300" : "text-slate-400"
      }`}
    >
      <Store className="h-3 w-3" />
      {copies > 0 ? `${copies} no piso` : "em estoque"} · {sellers} vendedor{sellers === 1 ? "" : "es"}
    </span>
  );
}
