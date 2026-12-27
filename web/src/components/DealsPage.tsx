import { useCallback, useEffect, useState, type ReactNode } from "react";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import { LayoutGrid, List, Search, X } from "lucide-react";
import {
  getDeals,
  searchDeals,
  type DealFilters,
  type DealSource,
  type DealsResponse,
  type Status,
} from "../api";
import { fullStamp } from "../format";
import { ligaLabels, searchHints } from "../brand";
import DealsTable from "./DealsTable";
import DealsGrid from "./DealsGrid";
import { Card } from "./ui/card";
import { Input } from "./ui/input";
import { FilterPriceInput, moneyRow } from "./ui/money-input";
import { Select } from "./ui/select";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { ToggleGroup } from "./ui/toggle-group";

const defaultFilters: DealFilters = {
  minMargin: 20,
  minPrice: 100,
  sort: "margin",
  set: "",
  source: "liga",
  limit: 100,
  verifiedOnly: true,
  spOnly: false,
  ignoreMinMargin: false,
};

const marginPresets = [20, 50, 100];

function readSource(): DealSource {
  const value = new URLSearchParams(window.location.search).get("src");
  return value === "mypcards" ? "mypcards" : "liga";
}

// MyP listings carry their stock inline at parse time and are never floor-checked
// per store, so copies/sellers are always zero and every deal is "verified" by
// construction. Both signals are hidden on the MyP tab rather than shown as noise.
function supportsStockDepth(source: DealSource): boolean {
  return source !== "mypcards";
}

export default function DealsPage({
  game,
  status,
  onRetryStatus,
  hasMyP,
}: {
  game: string;
  status: Status | null;
  // Vem preenchido quando o painel não conseguiu ler a situação do servidor.
  onRetryStatus?: () => Promise<void>;
  hasMyP: boolean;
}) {
  const [source, setSourceState] = useState<DealSource>(() => (hasMyP ? readSource() : "liga"));
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [filters, setFilters] = useState<DealFilters>(() => ({
    ...defaultFilters,
    source: hasMyP ? readSource() : "liga",
  }));
  const [resp, setResp] = useState<DealsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setSource = useCallback((next: DealSource) => {
    setSourceState(next);
    setResp(null);
    setFilters((f) => ({
      ...f,
      source: next,
      verifiedOnly: supportsStockDepth(next) ? f.verifiedOnly : false,
    }));
    const params = new URLSearchParams(window.location.search);
    if (next === "liga") {
      params.delete("src");
    } else {
      params.set("src", next);
    }
    const q = params.toString();
    window.history.replaceState(null, "", q ? `?${q}` : window.location.pathname);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(query.trim()), 300);
    return () => window.clearTimeout(id);
  }, [query]);

  const ready = status?.ready ?? false;
  const updatedAt = status?.updatedAt ?? "";

  useEffect(() => {
    if (!ready) {
      return;
    }
    let current = true;
    setLoading(true);
    setError(null);
    const load = debounced ? searchDeals(debounced, filters.source) : getDeals(filters);
    load
      .then((data) => {
        if (current) {
          setResp(data);
        }
      })
      .catch((err: unknown) => {
        if (current) {
          setError(err instanceof Error ? err.message : "Não deu para carregar as ofertas. Tente de novo.");
        }
      })
      .finally(() => {
        if (current) {
          setLoading(false);
        }
      });
    return () => {
      current = false;
    };
  }, [ready, debounced, filters, updatedAt, game]);

  const searching = debounced.length > 0;
  const showDepth = supportsStockDepth(source);

  return (
    <>
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {hasMyP && (
          <Tabs value={source} onValueChange={(v) => setSource(v as DealSource)}>
            <TabsList className="max-[259px]:flex-wrap max-[259px]:rounded-[14px]!">
              <TabsTrigger value="liga">{ligaLabels[game] ?? "Liga"}</TabsTrigger>
              <TabsTrigger value="mypcards">MyP Cards</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        <span className="text-xs text-slate-500">
          {showDepth
            ? "Piso no Brasil pela Liga, conferido agora nos vendedores."
            : "Piso no Brasil pelo mypcards.com, estoque lido no anúncio."}
        </span>
      </div>

      <div className="relative mt-4">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Buscar carta por nome ou número. Ex.: ${searchHints[game] ?? searchHints.onepiece}`}
          className="h-12 rounded-[12px] pl-11 pr-10 text-base [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            aria-label="Limpar busca"
            className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-500 transition-colors hover:bg-raised hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {!searching && (
        <Filters filters={filters} onChange={setFilters} sets={resp?.sets ?? []} showVerified={showDepth} />
      )}

      {ready && updatedAt && (
        <p className="mt-4 text-xs text-slate-500">
          Preços de <span className="font-medium text-slate-400">{fullStamp(updatedAt)}</span>
          {status?.refreshing && <span className="ml-1 text-amber-400">· atualizando…</span>}
        </p>
      )}

      <div className="mt-6">
        {onRetryStatus ? (
          <LoadError onRetry={onRetryStatus}>Não carregou as ofertas. O servidor não respondeu.</LoadError>
        ) : !ready ? (
          <FirstRun refreshing={status?.refreshing ?? false} />
        ) : (
          <Results
            searching={searching}
            query={debounced}
            loading={loading}
            error={error}
            resp={resp}
            source={source}
            showDepth={showDepth}
          />
        )}
      </div>
    </>
  );
}

function FilterField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </div>
  );
}

function Filters({
  filters,
  onChange,
  sets,
  showVerified,
}: {
  filters: DealFilters;
  onChange: (f: DealFilters) => void;
  sets: string[];
  showVerified: boolean;
}) {
  return (
    <Card className={`mt-4 flex flex-wrap gap-5 p-4 ${moneyRow}`}>
      <FilterField label="Coleção">
        <Select
          value={filters.set}
          onChange={(e) => onChange({ ...filters, set: e.target.value })}
          className="w-36"
        >
          <option value="">Todas as coleções</option>
          {sets.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
      </FilterField>

      <FilterField label="Margem mínima">
        <div className={`flex items-center gap-2 ${filters.ignoreMinMargin ? "pointer-events-none opacity-40" : ""}`}>
          <div className="relative">
            <Input
              type="number"
              value={filters.minMargin}
              disabled={filters.ignoreMinMargin}
              onChange={(e) => onChange({ ...filters, minMargin: Number(e.target.value) })}
              className="w-24 pr-7"
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">
              %
            </span>
          </div>
          <div className="flex gap-1">
            {marginPresets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onChange({ ...filters, minMargin: p })}
                className={`rounded-[8px] border-2 border-outline px-2 py-1.5 text-xs font-bold transition-colors ${
                  filters.minMargin === p
                    ? "bg-brand/20 text-brand-label"
                    : "bg-panel text-slate-400 hover:text-slate-200"
                }`}
              >
                {p}%
              </button>
            ))}
          </div>
        </div>
      </FilterField>

      <FilterField label="Venda mínima (US$)">
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-[18px] -translate-y-1/2 text-xs text-slate-500">
            US$
          </span>
          <FilterPriceInput
            value={filters.minPrice}
            onChange={(minPrice) => onChange({ ...filters, minPrice })}
            unit="US$"
            className="w-28 pl-10"
          />
        </div>
      </FilterField>

      <FilterField label="Ordenar por">
        <ToggleGroup
          value={filters.sort}
          onChange={(v) => onChange({ ...filters, sort: v })}
          options={[
            { value: "margin", label: "Margem %" },
            { value: "profit", label: "Lucro US$" },
          ]}
        />
      </FilterField>

      <FilterField label="Mostrar">
        <ToggleGroup
          value={String(filters.limit)}
          onChange={(v) => onChange({ ...filters, limit: Number(v) })}
          options={[
            { value: "50", label: "50" },
            { value: "100", label: "100" },
            { value: "250", label: "250" },
          ]}
        />
      </FilterField>

      {showVerified && (
        <label className="no-label flex cursor-pointer items-center gap-2 pb-1.5 text-xs text-slate-300">
          <input
            type="checkbox"
            checked={filters.verifiedOnly}
            onChange={(e) => onChange({ ...filters, verifiedOnly: e.target.checked })}
            className="h-4 w-4 cursor-pointer accent-emerald-500"
          />
          Só estoque conferido
          <span className="text-slate-500">(conferido agora, cartas caras)</span>
        </label>
      )}

      <label className="no-label flex cursor-pointer items-center gap-2 pb-1.5 text-xs text-slate-300">
        <input
          type="checkbox"
          checked={filters.spOnly}
          onChange={(e) => onChange({ ...filters, spOnly: e.target.checked })}
          className="h-4 w-4 cursor-pointer accent-brand"
        />
        Só SP
        <span className="text-slate-500">(arte paralela especial)</span>
      </label>

      <label className="no-label flex cursor-pointer items-center gap-2 pb-1.5 text-xs text-slate-300">
        <input
          type="checkbox"
          checked={filters.ignoreMinMargin}
          onChange={(e) => onChange({ ...filters, ignoreMinMargin: e.target.checked })}
          className="h-4 w-4 cursor-pointer accent-rose-500"
        />
        Mostrar prejuízo
        <span className="text-slate-500">(ignora a margem mínima)</span>
      </label>
    </Card>
  );
}

function Results({
  searching,
  query,
  loading,
  error,
  resp,
  source,
  showDepth,
}: {
  searching: boolean;
  query: string;
  loading: boolean;
  error: string | null;
  resp: DealsResponse | null;
  source: DealSource;
  showDepth: boolean;
}) {
  const [layout, setLayout] = useState<"grid" | "table">("grid");
  if (error) {
    return <Panel>Não deu para carregar. {error}</Panel>;
  }
  if (!resp && loading) {
    return <Panel>Carregando…</Panel>;
  }
  if (!resp) {
    return <Panel>Ainda sem dados.</Panel>;
  }
  if (resp.deals.length === 0) {
    if (searching) {
      return <Panel>Nenhuma carta com "{query}".</Panel>;
    }
    return (
      <Panel>
        {source === "mypcards"
          ? "Nenhuma oferta no MyP Cards. Essa fonte vem desligada: o servidor precisa rodar com -mypcards."
          : "Nenhuma oferta com esses filtros. Baixe a margem mínima."}
      </Panel>
    );
  }
  return (
    <>
      <div className="mb-3 flex items-center justify-between text-sm text-slate-400">
        <span>
          {searching ? (
            <>
              <span className="font-medium text-slate-200">{resp.count}</span> resultado
              {resp.count === 1 ? "" : "s"} para "{query}"
            </>
          ) : (
            <>
              <span className="font-medium text-slate-200">{resp.count}</span>{" "}
              {resp.count === 1 ? "melhor oferta" : "melhores ofertas"}
            </>
          )}
        </span>
        <div className="flex items-center gap-3">
          {loading && <span className="text-xs text-slate-500">atualizando…</span>}
          <div className="inline-flex rounded-[8px] border-2 border-outline bg-panel p-0.5">
            <button
              onClick={() => setLayout("grid")}
              aria-label="Ver em cartões"
              className={`rounded-[6px] p-1.5 transition-colors ${
                layout === "grid" ? "bg-brand/20 text-brand-label" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
            </button>
            <button
              onClick={() => setLayout("table")}
              aria-label="Ver em tabela"
              className={`rounded-[6px] p-1.5 transition-colors ${
                layout === "table" ? "bg-brand/20 text-brand-label" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <List className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
      {layout === "grid" ? (
        <DealsGrid deals={resp.deals} showDepth={showDepth} />
      ) : (
        <DealsTable deals={resp.deals} showDepth={showDepth} />
      )}
    </>
  );
}

function FirstRun({ refreshing }: { refreshing: boolean }) {
  return (
    <Card className="flex flex-col items-center gap-4 py-16 text-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-outline border-t-brand" />
      <div>
        <p className="font-medium text-slate-200">
          {refreshing ? "Lendo os preços…" : "Esperando a primeira leitura…"}
        </p>
        <p className="mt-1 text-sm text-slate-400">
          A primeira leitura busca todas as coleções na Liga, devagar para não ser bloqueada.
          Leva de 1 a 2 minutos.
        </p>
      </div>
    </Card>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return <EmptyState>{children}</EmptyState>;
}
