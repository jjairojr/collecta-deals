import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StaleContext, useListReader, type StaleList } from "../staleList";
import {
  ligaChanged as ligaRowChanged,
  listingChanged as listingRowChanged,
  patchRow,
  rowsAfterRead,
  withWritten,
  type RowState,
} from "../stockDraft";
import {
  dateSpreadsNote,
  missingLabel,
  missingLanguage,
  missingPhoto,
  offSite,
  onlyOnSiteNote,
  otherLots,
  otherLotsNote,
  pricedButHidden,
  priceHidden,
  saveDoubts,
  savedListing,
  siteNote,
  type OtherLots,
  type SaveDoubts,
} from "../listingCheck";
import DoneNotice from "./DoneNotice";
import EmptyState from "./EmptyState";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CalendarClock,
  Check,
  ChevronsUpDown,
  Combine,
  Copy,
  ImagePlus,
  Layers,
  PackageOpen,
  Save,
  Search,
  Share2,
  Star,
  Store,
  Tags,
  Wand2,
  X,
} from "lucide-react";
import {
  gameHasDeals,
  gameIsMultiLang,
  getGame,
  getKits,
  getPacks,
  getPortfolio,
  mergeTrades,
  productIDFromTcgURL,
  setLigaState,
  setListings,
  type Kit,
  type LigaInput,
  type ListingInput,
  type PackLink,
  type PortfolioResponse,
  type TradeView,
} from "../api";
import { brl, brl0, brl2, shipsFromLabel, usd } from "../format";
import CardArt from "./CardArt";
import { unsavedLabel, useUnsaved } from "../unsaved";
import type { OpenedNote } from "../packOpening";
import { hasWords, plain, searchWords } from "../search";
import { bulkHiddenNote, moreRows, ROW_LIMIT, rowLimitFor, rowsNote, shownRows, type RowLimit } from "../stockRows";
import { useCopy } from "../useCopy";
import { useWrite } from "../useWrite";
import CopyByHand from "./CopyByHand";
import KitsEditor from "./KitsEditor";
import LoadError from "./LoadError";
import PacksEditor, { packStockNote } from "./PacksEditor";
import ShareList from "./ShareList";
import StaleNotice from "./StaleNotice";
import WriteError from "./WriteError";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Checkbox } from "./ui/checkbox";
import { ConfirmDialog } from "./ui/confirm";
import { Input } from "./ui/input";
import { KpiValue, missingOf } from "./ui/kpi";
import { PriceInput } from "./ui/money-input";
import { ToggleGroup } from "./ui/toggle-group";
import { readStockQuery, stockParams, useAddress } from "../pageAddress";

// StockPage is the seller-facing control room for the public storefront: pick
// which held cards go on sale and set each one's asking price (in BRL). The
// public catalog only shows a card when it is both listed and priced.
const isBRGame = () => !gameHasDeals(getGame());

const getStock = () => getPortfolio(100);

function displayName(t: Pick<TradeView, "name" | "number" | "kind">): string {
  const name = t.kind ? t.name : t.name.replace(/\s*\([^)]*\)\s*$/, "");
  return name || t.number;
}

// rowMeta is the small line under a product's name. Accessories say so, since
// they are shared by every game and show up in all of them.
function rowMeta(t: TradeView): string {
  return [
    t.kind === "accessory" ? "Acessório · todos os jogos" : t.number,
    t.variant,
    t.condition,
    t.store,
  ]
    .filter(Boolean)
    .join(" · ");
}

const suggestOptions = [
  { value: "80", label: "80%" },
  { value: "85", label: "85%" },
  { value: "90", label: "90%" },
  { value: "100", label: "100%" },
];

// Um botão que muda muitas linhas de uma vez, à espera do sim da pessoa.
interface BulkChange {
  title: string;
  confirm?: string;
  notes: string[];
  rows: Record<string, RowState>;
}

const NAMES_SHOWN = 4;

function firstNames(items: TradeView[]): string {
  const names = items.slice(0, NAMES_SHOWN).map(displayName).join(", ");
  return items.length > NAMES_SHOWN ? `${names} e mais ${items.length - NAMES_SHOWN}` : names;
}

const itemCount = (n: number) => (n === 1 ? "1 item" : `${n} itens`);

// LigaSync says where a holding stands on the LigaMagic store. "stale" means it
// is registered there but the ledger moved since — the quantity or the price no
// longer match what was sent, so it needs a targeted reimport. Reimporting
// everything is not an option: Liga's import sums quantities instead of setting
// them, so a blind rerun doubles the stock.
type LigaSync = "off" | "sync" | "stale";

function ligaSync(t: TradeView): LigaSync {
  if (!t.ligaListed) {
    return "off";
  }
  const qtyDrift = t.qty !== (t.ligaQty ?? 0);
  const priceDrift = round2(t.askBRL ?? 0) !== round2(t.ligaPriceBRL ?? 0);
  return qtyDrift || priceDrift ? "stale" : "sync";
}

// refBRL is a card's per-unit market reference in reais: for deals games the live
// TCGplayer price converted at the FX rate, for BR-only games the Liga floor
// (already in BRL, fx = 1), or the manual estimate for sealed products.
function refBRL(t: TradeView, fx: number): number {
  if (t.marketKnown && fx > 0) {
    return t.marketUSD / fx;
  }
  return t.manualBRL ?? 0;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// draftPrice é o preço da tela, ou o gravado enquanto o digitado não dá para entender.
function draftPrice(draft: number | undefined, saved: number | undefined): number {
  return draft === undefined || Number.isNaN(draft) ? (saved ?? 0) : draft;
}

const PREVIEW_W = 240;
const PREVIEW_H = 336;

type SortKey = "added" | "name" | "qty" | "ref" | "ask" | "total" | "listed" | "liga";
interface SortState {
  key: SortKey;
  dir: "asc" | "desc";
}

// listedRank orders the vitrine column by how close a card is to being sold:
// on sale > listed but missing a price > hidden.
function listedRank(row: RowState | undefined): number {
  if (!row?.listed) {
    return 0;
  }
  return row.askBRL > 0 ? 2 : 1;
}

// ligaRank sorts the Liga column by how much attention a row needs: out of the
// store first, then needs reimport, then done.
function ligaRank(t: TradeView): number {
  switch (ligaSync(t)) {
    case "off":
      return 0;
    case "stale":
      return 1;
    case "sync":
      return 2;
  }
}

function sortValue(
  t: TradeView,
  key: SortKey,
  fx: number,
  row: RowState | undefined,
): number | string {
  switch (key) {
    case "added":
      return Date.parse(t.createdAt);
    case "name":
      return displayName(t).toLowerCase();
    case "qty":
      return t.qty;
    case "ref":
      return refBRL(t, fx);
    case "ask":
      return row?.askBRL || 0;
    case "total":
      return (row?.askBRL || 0) * Math.max(t.qty, 1);
    case "listed":
      return listedRank(row);
    case "liga":
      return ligaRank(t);
  }
}

function sortStock(
  list: TradeView[],
  sort: SortState,
  fx: number,
  rows: Record<string, RowState>,
): TradeView[] {
  const dir = sort.dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    const av = sortValue(a, sort.key, fx, rows[a.id]);
    const bv = sortValue(b, sort.key, fx, rows[b.id]);
    if (typeof av === "string" && typeof bv === "string") {
      return av.localeCompare(bv) * dir;
    }
    if (typeof av === "number" && typeof bv === "number") {
      return (av - bv) * dir;
    }
    return 0;
  });
}

function SortableTh({
  label,
  sortKey,
  sort,
  onSort,
  align = "right",
}: {
  label: string;
  sortKey: SortKey;
  sort: SortState;
  onSort: (key: SortKey) => void;
  align?: "left" | "right" | "center";
}) {
  const activeCol = sort.key === sortKey;
  const alignClass =
    align === "right" ? "text-right" : align === "center" ? "text-center" : "text-left";
  return (
    <th className={`px-3 py-2 font-bold ${alignClass}`}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 hover:text-slate-300 ${align === "right" ? "flex-row-reverse" : ""} ${activeCol ? "text-slate-300" : ""}`}
      >
        {label}
        {activeCol ? (
          sort.dir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
        ) : (
          <ChevronsUpDown className="h-3 w-3 opacity-40" />
        )}
      </button>
    </th>
  );
}

const BY_TOTAL: SortState = { key: "total", dir: "desc" };
const NEWEST: SortState = { key: "added", dir: "desc" };

// published abre já filtrada no que está em estoque e fora do site, no item que acabou de entrar.
export default function StockPage({ published }: { published: { id?: string } | null }) {
  const [data, setData] = useState<PortfolioResponse | null>(null);
  // G1257: a busca fica no endereço. Quem chega de um anúncio novo vê o item, sem busca velha.
  const [query, setQuery] = useState(() => (published ? "" : readStockQuery(window.location.search)));
  useAddress(stockParams(query));
  const [rows, setRows] = useState<Record<string, RowState>>({});
  const { busy: saving, failed: saveFailed, write: writeSave } = useWrite();
  const { busy: merging, failed: mergeFailed, setFailed: setMergeFailed, write: writeMerge } = useWrite();
  const [savedAt, setSavedAt] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmMerge, setConfirmMerge] = useState(false);
  const [imgEditId, setImgEditId] = useState<string | null>(null);
  const [sort, setSort] = useState<SortState>(published ? NEWEST : BY_TOTAL);
  const [onlyOffSite, setOnlyOffSite] = useState(published !== null);
  const [onlyMissingOnLiga, setOnlyMissingOnLiga] = useState(false);
  const [bulk, setBulk] = useState<BulkChange | null>(null);
  const closeBulk = useCallback(() => setBulk(null), []);
  const [asking, setAsking] = useState<{ doubts: SaveDoubts; then: () => void } | null>(null);
  const closeAsking = useCallback(() => setAsking(null), []);
  const [savedHidden, setSavedHidden] = useState<TradeView[]>([]);
  const [sharing, setSharing] = useState<"none" | "stock" | "us">("none");
  const [kits, setKits] = useState<Kit[]>([]);

  const kitsList = useListReader(getKits, setKits, "Tente de novo em instantes.");

  const [packs, setPacks] = useState<PackLink[]>([]);
  const packsList = useListReader(() => getPacks(), setPacks, "Tente de novo em instantes.");

  const [opened, setOpened] = useState<OpenedNote | null>(null);

  const packsByTrade = useMemo(() => {
    const parent: Record<string, PackLink> = {};
    const child: Record<string, PackLink> = {};
    for (const p of packs) {
      for (const id of p.parentIDs) {
        parent[id] = p;
      }
      for (const id of p.childIDs) {
        child[id] = p;
      }
    }
    return { parent, child };
  }, [packs]);

  const kitsByTrade = useMemo(() => {
    const out: Record<string, Kit[]> = {};
    for (const k of kits) {
      for (const id of k.tradeIDs) {
        out[id] = [...(out[id] ?? []), k];
      }
    }
    return out;
  }, [kits]);

  // O estoque como a tela acha que está gravado: o último lido, com o que já foi salvo.
  const known = useRef<TradeView[]>([]);
  const stockList = useListReader(
    getStock,
    (r) => {
      const before = known.current;
      known.current = r.trades;
      setData(r);
      setRows((prev) => rowsAfterRead(r.trades, before, prev));
      setSelected(new Set());
    },
    "Tente de novo em instantes.",
  );
  const error = stockList.error;
  // Gravou e não releu: o editor fica aberto com o aviso dele. Trocar o editor pelo
  // "Não carregou" esconderia que a gravação entrou.
  const kitsFailed = kitsList.error !== null && kitsList.stale === null;
  const packsFailed = packsList.error !== null && packsList.stale === null;

  // Uma lista velha trava a tela toda. Atualizar relê só o que ficou velho.
  const stale = useMemo<StaleList | null>(() => {
    const old = [stockList.stale, kitsList.stale, packsList.stale].filter((s) => s !== null);
    return old.length === 0
      ? null
      : {
          at: old[0].at,
          unsure: old.some((s) => s.unsure),
          refresh: async () => void (await Promise.all(old.map((s) => s.refresh()))),
        };
  }, [stockList.stale, kitsList.stale, packsList.stale]);

  const loadStock = stockList.load;
  const loadKits = kitsList.load;
  const loadPacks = packsList.load;
  useEffect(() => {
    void loadStock();
    void loadKits();
    void loadPacks();
  }, [loadStock, loadKits, loadPacks]);

  const packsChanged = async (unsure?: boolean) => {
    await Promise.all([stockList.saved("packs", unsure), packsList.saved("packs", unsure)]);
  };

  const fx = data?.fxRate ?? 0;
  const holdings = useMemo(() => (data?.trades ?? []).filter((t) => !t.realized), [data]);

  // Sorting reads the draft prices/listings through a ref so a row never jumps
  // out from under the cursor while it is being edited: the order is only
  // recomputed when the sort, the search or the loaded data changes.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;

  const offSiteItems = useMemo(() => offSite(holdings), [holdings]);
  const lots = useMemo(() => otherLots(holdings, savedListing), [holdings]);
  const showOffSite = (on: boolean) => {
    setOnlyOffSite(on);
    setSort(on ? NEWEST : BY_TOTAL);
  };

  const q = query.trim();
  // O texto de busca de cada item sai uma vez por leitura, e não a cada tecla (G1232).
  const searchText = useMemo(
    () => new Map(holdings.map((t) => [t.id, plain(`${t.name} ${t.number} ${t.store ?? ""}`)])),
    [holdings],
  );
  const matching = useMemo(() => {
    const words = searchWords(q);
    return holdings.filter(
      (t) => hasWords(searchText.get(t.id) ?? "", words) && (!onlyMissingOnLiga || ligaSync(t) !== "sync"),
    );
  }, [holdings, searchText, q, onlyMissingOnLiga]);
  const visible = useMemo(
    () => sortStock(onlyOffSite ? offSite(matching) : matching, sort, fx, rowsRef.current),
    [matching, onlyOffSite, sort, fx],
  );
  const foundOnSite = useMemo(() => matching.length - offSite(matching).length, [matching]);

  // A tela desenha as primeiras ROW_LIMIT linhas e cresce sob demanda (G1237). Uma
  // busca, um filtro ou uma ordem nova voltam ao corte inicial, e limpar a busca
  // também (G1249); o item que chegou do cadastro entra mesmo além do corte.
  const listKey = `${q}|${onlyOffSite}|${onlyMissingOnLiga}|${sort.key}|${sort.dir}`;
  const [limitFor, setLimitFor] = useState<RowLimit>({ key: listKey, n: ROW_LIMIT });
  const rowLimit = rowLimitFor(limitFor, listKey);
  if (rowLimit !== limitFor) {
    setLimitFor(rowLimit);
  }
  const limit = rowLimit.n;
  const [keepId] = useState(published?.id);
  const shown = useMemo(() => shownRows(visible, limit, keepId), [visible, limit, keepId]);
  const more = moreRows(shown.length, visible.length);

  // Quem vem do cadastro cai no item novo, e não na altura em que a outra tela estava.
  const landing = useRef(published);
  useEffect(() => {
    if (landing.current) {
      window.scrollTo(0, 0);
    }
  }, []);
  useEffect(() => {
    const id = landing.current?.id;
    if (data && landing.current) {
      landing.current = null;
      document.getElementById(`item-${id}`)?.scrollIntoView({ block: "center" });
    }
  }, [data]);

  // The share panel posts exactly what is on screen, priced with the draft
  // edits: you can tweak a price for the post and send it before deciding
  // whether to save it to the ledger.
  const usItems = useMemo(() => visible.filter((t) => !t.kind), [visible]);

  const shareItems = useMemo(
    () =>
      visible.map((t) => ({
        ...t,
        name: displayName(t),
        askBRL: draftPrice(rows[t.id]?.askBRL, t.askBRL),
        listed: rows[t.id]?.listed ?? Boolean(t.listed),
        imageURL: rows[t.id]?.imageURL || t.imageURL,
      })),
    [visible, rows],
  );

  const onSort = useCallback((key: SortKey) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" }));
  }, []);

  // Only holdings whose Liga flag was actually toggled go in the Liga write. A
  // row that was already marked must not be resent, or saving an unrelated price
  // edit would refresh the recorded Liga quantity and silently clear a "needs
  // reimport" warning without anything having been sent to the store.
  const ligaChanged = useMemo(
    () => holdings.filter((t) => ligaRowChanged(t, rows[t.id])),
    [holdings, rows],
  );

  const listingChanged = useMemo(() => holdings.filter((t) => listingRowChanged(t, rows[t.id])), [holdings, rows]);

  const unreadable = useMemo(
    () => holdings.filter((t) => Number.isNaN(rows[t.id]?.askBRL) || Number.isNaN(rows[t.id]?.cardBRL)),
    [holdings, rows],
  );

  const changed = useMemo(() => new Set([...ligaChanged, ...listingChanged].map((t) => t.id)), [ligaChanged, listingChanged]);
  const dirty = changed.size > 0;
  useUnsaved(changed.size);

  // Saved prices, not the draft: these are off the site right now.
  const hidden = useMemo(() => holdings.filter((t) => t.listed && priceHidden(t.askBRL ?? 0, t.cardBRL ?? 0)), [holdings]);

  const stats = useMemo(() => {
    let onSale = 0;
    let value = 0;
    let onLiga = 0;
    let staleOnLiga = 0;
    for (const t of holdings) {
      const r = rows[t.id];
      if (r?.listed && r.askBRL > 0 && !priceHidden(r.askBRL, r.cardBRL)) {
        onSale += 1;
        value += r.askBRL * Math.max(t.qty, 1);
      }
      const sync = ligaSync(t);
      if (sync !== "off") {
        onLiga += 1;
      }
      if (sync === "stale") {
        staleOnLiga += 1;
      }
    }
    return { onSale, value, onLiga, staleOnLiga };
  }, [holdings, rows]);

  // patch, toggleSelect e openEditor ficam os mesmos entre desenhos: com eles iguais, a
  // linha memorizada não redesenha quando a tecla é em outra linha ou na busca (G1232).
  const patch = useCallback(
    (id: string, next: Partial<RowState>) => setRows((prev) => patchRow(prev, id, next)),
    [],
  );

  const toggleSelect = useCallback(
    (id: string) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
        } else {
          next.add(id);
        }
        return next;
      }),
    [],
  );

  // Selecionar todas pega só as linhas desenhadas: ninguém junta sem ver.
  const allVisibleSelected = shown.length > 0 && shown.every((t) => selected.has(t.id));
  const toggleSelectAllVisible = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const t of shown) {
          next.delete(t.id);
        }
      } else {
        for (const t of shown) {
          next.add(t.id);
        }
      }
      return next;
    });

  // mergePreview mirrors trades.Store.Merge: the oldest holding is the primary
  // (keeps its identity, price and listed state); quantity and shipping sum, and
  // the per-unit cost is the quantity-weighted average so the total cost is kept.
  const selectedTrades = useMemo(
    () => holdings.filter((t) => selected.has(t.id)),
    [holdings, selected],
  );
  const mergePreview = useMemo(() => {
    if (selectedTrades.length < 2) {
      return null;
    }
    const primary = selectedTrades.reduce((a, b) => (b.createdAt < a.createdAt ? b : a));
    const qty = selectedTrades.reduce((sum, t) => sum + Math.max(t.qty, 1), 0);
    const totalCost = selectedTrades.reduce((sum, t) => sum + t.costBRL, 0);
    const totalShip = selectedTrades.reduce((sum, t) => sum + t.shippingBRL, 0);
    const unit = qty > 0 ? round2((totalCost - totalShip) / qty) : 0;
    const differentCards = new Set(selectedTrades.map((t) => t.number)).size > 1;
    return { primary, qty, totalCost, unit, differentCards };
  }, [selectedTrades]);

  const doMerge = async () => {
    if (!mergePreview) {
      return;
    }
    if (await writeMerge(() => mergeTrades(selectedTrades.map((t) => t.id)))) {
      setConfirmMerge(false);
      await stockList.saved("merge");
    }
  };

  // Os botões em massa valem só para o que está na lista: com busca ou filtro,
  // diz isso, porque o resto do estoque não muda.
  const bulkNotes = (...notes: string[]) => [
    ...(visible.length < holdings.length ? [`Vale só para o que está na lista agora: ${visible.length} de ${holdings.length}.`] : []),
    ...[bulkHiddenNote(shown.length, visible.length)].filter((n) => n !== null),
    ...notes,
    "Nada muda no site até você salvar.",
  ];

  // suggestAll seeds every visible card's price from its market reference at the
  // chosen %, without changing whether it's listed — a starting point to tweak.
  const suggestAll = (pct: number) => {
    const next: Record<string, RowState> = {};
    let replaced = 0;
    let noRef = 0;
    for (const t of visible) {
      const base = refBRL(t, fx);
      const row = rows[t.id];
      const ask = round2(base * (pct / 100));
      if (base <= 0) {
        noRef += 1;
      } else if (row && round2(row.askBRL) !== ask) {
        next[t.id] = { ...row, askBRL: ask };
        replaced += row.askBRL > 0 ? 1 : 0;
      }
    }
    const n = Object.keys(next).length;
    const without = noRef > 0 ? [`${itemCount(noRef)} sem preço de mercado ${noRef === 1 ? "fica" : "ficam"} como ${noRef === 1 ? "está" : "estão"}.`] : [];
    setBulk(
      n === 0
        ? { title: "Nenhum preço para mudar", notes: without, rows: {} }
        : {
            title: `Mudar o preço de ${itemCount(n)} para ${pct}% do mercado?`,
            confirm: `Mudar ${n === 1 ? "1 preço" : `${n} preços`}`,
            notes: bulkNotes(
              ...(replaced > 0 ? [`${replaced === 1 ? "1 já tem preço, que será trocado" : `${replaced} já têm preço, que será trocado`}.`] : []),
              ...without,
            ),
            rows: next,
          },
    );
  };

  const listAll = (listed: boolean) => {
    const next: Record<string, RowState> = {};
    let noPrice = 0;
    for (const t of visible) {
      const row = rows[t.id];
      if (row && row.listed !== listed) {
        next[t.id] = { ...row, listed };
        noPrice += row.askBRL > 0 ? 0 : 1;
      }
    }
    const n = Object.keys(next).length;
    const verb = listed ? "Listar" : "Ocultar";
    setBulk(
      n === 0
        ? { title: listed ? "Todos da lista já estão à venda" : "Todos da lista já estão ocultos", notes: [], rows: {} }
        : {
            title: `${verb} ${itemCount(n)}?`,
            confirm: `${verb} ${itemCount(n)}`,
            notes: bulkNotes(
              ...(listed && noPrice > 0
                ? [`${itemCount(noPrice)} sem preço só ${noPrice === 1 ? "aparece" : "aparecem"} no site depois de ganhar preço.`]
                : []),
            ),
            rows: next,
          },
    );
  };

  const written = (sent: (ListingInput | LigaInput)[]) => {
    known.current = withWritten(known.current, sent);
    const trades = known.current;
    setData((d) => d && { ...d, trades });
  };

  // Dá para digitar enquanto salva: o que mudou depois do envio continua sem salvar.
  // draft é o rascunho com as datas da pergunta, que a tela só mostra no próximo desenho.
  const save = async (draft: Record<string, RowState>) =>
    unreadable.length === 0 &&
    writeSave(async () => {
      setSavedHidden([]);
      const toWrite = holdings.filter((t) => listingRowChanged(t, draft[t.id]));
      const stillHidden = pricedButHidden(toWrite, draft);
      const items: ListingInput[] = toWrite.map((t) => ({
        id: t.id,
        askBRL: draft[t.id]?.askBRL ?? 0,
        listed: Boolean(draft[t.id]?.listed),
        imageURL: draft[t.id]?.imageURL ?? "",
        featured: Boolean(draft[t.id]?.featured),
        cardBRL: draft[t.id]?.cardBRL ?? 0,
        shipsFrom: draft[t.id]?.shipsFrom ?? "",
      }));
      if (items.length > 0) {
        await setListings(items);
        written(items);
      }
      if (ligaChanged.length > 0) {
        const ligaItems: LigaInput[] = ligaChanged.map((t) => ({
          id: t.id,
          ligaListed: Boolean(rows[t.id]?.ligaListed),
          ligaQty: t.qty,
          ligaPriceBRL: rows[t.id]?.askBRL ?? 0,
        }));
        await setLigaState(ligaItems);
        written(ligaItems);
      }
      setSavedAt(Date.now());
      setSavedHidden(stillHidden);
      await stockList.saved("save");
    });

  const saveAnd = async (then: () => void, dates: Record<string, string> = {}) => {
    const dated = Object.entries(dates).filter(([id, date]) => date && rows[id]);
    const draft = { ...rows, ...Object.fromEntries(dated.map(([id, shipsFrom]) => [id, { ...rows[id], shipsFrom }])) };
    for (const [id, shipsFrom] of dated) {
      patch(id, { shipsFrom });
    }
    if (await save(draft)) {
      then();
    }
  };

  // Só muda o rascunho: quem publica é o Salvar.
  const listSavedHidden = () => {
    for (const t of savedHidden) {
      if (rows[t.id]) {
        patch(t.id, { listed: true });
      }
    }
    setSavedHidden([]);
  };

  const askAndSave = (then: () => void = () => {}) => {
    const doubts = saveDoubts(holdings, rows, displayName);
    if (doubts.prices.length > 0 || doubts.undelivered.length > 0) {
      setAsking({ doubts, then });
    } else {
      void saveAnd(then);
    }
  };

  const missing = missingOf(data !== null, error !== null);

  const imgEditTrade = imgEditId
    ? holdings.find((h) => h.id === imgEditId) ?? null
    : null;
  const openEditor = useCallback((id: string) => {
    setOpened(null);
    setImgEditId(id);
  }, []);
  const closeEditor = () => {
    setOpened(null);
    setImgEditId(null);
  };
  const othersChanged = imgEditId && changed.has(imgEditId) ? changed.size - 1 : changed.size;

  return (
    <StaleContext.Provider value={stale}>
    <div className="space-y-6">
      <div>
        <p className="mt-1 max-w-2xl text-sm text-slate-400">
          Defina o preço de venda (R$) e marque o que deve aparecer na vitrine pública.
          Uma carta só entra na vitrine quando está <strong className="text-slate-300">à venda</strong> e tem preço.
          Os acessórios não pertencem a nenhum jogo: aparecem nesta lista em todos eles.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Card className="flex items-center gap-3 p-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border-2 border-outline bg-brand text-white">
            <Store className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-brand-label">Na vitrine</div>
            <KpiValue value={String(stats.onSale)} missing={missing} className="text-xl font-bold text-fg" />
            {!missing && <div className="truncate text-[11px] text-slate-500">de {holdings.length} em estoque</div>}
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-brand-label">Valor pedido</div>
            <KpiValue value={brl0(stats.value)} missing={missing} className="text-xl font-bold text-fg" />
            {!missing && <div className="truncate text-[11px] text-slate-500">soma dos preços × qtd</div>}
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border-2 border-outline bg-raised text-slate-300">
            <Tags className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-semibold uppercase tracking-wide text-brand-label">Na LigaMagic</div>
            <KpiValue value={String(stats.onLiga)} missing={missing} className="text-xl font-bold text-fg" />
            {!missing && (
              <div className="truncate text-[11px] text-slate-500">
                {stats.staleOnLiga > 0
                  ? `${stats.staleOnLiga} precisa${stats.staleOnLiga > 1 ? "m" : ""} reimportar`
                  : `de ${holdings.length} em estoque`}
              </div>
            )}
          </div>
        </Card>
      </div>

      {error && <LoadError onRetry={loadStock}>{`Não carregou o estoque. ${error}`}</LoadError>}
      {kitsFailed && <LoadError onRetry={loadKits}>Não carregou os kits da vitrine.</LoadError>}
      {packsFailed && <LoadError onRetry={loadPacks}>Não carregou os vínculos de embalagem.</LoadError>}

      {hidden.length > 0 && (
        <div role="alert" className="rounded-[14px] border-2 border-amber-900/50 bg-amber-500/10 px-4 py-3 text-sm text-amber-300">
          {hidden.length === 1 ? "1 item está fora da venda no site" : `${hidden.length} itens estão fora da venda no site`}: o
          preço no Pix é menor que a metade do preço no cartão. Corrija um dos dois.
          <ul className="mt-1 list-disc pl-5">
            {hidden.map((t) => (
              <li key={t.id}>
                {displayName(t)} · {rowMeta(t)}: Pix {brl(t.askBRL ?? 0)}, cartão {brl(t.cardBRL ?? 0)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-[200px] max-w-xs sm:w-auto sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar carta, número, loja…"
            className="w-full pl-9 pr-8"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:text-slate-300"
              title="Limpar"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {(offSiteItems.length > 0 || onlyOffSite) && (
          <button
            type="button"
            aria-pressed={onlyOffSite}
            title="Em estoque, mas oculto, sem preço ou com preço errado"
            onClick={() => showOffSite(!onlyOffSite)}
            className={`inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-[8px] border-2 border-outline px-3 text-sm font-bold max-sm:h-11 ${
              onlyOffSite
                ? "bg-brand/20 text-brand-label hover:bg-brand/30"
                : "bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
            }`}
          >
            <Store className="h-4 w-4" /> {offSiteItems.length} em estoque fora do site
            {onlyOffSite && <X className="h-4 w-4" />}
          </button>
        )}
        {onlyOffSite && <span className="text-xs text-slate-400">Do mais novo para o mais velho.</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <fieldset disabled={stale !== null} className="flex items-center gap-2 disabled:opacity-60">
            <span className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wide text-slate-500">
              <Wand2 className="h-3 w-3" /> Sugerir
            </span>
            <ToggleGroup value="" onChange={(v) => suggestAll(Number(v))} options={suggestOptions} />
          </fieldset>
          <Button
            variant={onlyMissingOnLiga ? "accent" : "outline"}
            onClick={() => setOnlyMissingOnLiga((v) => !v)}
            title="Mostrar só o que ainda não está na LigaMagic ou precisa ser reimportado"
          >
            <Tags /> Faltam na Liga
          </Button>
          <Button variant="outline" onClick={() => listAll(true)} disabled={visible.length === 0}>
            Listar todas
          </Button>
          <Button variant="outline" onClick={() => listAll(false)} disabled={visible.length === 0}>
            Ocultar todas
          </Button>
          <Button
            variant={sharing === "stock" ? "accent" : "outline"}
            onClick={() => setSharing((v) => (v === "stock" ? "none" : "stock"))}
            disabled={visible.length === 0}
            title="Montar a lista do que está à venda para postar nos grupos"
          >
            <Share2 /> Compartilhar
          </Button>
          <Button
            variant={sharing === "us" ? "accent" : "outline"}
            onClick={() => setSharing((v) => (v === "us" ? "none" : "us"))}
            disabled={usItems.length === 0}
            title="Lista das cartas em inglês, com preço pelo mercado americano, para comprador dos EUA"
          >
            <Share2 /> Lista em inglês
          </Button>
        </div>
      </div>

      {sharing === "stock" && shareItems.length > 0 && (
        <ShareList
          variant="stock"
          holdings={shareItems}
          fxRate={fx}
          onClose={() => setSharing("none")}
        />
      )}
      {sharing === "us" && usItems.length > 0 && (
        <ShareList
          variant="portfolio"
          holdings={usItems}
          fxRate={fx}
          onClose={() => setSharing("none")}
        />
      )}

      {missing === "loading" ? (
        <Panel>Carregando estoque…</Panel>
      ) : missing ? null : holdings.length === 0 ? (
        <Panel>Nenhuma carta em estoque. Lance as compras em Estoque e Compras para vê-las aqui.</Panel>
      ) : visible.length === 0 ? (
        <Panel>
          {onlyOffSite && q && foundOnSite > 0 ? (
            <div className="flex flex-col items-center gap-3">
              <p>{onlyOnSiteNote(q, foundOnSite)}</p>
              <Button variant="outline" className="max-md:h-11" onClick={() => showOffSite(false)}>
                Tirar o filtro
              </Button>
            </div>
          ) : onlyOffSite && offSiteItems.length === 0 ? (
            "Tudo o que está em estoque está no site."
          ) : (
            "Nenhuma carta corresponde à busca."
          )}
        </Panel>
      ) : (
        <fieldset disabled={stale !== null} className="sticker sticker-sm min-w-0 overflow-x-auto rounded-[12px] bg-panel disabled:opacity-60">
          <table className="w-full text-sm max-md:block md:min-w-[900px] md:max-[1400px]:[&_td]:px-2 md:max-[1400px]:[&_th]:px-2">
            <thead className="max-md:hidden">
              <tr className="font-pixel border-b-2 border-outline bg-raised text-left text-[8px] uppercase text-brand-label">
                <th className="w-8 px-3 py-2">
                  <Checkbox
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    aria-label="Selecionar todas as visíveis"
                  />
                </th>
                <SortableTh label="Carta" sortKey="name" sort={sort} onSort={onSort} align="left" />
                <SortableTh label="Qtd" sortKey="qty" sort={sort} onSort={onSort} />
                <SortableTh
                  label={`${isBRGame() ? "Floor" : "TCG"} R$`}
                  sortKey="ref"
                  sort={sort}
                  onSort={onSort}
                />
                <SortableTh label="Preço R$ (un.)" sortKey="ask" sort={sort} onSort={onSort} />
                <SortableTh label="Total" sortKey="total" sort={sort} onSort={onSort} />
                <SortableTh label="Na vitrine" sortKey="listed" sort={sort} onSort={onSort} align="center" />
                <SortableTh label="Liga" sortKey="liga" sort={sort} onSort={onSort} align="center" />
              </tr>
            </thead>
            <tbody className="max-md:block">
              {shown.map((t) => (
                <StockRow
                  key={t.id}
                  t={t}
                  fx={fx}
                  row={rows[t.id]}
                  onPatch={patch}
                  selected={selected.has(t.id)}
                  onToggle={toggleSelect}
                  onEditImage={openEditor}
                  kits={kitsByTrade[t.id]}
                  others={lots.get(t.id)}
                  packNote={packNote(packsByTrade.parent[t.id], packsByTrade.child[t.id])}
                />
              ))}
            </tbody>
          </table>
          {more > 0 && (
            <div className="flex flex-wrap items-center gap-3 border-t-2 border-outline px-3 py-3 text-xs text-slate-400">
              <Button
                variant="outline"
                size="sm"
                className="max-md:h-11"
                onClick={() => setLimitFor({ key: listKey, n: shown.length + ROW_LIMIT })}
              >
                Mostrar mais {more}
              </Button>
              <span>{rowsNote(shown.length, visible.length)}</span>
            </div>
          )}
        </fieldset>
      )}

      <div className="sticky bottom-0 z-30 -mx-4 border-t-[3px] border-outline bg-panel/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        {stale && !imgEditId && <StaleNotice at={stale.at} className="mb-3" />}
        {savedHidden.length > 0 && !dirty && (
          <DoneNotice
            className="mb-3 px-3 py-2"
            action={
              <>
                <Button variant="outline" size="sm" onClick={listSavedHidden}>
                  {savedHidden.length === 1 ? "Marcar à venda" : `Marcar os ${savedHidden.length} à venda`}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="ml-auto"
                  aria-label="Fechar o aviso"
                  onClick={() => setSavedHidden([])}
                  whileStale
                >
                  <X />
                </Button>
              </>
            }
            detail={firstNames(savedHidden)}
          >
            {savedHidden.length === 1
              ? "Salvo. Este item está oculto: não aparece no site."
              : `Salvo. ${savedHidden.length} itens estão ocultos: não aparecem no site.`}
          </DoneNotice>
        )}
        {/* Abrir a última caixa fecha a janela do produto: o resumo passa para cá. */}
        {opened && !imgEditTrade && (
          <DoneNotice
            className="mb-3 px-3 py-2"
            detail={opened.detail}
            action={
              <Button variant="ghost" size="sm" onClick={() => setOpened(null)} whileStale>
                Fechar
              </Button>
            }
          >
            {opened.title}
          </DoneNotice>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {selected.size > 0 ? (
            <>
              <span className="font-pixel text-[9px] uppercase text-brand-label">
                {selected.size} selecionada{selected.size > 1 ? "s" : ""}
              </span>
              {selected.size < 2 && (
                <span className="text-xs text-slate-500">selecione 2+ para combinar</span>
              )}
            </>
          ) : (
            !missing && (
              <span className="text-xs text-slate-500">
                {stats.onSale} de {holdings.length} na vitrine · {brl0(stats.value)}
              </span>
            )
          )}
          {dirty && <span className="text-xs font-semibold text-amber-300">{unsavedLabel(changed.size)}</span>}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {selected.size > 0 && (
              <>
                <Button
                  variant="outline"
                  onClick={() => {
                    setMergeFailed(null);
                    setConfirmMerge(true);
                  }}
                  disabled={selected.size < 2}
                >
                  <Combine /> Combinar ({selected.size})
                </Button>
                <Button variant="ghost" onClick={() => setSelected(new Set())}>
                  Limpar
                </Button>
              </>
            )}
            <UnreadableNote items={unreadable} />
            <Button variant="accent" onClick={() => askAndSave()} disabled={!dirty || saving || unreadable.length > 0}>
              <Save /> {saving ? "Salvando…" : dirty ? `Salvar ${itemCount(changed.size)}` : savedAt ? "Salvo" : "Salvar"}
            </Button>
          </div>
          <WriteError className="w-full text-right">{saveFailed}</WriteError>
        </div>
      </div>

      {bulk && (
        <ConfirmDialog
          title={bulk.title}
          confirm={bulk.confirm}
          onCancel={closeBulk}
          onConfirm={() => {
            setRows((prev) => ({ ...prev, ...bulk.rows }));
            closeBulk();
          }}
        >
          {bulk.notes.map((n) => (
            <p key={n}>{n}</p>
          ))}
        </ConfirmDialog>
      )}

      {asking && (
        <SaveQuestions
          doubts={asking.doubts}
          onCancel={closeAsking}
          onConfirm={(dates) => {
            closeAsking();
            void saveAnd(asking.then, dates);
          }}
        />
      )}

      {confirmMerge && mergePreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-outline/60 p-4"
          onClick={() => !merging && setConfirmMerge(false)}
        >
          <div className="win sticker-5 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <div className="win-bar">
              <span className="win-title font-pixel !text-[9px] uppercase text-brand-label">
                Combinar {selectedTrades.length} produtos
              </span>
            </div>
            <div className="p-6">
            <h2 className="font-display text-lg font-extrabold text-fg">
              {displayName(mergePreview.primary)}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Vira uma linha só. Mantém o preço, o "à venda" e a identidade da compra mais antiga; some as
              duplicadas também em Estoque e Compras. <strong className="text-slate-300">Isto é permanente.</strong>
            </p>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-[10px] border-2 border-outline bg-page px-2 py-3">
                <div className="font-pixel text-[7px] uppercase text-brand-label">Qtd</div>
                <div className="mt-1 text-lg font-bold tabular-nums text-fg">{mergePreview.qty}</div>
              </div>
              <div className="rounded-[10px] border-2 border-outline bg-page px-2 py-3">
                <div className="font-pixel text-[7px] uppercase text-brand-label">Custo un.</div>
                <div className="mt-1 text-lg font-bold tabular-nums text-fg">{brl(mergePreview.unit)}</div>
              </div>
              <div className="rounded-[10px] border-2 border-outline bg-page px-2 py-3">
                <div className="font-pixel text-[7px] uppercase text-brand-label">Custo total</div>
                <div className="mt-1 text-lg font-bold tabular-nums text-fg">{brl(mergePreview.totalCost)}</div>
              </div>
            </div>
            {mergePreview.differentCards && (
              <div className="mt-3 rounded-[10px] border-2 border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
                Atenção: você selecionou cartas com números diferentes — elas virarão uma linha só.
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirmMerge(false)} disabled={merging}>
                Cancelar
              </Button>
              <Button variant="accent" onClick={doMerge} disabled={merging}>
                <Combine /> {merging ? "Combinando…" : "Combinar"}
              </Button>
            </div>
            <WriteError className="mt-2 text-right">{mergeFailed}</WriteError>
            </div>
          </div>
        </div>
      )}

      {imgEditId && imgEditTrade && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-outline/60 p-4"
          onClick={closeEditor}
        >
          <div
            className="win sticker-5 max-h-[92vh] w-full max-w-lg overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="win-bar">
              <span className="win-title font-pixel !text-[9px] uppercase text-brand-label">
                Produto: foto, preço, kits e embalagem
              </span>
            </div>
            <div className="p-6">
            <h2 className="font-display text-lg font-extrabold text-fg">
              {displayName(imgEditTrade)}
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Cole a URL de uma imagem — ela aparece na vitrine no lugar do ícone padrão.
            </p>

            <div className="mt-4 flex items-start gap-4">
              <div className="h-[112px] w-[80px] shrink-0 overflow-hidden rounded-[8px] border-2 border-outline">
                <CardArt
                  set={imgEditTrade.set}
                  number={imgEditTrade.number}
                  name={imgEditTrade.name}
                  productID={productIDFromTcgURL(imgEditTrade.tcgUrl)}
                  imageURL={rows[imgEditId]?.imageURL}
                  className="h-[112px] w-[80px]"
                />
              </div>
              <div className="min-w-0 flex-1">
                <label className="font-pixel text-[8px] uppercase text-brand-label">
                  URL da imagem
                </label>
                <Input
                  autoFocus
                  value={rows[imgEditId]?.imageURL ?? ""}
                  onChange={(e) => patch(imgEditId, { imageURL: e.target.value })}
                  placeholder="https://…/imagem.jpg"
                  className="mt-1 w-full"
                />
                <p className="mt-2 text-[11px] text-slate-500">
                  Deixe em branco para usar o ícone padrão.
                </p>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-3">
              <div>
                <label className="font-pixel text-[8px] uppercase text-brand-label">
                  Preço no cartão R$ (un.)
                </label>
                <PriceInput
                  key={imgEditId}
                  value={rows[imgEditId]?.cardBRL ?? 0}
                  unread={rows[imgEditId]?.cardText}
                  onChange={(cardBRL, cardText) => patch(imgEditId, { cardBRL, cardText })}
                  placeholder="igual ao Pix"
                  className="mt-1 w-full"
                />
              </div>
              <div>
                <label className="font-pixel text-[8px] uppercase text-brand-label">
                  Pré-venda: envio a partir de
                </label>
                <Input
                  type="date"
                  value={rows[imgEditId]?.shipsFrom ?? ""}
                  onChange={(e) => patch(imgEditId, { shipsFrom: e.target.value })}
                  className="mt-1 w-full"
                />
              </div>
            </div>
            <p className="mt-2 text-[11px] text-slate-500">
              O preço da tabela vale para o Pix. O cartão sai em até 6x sem juros, sobre o preço no cartão. Deixe a data em
              branco quando o produto já estiver em estoque.
            </p>

            {kitsFailed ? (
              <LoadError className="mt-5" onRetry={loadKits}>
                Não carregou os kits deste produto.
              </LoadError>
            ) : (
              <KitsEditor
                trade={imgEditTrade}
                unitBRL={rows[imgEditId]?.askBRL || 0}
                kits={kitsByTrade[imgEditId] ?? []}
                onChanged={() => kitsList.saved("kits")}
              />
            )}

            {imgEditTrade.kind === "sealed" &&
              (packsFailed ? (
                <LoadError className="mt-5" onRetry={loadPacks}>
                  Não carregou os vínculos de embalagem deste produto.
                </LoadError>
              ) : (
                <PacksEditor
                  trade={imgEditTrade}
                  asParent={packsByTrade.parent[imgEditId]}
                  asChild={packsByTrade.child[imgEditId]}
                  candidates={holdings.filter((h) => h.kind === "sealed" && h.id !== imgEditId)}
                  opened={opened}
                  onOpened={setOpened}
                  onChanged={packsChanged}
                />
              ))}

            <div className="mt-5 flex items-center justify-between gap-2">
              <Button
                variant="ghost"
                onClick={() => patch(imgEditId, { imageURL: "" })}
                disabled={!(rows[imgEditId]?.imageURL ?? "")}
              >
                <X /> Remover
              </Button>
              <div className="flex items-center gap-2">
                <UnreadableNote items={unreadable} />
                <Button variant="ghost" onClick={closeEditor} whileStale>
                  Fechar
                </Button>
                <Button
                  variant="accent"
                  onClick={() => askAndSave(closeEditor)}
                  disabled={saving || unreadable.length > 0}
                >
                  <Save /> {saving ? "Salvando…" : dirty ? `Salvar ${itemCount(changed.size)}` : "Salvar"}
                </Button>
              </div>
            </div>
            {othersChanged > 0 && (
              <p className="mt-2 text-right text-[11px] text-amber-300">
                Salva também {othersChanged === 1 ? "1 outro item que você mudou" : `${othersChanged} outros itens que você mudou`}.
              </p>
            )}
            <WriteError className="mt-2 text-right">{saveFailed}</WriteError>
            </div>
          </div>
        </div>
      )}
    </div>
    </StaleContext.Provider>
  );
}

function SaveQuestions({
  doubts: { prices, undelivered },
  onConfirm,
  onCancel,
}: {
  doubts: SaveDoubts;
  // As datas que a pessoa pôs, pelo id do item.
  onConfirm: (dates: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const priceCount = prices.reduce((n, p) => n + p.count, 0);
  const noMark =
    undelivered.length === 1 ? "Este item não está marcado como entregue" : `${undelivered.length} itens não estão marcados como entregues`;
  const rightPrice = priceCount === 1 ? "Este preço está certo?" : `Estes ${priceCount} preços estão certos?`;
  const both = priceCount > 0 && undelivered.length > 0;
  const [dates, setDates] = useState<Record<string, string>>({});
  const allDated = undelivered.every((t) => dates[t.id]);
  return (
    <ConfirmDialog
      title={both ? "Confira antes de salvar" : priceCount > 0 ? rightPrice : noMark}
      cancel={priceCount > 0 ? "Voltar e corrigir" : "Voltar"}
      stayFirst={priceCount > 0}
      confirm={priceCount > 0 ? "Está certo, salvar" : allDated ? "Salvar com a data" : "Salvar sem data"}
      onCancel={onCancel}
      onConfirm={() => onConfirm(dates)}
    >
      {priceCount > 0 && (
        <ul className="max-h-64 space-y-2 overflow-y-auto">
          {prices.map((p) => (
            <li key={p.id}>
              <div className="line-clamp-2 font-semibold text-fg">{p.name}</div>
              <div className="tabular-nums">{p.text}</div>
            </li>
          ))}
        </ul>
      )}
      {undelivered.length > 0 && (
        <div className={both ? "mt-4 border-t-2 border-outline pt-3" : ""}>
          {both && <div className="font-semibold text-amber-300">{noMark}</div>}
          <p>Já está na loja? Se ainda não chegou, ponha a data: sem ela, o site promete postar em até 2 dias úteis.</p>
          <ul className="mt-2 max-h-56 space-y-3 overflow-y-auto pb-1">
            {undelivered.map((t) => (
              <li key={t.id}>
                <label className="block">
                  <span className="line-clamp-2 font-semibold text-fg">{t.name}</span>
                  <span className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                    Envio a partir de
                    <Input
                      type="date"
                      value={dates[t.id] ?? ""}
                      onChange={(e) => setDates((prev) => ({ ...prev, [t.id]: e.target.value }))}
                      className="w-40 max-md:h-11 max-md:text-base"
                    />
                  </span>
                </label>
                {t.others > 0 && <p className="mt-1 text-xs text-amber-300">{dateSpreadsNote(t.others)}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </ConfirmDialog>
  );
}

function UnreadableNote({ items }: { items: TradeView[] }) {
  if (items.length === 0) {
    return null;
  }
  const first = displayName(items[0]);
  return (
    <span role="alert" className="text-xs text-rose-300">
      Não entendi o preço de {items.length === 1 ? first : `${first} e mais ${items.length - 1}`}. Corrija para salvar.
    </span>
  );
}

function packNote(asParent: PackLink | undefined, asChild: PackLink | undefined): string {
  const notes: string[] = [];
  if (asChild) {
    notes.push(packStockNote(asChild));
  }
  if (asParent) {
    notes.push(`${asParent.units} × ${asParent.childName} por unidade`);
  }
  return notes.join(" · ");
}

const TAG =
  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] border-2 border-outline px-1.5 text-[10px] font-bold";

// Linha da tabela. A partir de 768 as células ficam por cima: quando o preço ganha a linha
// "= R$" ou o erro, a linha cresce para baixo e nome, total e botões não descem (lote 146).
// Abaixo de 768 a linha vira um cartão: caixa e quantidade, foto e nome em cima; preço à
// esquerda e botões à direita embaixo.
export const STOCK_ROW =
  "border-b-2 border-outline/15 last:border-0 hover:bg-raised/70 md:[&>td]:align-top max-md:grid max-md:grid-cols-[44px_minmax(0,1fr)_auto] max-md:items-start max-md:gap-x-2 max-md:border-outline max-md:p-3";

// memo: uma tecla no preço redesenha só a linha dela, e uma tecla na busca não redesenha
// as linhas que continuam na lista (G1232). Toda prop chega igual quando a linha não mudou.
const StockRow = memo(function StockRow({
  t,
  fx,
  row,
  onPatch,
  selected,
  onToggle,
  onEditImage,
  kits,
  others,
  packNote,
}: {
  t: TradeView;
  fx: number;
  row: RowState | undefined;
  onPatch: (id: string, next: Partial<RowState>) => void;
  selected: boolean;
  onToggle: (id: string) => void;
  onEditImage: (id: string) => void;
  kits: Kit[] | undefined;
  others: OtherLots | undefined;
  packNote: string;
}) {
  const ask = row?.askBRL ?? 0;
  const listed = Boolean(row?.listed);
  const featured = Boolean(row?.featured);
  const terms = Boolean(row?.shipsFrom) || (row?.cardBRL ?? 0) > 0;
  const ref = refBRL(t, fx);
  const wrongPrice = listed && priceHidden(ask, row?.cardBRL ?? 0);
  const live = listed && ask > 0 && !wrongPrice;
  // The Liga chip follows the draft flag so a click reacts immediately, but the
  // "needs reimport" state can only come from saved data — it compares the ledger
  // against what was actually sent to the store.
  const ligaFlag = Boolean(row?.ligaListed);
  const sync: LigaSync = !ligaFlag ? "off" : t.ligaListed ? ligaSync(t) : "sync";
  const total = ask * Math.max(t.qty, 1);
  const askUSD = fx > 0 ? ask * fx : 0;
  const [preview, setPreview] = useState<{ x: number; y: number } | null>(null);
  const { copied, refused, copy } = useCopy();
  const [artFailed, setArtFailed] = useState(false);
  const lacks = missingLabel(missingPhoto(t, row?.imageURL, artFailed), missingLanguage(t, gameIsMultiLang(getGame())));
  const siteUses = others ? siteNote(others) : "";

  const meta = rowMeta(t);

  const openPreview = (e: React.SyntheticEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(r.right + 12, window.innerWidth - PREVIEW_W - 12);
    const y = Math.min(
      Math.max(r.top + r.height / 2 - PREVIEW_H / 2, 12),
      window.innerHeight - PREVIEW_H - 12,
    );
    setPreview({ x, y });
  };

  return (
    <tr id={`item-${t.id}`} className={`${STOCK_ROW} ${selected ? "bg-brand/10" : ""}`}>
      <td className="px-3 py-2 text-center max-md:col-start-1 max-md:row-start-1 max-md:flex max-md:min-h-11 max-md:items-center max-md:justify-center max-md:p-0">
        <Checkbox checked={selected} onChange={() => onToggle(t.id)} aria-label={`Selecionar ${t.name}`} />
      </td>
      <td className="px-3 py-2 max-md:col-span-2 max-md:col-start-2 max-md:row-start-1 max-md:p-0 md:w-full md:max-w-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onEditImage(t.id)}
            onMouseEnter={openPreview}
            onMouseLeave={() => setPreview(null)}
            onFocus={openPreview}
            onBlur={() => setPreview(null)}
            title="Imagem, preço no cartão, pré-venda, kits e embalagem"
            className="group relative h-12 w-[34px] shrink-0 overflow-hidden rounded"
          >
            <CardArt
              set={t.set}
              number={t.number}
              name={t.name}
              productID={productIDFromTcgURL(t.tcgUrl)}
              imageURL={row?.imageURL}
              onMissing={setArtFailed}
              className="h-12 w-[34px] rounded"
            />
            <span className="absolute inset-0 flex items-center justify-center bg-outline/55 opacity-0 transition-opacity group-hover:opacity-100">
              <ImagePlus className="h-3.5 w-3.5 text-white" />
            </span>
          </button>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1">
              <div className="line-clamp-2 font-medium leading-tight text-slate-100" title={t.name}>
                {displayName(t)}
              </div>
              <CopyButton copied={copied} text={displayName(t)} onCopy={copy} />
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1">
              {meta && <span className="font-mono text-[10px] text-slate-400">{meta}</span>}
              {row?.shipsFrom ? (
                <span className={`${TAG} bg-brand/20 text-brand-label`}>Pré-venda · envio {shipsFromLabel(row.shipsFrom)}</span>
              ) : (
                !t.delivered && <span className={`${TAG} bg-amber-500/10 text-amber-300`}>Sem marca de entregue</span>
              )}
              {lacks && <span className={`${TAG} bg-raised text-slate-300`}>{lacks}</span>}
              {kits && kits.length > 0 && (
                <button
                  type="button"
                  onClick={() => onEditImage(t.id)}
                  title={`${kits.map((k) => `${k.units} un. ${brl2(k.askBRL)}${k.listed ? "" : " (oculto)"}`).join(" · ")} — clique para editar`}
                  className={`${TAG} bg-brand/20 text-brand-label hover:bg-brand/30`}
                >
                  <Layers className="h-3 w-3" /> {kits.length === 1 ? "1 kit" : `${kits.length} kits`}
                </button>
              )}
              {packNote && (
                <button
                  type="button"
                  onClick={() => onEditImage(t.id)}
                  title={`${packNote} — clique para editar`}
                  className={`${TAG} bg-brand/20 text-brand-label hover:bg-brand/30`}
                >
                  <PackageOpen className="h-3 w-3" /> Embalagem
                </button>
              )}
            </div>
            {others && (
              <p className="mt-1 text-[11px] leading-tight text-slate-400">
                {otherLotsNote(others)}
                {siteUses && <strong className="font-semibold text-amber-300"> {siteUses}</strong>}
              </p>
            )}
            {refused && <CopyByHand text={refused} className="my-1.5 w-60 px-3 py-2 text-xs" />}
          </div>
        </div>
        {preview && (
          <div
            className="pointer-events-none fixed z-40 overflow-hidden rounded-[12px] border-[3px] border-outline bg-panel shadow-2xl shadow-black/60"
            style={{ left: preview.x, top: preview.y, width: PREVIEW_W, height: PREVIEW_H }}
          >
            <CardArt
              set={t.set}
              number={t.number}
              name={t.name}
              productID={productIDFromTcgURL(t.tcgUrl)}
              imageURL={row?.imageURL}
              className="h-full w-full"
            />
          </div>
        )}
      </td>
      {/* Qtd, TCG e Total: md:pt-4 põe a 1ª linha do texto no meio do campo de preço (lote 146). */}
      <td className="px-3 py-2 text-right tabular-nums text-slate-300 md:pt-4 max-md:col-start-1 max-md:row-start-1 max-md:px-0 max-md:pb-0 max-md:pt-11 max-md:text-center max-md:text-xs">
        {t.qty}
        <span className="md:hidden"> un.</span>
      </td>
      <td className="px-3 py-2 text-right tabular-nums text-slate-400 md:pt-4 max-md:hidden">{ref > 0 ? brl0(ref) : "—"}</td>
      <td className="px-3 py-2 text-right max-md:col-span-2 max-md:col-start-1 max-md:row-span-2 max-md:row-start-2 max-md:w-32 max-md:px-0 max-md:pb-0 max-md:[&_input]:h-11 max-md:[&_input]:text-base">
        <div className="flex items-start justify-end gap-1">
          <span className="pt-2.5 text-xs text-slate-500">R$</span>
          <div className="w-24 text-right">
            <PriceInput
              value={ask}
              unread={row?.askText}
              onChange={(askBRL, askText) => onPatch(t.id, { askBRL, askText })}
              placeholder="0"
              className="w-full text-right"
              aria-label={`Preço de ${displayName(t)}`}
            />
          </div>
        </div>
        {ask > 0 && fx > 0 && !isBRGame() && (
          <div className="mt-0.5 text-[10px] leading-tight tabular-nums text-slate-500">≈ {usd(askUSD)}</div>
        )}
        {t.buyBRL > 0 && (
          <div className="mt-0.5 whitespace-nowrap text-[11px] leading-tight tabular-nums text-slate-400">custou {brl2(t.buyBRL)}</div>
        )}
        {(row?.cardBRL ?? 0) > 0 && (
          <div className="mt-0.5 whitespace-nowrap text-[11px] leading-tight tabular-nums text-slate-400">cartão {brl2(row?.cardBRL ?? 0)}</div>
        )}
      </td>
      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-300 md:pt-4 max-md:hidden">{ask > 0 ? brl0(total) : "—"}</td>
      <td className="px-3 py-2 text-center max-md:col-start-3 max-md:row-start-2 max-md:p-0 max-md:pt-2 max-md:text-right max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-9 max-md:[&_button]:justify-center">
        <div className="inline-flex items-center gap-1">
          <button
            onClick={() => onPatch(t.id, { listed: !listed })}
            title={
              live
                ? "Na vitrine — clique para ocultar"
                : wrongPrice
                  ? "Fora da venda: Pix menor que a metade do cartão"
                  : listed
                    ? "À venda, mas falta preço"
                    : "Oculta — clique para colocar à venda"
            }
            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[8px] border-2 border-outline px-2 py-1 text-xs font-bold ${
              live
                ? "bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                : listed
                  ? "bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                  : "bg-panel text-slate-400 hover:bg-raised"
            }`}
          >
            {live ? <Check className="h-3 w-3" /> : <Store className="h-3 w-3" />}
            {live ? "À venda" : wrongPrice ? "Preço errado" : listed ? "Sem preço" : "Oculta"}
          </button>
          {(t.kind === "sealed" || t.kind === "accessory") && (
            <button
              onClick={() => onPatch(t.id, { featured: !featured })}
              title={featured ? "Destaque na home — clique para remover" : "Marcar como destaque na home"}
              aria-label={featured ? `Remover destaque de ${t.name}` : `Destacar ${t.name}`}
              className={`inline-flex items-center rounded-[8px] border-2 border-outline p-1 ${
                featured
                  ? "bg-brand/20 text-brand-label hover:bg-brand/30"
                  : "bg-panel text-slate-500 hover:bg-raised hover:text-slate-300"
              }`}
            >
              <Star className={`h-3 w-3 ${featured ? "fill-current" : ""}`} />
            </button>
          )}
          <button
            onClick={() => onEditImage(t.id)}
            title={terms ? "Pré-venda / preço no cartão configurados — clique para editar" : "Configurar pré-venda e preço no cartão"}
            aria-label={`Pré-venda e preço no cartão de ${t.name}`}
            className={`inline-flex items-center rounded-[8px] border-2 border-outline p-1 ${
              terms
                ? "bg-brand/20 text-brand-label hover:bg-brand/30"
                : "bg-panel text-slate-500 hover:bg-raised hover:text-slate-300"
            }`}
          >
            <CalendarClock className="h-3 w-3" />
          </button>
        </div>
      </td>
      <td className="px-3 py-2 text-center max-md:col-start-3 max-md:row-start-3 max-md:p-0 max-md:pt-2 max-md:text-right max-md:[&_button]:min-h-11">
        <button
          onClick={() => onPatch(t.id, { ligaListed: !ligaFlag })}
          title={
            sync === "stale"
              ? `Cadastrada na Liga com ${t.ligaQty} un. a ${brl(t.ligaPriceBRL ?? 0)} — o estoque mudou desde então, precisa reimportar`
              : sync === "sync"
                ? "Cadastrada na LigaMagic — clique para desmarcar"
                : "Fora da LigaMagic — clique para marcar como cadastrada"
          }
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-[8px] border-2 border-outline px-2 py-1 text-xs font-bold ${
            sync === "sync"
              ? "bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
              : sync === "stale"
                ? "bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                : "bg-panel text-slate-400 hover:bg-raised"
          }`}
        >
          {sync === "sync" ? (
            <Check className="h-3 w-3" />
          ) : sync === "stale" ? (
            <AlertTriangle className="h-3 w-3" />
          ) : (
            <Tags className="h-3 w-3" />
          )}
          {sync === "sync" ? "Na Liga" : sync === "stale" ? "Reimportar" : "Fora"}
        </button>
      </td>
    </tr>
  );
});

function CopyButton({ text, copied, onCopy }: { text: string; copied: boolean; onCopy: (text: string) => void }) {
  return (
    <button
      type="button"
      onClick={() => onCopy(text)}
      title={copied ? "Copiado" : "Copiar nome"}
      aria-label={`Copiar nome ${text}`}
      className="shrink-0 rounded p-1 text-slate-500 hover:bg-raised hover:text-slate-200"
    >
      {copied ? (
        <Check className="h-3.5 w-3.5 text-emerald-400" />
      ) : (
        <Copy className="h-3.5 w-3.5" />
      )}
    </button>
  );
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <EmptyState>
      {children}
    </EmptyState>
  );
}
