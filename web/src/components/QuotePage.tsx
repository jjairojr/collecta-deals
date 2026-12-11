import { useCallback, useEffect, useRef, useState } from "react";
import EmptyState from "./EmptyState";
import { ArrowLeft, Check, Copy, ExternalLink, FileText, Plus, Trash2 } from "lucide-react";
import {
  createQuote,
  deleteQuote,
  gameHasDeals,
  getGame,
  getQuote,
  listQuotes,
  tcgProductURL,
  updateQuote,
  type Quote,
  type QuoteItem,
  type QuoteMarket,
  type QuoteMatch,
} from "../api";
import { brl0, brl2, timeAgo, usd } from "../format";
import { blendedPercent, percentText } from "../percent";
import { quoteChanges } from "../quoteChanges";
import { StaleContext, useListReader, useStale } from "../staleList";
import { unsavedLabel, useUnsaved } from "../unsaved";
import { useCardSearch } from "../useCardSearch";
import { useCopy } from "../useCopy";
import { useWrite } from "../useWrite";
import CardArt from "./CardArt";
import CopyByHand from "./CopyByHand";
import LoadError from "./LoadError";
import SearchNotice from "./SearchNotice";
import StaleNotice from "./StaleNotice";
import WriteError from "./WriteError";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { ConfirmDialog } from "./ui/confirm";
import { Input } from "./ui/input";
import { PriceInput } from "./ui/money-input";
import { PercentInput } from "./ui/percent-input";
import { CountInput } from "./ui/qty-input";
import { ToggleGroup } from "./ui/toggle-group";

const isBRGame = () => !gameHasDeals(getGame());

const pctPresets = [
  { value: "50", label: "50%" },
  { value: "60", label: "60%" },
  { value: "70", label: "70%" },
  { value: "100", label: "100%" },
];

const marketOptions = [
  { value: "tcg", label: "TCGplayer" },
  { value: "liga", label: "Liga" },
];

function quoteTotal(items: QuoteItem[]): number {
  return items.reduce((sum, it) => sum + it.unitBRL * it.qty, 0);
}

function effPct(it: QuoteItem, pct: number): number {
  const own = it.pct ?? 0;
  return own === 0 ? pct : own;
}

function quoteOffer(items: QuoteItem[], pct: number): number {
  return items.reduce((sum, it) => sum + (it.unitBRL * it.qty * effPct(it, pct)) / 100, 0);
}

function blendedPct(items: QuoteItem[], pct: number): number {
  return blendedPercent(
    items.map((it) => ({ value: it.unitBRL * it.qty, pct: effPct(it, pct) })),
    pct,
  );
}

function seedUnitBRL(
  market: QuoteMarket,
  ligaLowBRL: number | undefined,
  marketUSD: number | undefined,
  fxRate: number,
): number {
  const tcgBRL = marketUSD && fxRate > 0 ? marketUSD / fxRate : 0;
  const ligaBRL = ligaLowBRL ?? 0;
  if (market === "liga") {
    return Math.round(ligaBRL > 0 ? ligaBRL : tcgBRL);
  }
  return Math.round(tcgBRL > 0 ? tcgBRL : ligaBRL);
}

export function buildQuoteText(q: Quote): string {
  const lines = [`🏴‍☠️ Orçamento — ${q.name}`];
  lines.push("", "Tenho interesse nas seguintes cartas (NM / Inglês):", "");
  for (const it of q.items) {
    const label = it.name.includes(it.number) ? it.name : `${it.name} (${it.number})`;
    const pct = effPct(it, q.pct);
    const offerUnit = Math.round((it.unitBRL * pct) / 100);
    if (it.qty > 1) {
      lines.push(`• ${label} ×${it.qty} — ${brl0(offerUnit)}/un = ${brl0(offerUnit * it.qty)} (${percentText(pct)}%)`);
    } else {
      lines.push(`• ${label} — ${brl0(offerUnit)} (${percentText(pct)}%)`);
    }
  }
  const total = quoteTotal(q.items);
  const offer = quoteOffer(q.items, q.pct);
  const blended = blendedPct(q.items, q.pct);
  lines.push("");
  if (blended < 100) {
    lines.push(`Valor de mercado: ${brl0(total)}`);
  }
  lines.push(`💰 Total oferta (${percentText(blended)}%): ${brl0(offer)}`);
  lines.push("💸 Pago à vista no PIX, na hora!");
  return lines.join("\n");
}

export default function QuotePage() {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [loaded, setLoaded] = useState(false);
  const { error, stale, load, saved } = useListReader(
    listQuotes,
    (r) => {
      setQuotes(r.quotes);
      setLoaded(true);
    },
    "Tente de novo em instantes.",
  );
  const [editing, setEditing] = useState<Quote | null>(null);
  // Salvou com o orçamento aberto: ao voltar, a lista ainda é a de antes.
  const wrote = useRef(false);

  useEffect(() => {
    load();
  }, [load]);

  if (editing) {
    return (
      <QuoteEditor
        quote={editing}
        onBack={() => {
          setEditing(null);
          void (wrote.current ? saved("list") : load());
          wrote.current = false;
        }}
        onSaved={(q) => {
          wrote.current = true;
          setEditing(q);
        }}
      />
    );
  }

  return (
    <StaleContext.Provider value={stale}>
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="mt-1 max-w-2xl text-sm text-slate-400">
            Monte orçamentos de compra de coleções: pesquise as cartas, ajuste quantidades e
            preços, escolha quanto pagar e copie a oferta pronta pro WhatsApp.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() =>
            setEditing({
              id: "",
              name: "",
              pct: 60,
              items: [],
              createdAt: "",
              updatedAt: "",
            })
          }
        >
          <Plus /> Novo orçamento
        </Button>
      </div>

      {error && <LoadError onRetry={load}>{`Não carregou os orçamentos. ${error}`}</LoadError>}

      <StaleNotice at="list" />

      {!loaded ? (
        !error && <Panel>Carregando orçamentos…</Panel>
      ) : quotes.length === 0 ? (
        <Panel>Nenhum orçamento salvo. Clique em “Novo orçamento” pra montar o primeiro.</Panel>
      ) : (
        <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel">
          <table className="w-full text-sm">
            <thead>
              <tr className="font-pixel border-b-2 border-outline bg-raised text-left text-[8px] uppercase text-brand-label">
                <th className="w-full px-3 py-2 font-bold">Orçamento</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">Cartas</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">Mercado</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">Oferta</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">Atualizado</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {quotes.map((q) => {
                const total = quoteTotal(q.items);
                const units = q.items.reduce((sum, it) => sum + it.qty, 0);
                return (
                  <tr key={q.id} className="border-b-2 border-outline/15 last:border-0 hover:bg-raised/70">
                    <td className="w-full max-w-0 px-3 py-2">
                      <button
                        onClick={() => setEditing(q)}
                        disabled={stale !== null}
                        className="flex w-full min-w-0 items-center gap-2 text-left font-medium text-slate-100 hover:text-sky-300 disabled:opacity-50"
                      >
                        <FileText className="h-4 w-4 shrink-0 text-slate-500" />
                        <span className="truncate">{q.name}</span>
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">
                      {units}
                      <span className="text-slate-500"> un</span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">{brl0(total)}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-emerald-300">
                      {brl0(quoteOffer(q.items, q.pct))}
                      <span className="ml-1 text-[10px] font-normal text-slate-500">
                        {percentText(blendedPct(q.items, q.pct))}%
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right text-xs text-slate-500">{timeAgo(q.updatedAt)}</td>
                    <td className="px-3 py-2">
                      <div className="flex justify-end">
                        <DeleteQuoteButton quote={q} onDeleted={() => saved("list")} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
    </StaleContext.Provider>
  );
}

function DeleteQuoteButton({ quote, onDeleted }: { quote: Quote; onDeleted: () => Promise<void> }) {
  const { busy, failed, write } = useWrite();
  const stale = useStale();
  const remove = () => {
    if (confirm(`Excluir o orçamento "${quote.name}"?`)) {
      write(async () => {
        await deleteQuote(quote.id);
        await onDeleted();
      });
    }
  };
  return (
    <div className="flex flex-col items-end">
      <button
        onClick={remove}
        disabled={busy || stale}
        className="rounded-[8px] border-2 border-outline bg-panel p-1.5 text-slate-400 hover:bg-rose-950/40 hover:text-rose-300 disabled:opacity-50"
        title="Excluir"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
      <WriteError className="mt-1 w-[220px] text-right">{failed}</WriteError>
    </div>
  );
}

function QuoteEditor({
  quote,
  onBack,
  onSaved,
}: {
  quote: Quote;
  onBack: () => void;
  onSaved: (q: Quote) => void;
}) {
  const brOnlyGame = isBRGame();
  const [name, setName] = useState(quote.name);
  const [pct, setPct] = useState(quote.pct);
  const savedMarket: QuoteMarket = brOnlyGame || quote.market === "liga" ? "liga" : "tcg";
  const [market, setMarket] = useState<QuoteMarket>(savedMarket);
  const [items, setItems] = useState<QuoteItem[]>(quote.items);
  const [fxRate, setFxRate] = useState(quote.fxRate ?? 0);
  const { busy: saving, failed, write } = useWrite();
  const { copied, refused, copy } = useCopy();
  const changes = quoteChanges({ ...quote, market: savedMarket }, { name, pct, market, items });
  useUnsaved(changes);
  const [leaving, setLeaving] = useState(false);
  const stay = useCallback(() => setLeaving(false), []);

  const total = quoteTotal(items);
  const offer = quoteOffer(items, pct);
  // Enquanto uma quantidade, um preço ou uma porcentagem não dá para entender, não há
  // total: nem salva nem copia.
  const unreadable = Number.isNaN(pct) || items.some((it) => Number.isNaN(it.qty * it.unitBRL * effPct(it, pct)));
  const brOnly = brOnlyGame;

  useEffect(() => {
    const missing = quote.items.filter((it) => !it.productID && !it.ligaUrl);
    if (missing.length === 0) {
      return;
    }
    let current = true;
    Promise.all(
      missing.map((it) =>
        getQuote(it.number || it.name, 50)
          .then((r) => r.matches.find((m) => m.number === it.number && m.name === it.name))
          .catch(() => undefined),
      ),
    ).then((found) => {
      if (!current) {
        return;
      }
      setItems((prev) =>
        prev.map((it) => {
          const m = found.find((f) => f && f.number === it.number && f.name === it.name);
          if (!m) {
            return it;
          }
          return {
            ...it,
            ligaUrl: it.ligaUrl ?? m.ligaUrl,
            productID: it.productID ?? m.productID,
          };
        }),
      );
    });
    return () => {
      current = false;
    };
  }, [quote]);

  const save = () =>
    write(async () => {
      const body = { name, pct, market, fxRate, items, notes: quote.notes };
      const saved = quote.id ? await updateQuote(quote.id, body) : await createQuote(body);
      // Sem nome, o servidor põe a data.
      setName((typed) => (typed === name ? saved.name : typed));
      onSaved(saved);
    });

  const offerText = buildQuoteText({ ...quote, name: name || "lote", pct, items });

  const addItem = (m: QuoteMatch, fx: number) => {
    setFxRate(fx);
    setItems((prev) => {
      const idx = prev.findIndex((it) => it.number === m.number && it.name === m.name);
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, qty: (it.qty || 0) + 1 } : it));
      }
      return [
        ...prev,
        {
          number: m.number,
          name: m.name,
          set: m.set,
          variant: m.variant,
          qty: 1,
          unitBRL: seedUnitBRL(market, m.ligaLowBRL, m.marketUSD, fx),
          marketUSD: m.marketUSD,
          ligaLowBRL: m.ligaLowBRL,
          ligaAvgBRL: m.ligaAvgBRL,
          ligaUrl: m.ligaUrl,
          productID: m.productID,
        },
      ];
    });
  };

  const changeMarket = (next: QuoteMarket) => {
    setMarket(next);
    setItems((prev) =>
      prev.map((it) => ({
        ...it,
        unitBRL: seedUnitBRL(next, it.ligaLowBRL, it.marketUSD, fxRate),
      })),
    );
  };

  const patchItem = (idx: number, patch: Partial<QuoteItem>) => {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const removeItem = (idx: number) => {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-start gap-3">
          <Button variant="ghost" className="sm:mt-5" onClick={() => (changes > 0 ? setLeaving(true) : onBack())} title="Voltar pra lista">
            <ArrowLeft /> Voltar
          </Button>
          <Field label="Nome do orçamento">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ex: lote do João 10/07"
              className="w-64"
            />
          </Field>
          <Field label="Quanto pagar (% do mercado)">
            <div className="flex items-center gap-2">
              <PercentInput value={pct} onChange={setPct} label="Quanto pagar, em % do mercado" className="w-20" />
              <ToggleGroup value={String(pct)} onChange={(v) => setPct(Number(v))} options={pctPresets} />
            </div>
            <span className="text-xs text-slate-400">
              Pagando {Number.isNaN(pct) ? "—" : Number.isInteger(pct) ? brl0(pct) : brl2(pct)} a cada R$ 100
            </span>
          </Field>
          {!brOnly && (
            <Field label="Mercado base">
              <ToggleGroup
                value={market}
                onChange={(v) => changeMarket(v === "liga" ? "liga" : "tcg")}
                options={marketOptions}
              />
            </Field>
          )}
        </div>
        <Button variant="primary" className="sm:mt-5" onClick={save} disabled={saving || unreadable}>
          {saving ? "Salvando…" : quote.id ? "Salvar alterações" : "Salvar orçamento"}
        </Button>
      </div>

      <WriteError className="text-right">{failed}</WriteError>

      <CardSearch onPick={addItem} brOnly={brOnly} />

      {items.length === 0 ? (
        <Panel>Pesquise uma carta acima pra começar o orçamento.</Panel>
      ) : (
        <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel">
          <table className="w-full text-sm">
            <thead>
              <tr className="font-pixel border-b-2 border-outline bg-raised text-left text-[8px] uppercase text-brand-label">
                <th className="w-full px-3 py-2 font-bold">Carta</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">Qtd</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">Liga R$</th>
                {!brOnly && <th className="whitespace-nowrap px-3 py-2 text-right font-bold">TCG</th>}
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">Unitário R$</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">%</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">Total</th>
                <th className="whitespace-nowrap px-3 py-2 text-right font-bold">Oferta</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {items.map((it, idx) => (
                <tr key={`${it.number}-${it.name}`} className="border-b-2 border-outline/15 last:border-0 hover:bg-raised/70">
                  <td className="w-full max-w-0 px-3 py-2">
                    <div className="flex items-center gap-2">
                      <CardArt set={it.set} number={it.number} name={it.name} productID={it.productID} className="h-12 w-[34px] shrink-0 rounded" />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-slate-100" title={it.name}>
                          {it.name}
                        </div>
                        <div className="flex items-center gap-1.5 font-mono text-[10px] text-slate-500">
                          {it.number}
                          {it.variant && <Badge variant="sky">{it.variant}</Badge>}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="ml-auto w-20">
                      <CountInput
                        value={it.qty}
                        onChange={(qty) => patchItem(idx, { qty })}
                        label={`Quantidade de ${it.name}`}
                        className="w-full text-right"
                      />
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">
                    {it.ligaLowBRL ? brl0(it.ligaLowBRL) : "—"}
                    {it.ligaAvgBRL ? (
                      <div className="whitespace-nowrap text-[10px] text-slate-500">méd {brl0(it.ligaAvgBRL)}</div>
                    ) : null}
                  </td>
                  {!brOnly && (
                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300">
                      {it.marketUSD ? usd(it.marketUSD) : "—"}
                      {it.marketUSD && fxRate > 0 ? (
                        <div className="whitespace-nowrap text-[10px] text-slate-500">≈ {brl0(it.marketUSD / fxRate)}</div>
                      ) : null}
                    </td>
                  )}
                  <td className="px-3 py-2 text-right">
                    <div className="ml-auto w-24">
                      <PriceInput
                        value={it.unitBRL}
                        onChange={(unitBRL) => patchItem(idx, { unitBRL })}
                        zeroText="0"
                        className="w-full text-right"
                        aria-label={`Preço unitário de ${it.name}`}
                      />
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="ml-auto w-20">
                      <PercentInput
                        value={it.pct ?? 0}
                        onChange={(own) => patchItem(idx, { pct: own })}
                        follows={pct}
                        label={`Porcentagem de ${it.name}`}
                        className="w-20 text-right"
                      />
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums text-slate-200">
                    {Number.isNaN(it.qty * it.unitBRL) ? "—" : brl0(it.unitBRL * it.qty)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-emerald-300">
                    {Number.isNaN(it.qty * it.unitBRL * effPct(it, pct)) ? "—" : brl0((it.unitBRL * it.qty * effPct(it, pct)) / 100)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">
                    <div className="flex items-center justify-end gap-1">
                      {it.ligaUrl && (
                        <a
                          href={it.ligaUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 rounded-[8px] border-2 border-outline bg-amber-500/10 px-2 py-1 text-xs font-bold text-amber-300 hover:bg-amber-500/20"
                          title="Ver na Liga"
                        >
                          Liga <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                      {!brOnly && it.productID ? (
                        <a
                          href={tcgProductURL(it.productID)}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center gap-1 rounded-[8px] border-2 border-outline bg-sky-500/10 px-2 py-1 text-xs font-bold text-sky-300 hover:bg-sky-500/20"
                          title="Ver no TCGplayer"
                        >
                          TCG <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : null}
                      <button
                        onClick={() => removeItem(idx)}
                        className="rounded-[8px] border-2 border-outline bg-panel p-1.5 text-slate-400 hover:bg-rose-950/40 hover:text-rose-300"
                        title="Remover"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {items.length > 0 && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                Total mercado
              </div>
              <div className="text-lg font-semibold tabular-nums text-slate-200">{unreadable ? "—" : brl0(total)}</div>
            </div>
            <div>
              <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
                Oferta{unreadable ? "" : ` (${percentText(blendedPct(items, pct))}%)`}
              </div>
              <div className="text-lg font-bold tabular-nums text-emerald-300">{unreadable ? "—" : brl0(offer)}</div>
            </div>
          </div>
          <Button variant="outline" onClick={() => copy(offerText)} disabled={unreadable}>
            {copied ? <Check className="text-emerald-300" /> : <Copy />}
            {copied ? "Copiado!" : "Copiar WhatsApp"}
          </Button>
          {refused === offerText && <CopyByHand text={refused} className="w-full" />}
        </Card>
      )}

      {leaving && (
        <ConfirmDialog
          title={unsavedLabel(changes)}
          confirm="Sair sem salvar"
          cancel="Ficar aqui"
          stayFirst
          onCancel={stay}
          onConfirm={onBack}
        >
          <p>Se você voltar para a lista agora, o que mudou neste orçamento se perde.</p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function CardSearch({
  onPick,
  brOnly,
}: {
  onPick: (m: QuoteMatch, fxRate: number) => void;
  brOnly: boolean;
}) {
  const [query, setQuery] = useState("");
  const { matches, fxRate, nothing, error, retry } = useCardSearch(query, { limit: 50 });

  return (
    <div className="relative">
      <Field label="Adicionar carta (nome ou número)">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ex: Zoro ou OP06-118"
          className="w-full"
        />
      </Field>
      {matches.length > 0 && (
        <ul className="absolute z-10 mt-1 max-h-72 w-full overflow-y-auto sticker sticker-sm rounded-[10px] bg-panel">
          {matches.map((m) => (
            <li key={`${m.number}-${m.name}`}>
              <button
                type="button"
                onClick={() => {
                  onPick(m, fxRate);
                  setQuery("");
                }}
                className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-raised"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <CardArt
                    set={m.set}
                    number={m.number}
                    name={m.name}
                    productID={m.productID}
                    className="h-14 w-[40px] shrink-0 rounded"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-slate-100">{m.name}</span>
                    <span className="font-mono text-[11px] text-slate-500">{m.number}</span>
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3 tabular-nums">
                  <span className="text-slate-400">
                    Liga {m.ligaLowBRL ? brl0(m.ligaLowBRL) : "—"}
                  </span>
                  {!brOnly && (
                    <span className="text-emerald-300">
                      {usd(m.marketUSD)}
                      <span className="ml-1 text-[11px] text-slate-500">≈ {brl0(m.marketBRL)}</span>
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <SearchNotice
        error={error}
        nothing={nothing ? `Nenhuma carta encontrada com “${query.trim()}”.` : null}
        onRetry={retry}
      />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <EmptyState>
      {children}
    </EmptyState>
  );
}
