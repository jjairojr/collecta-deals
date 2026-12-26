import { Fragment, createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpDown,
  Boxes,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Coins,
  Download,
  FolderInput,
  HandCoins,
  Link2,
  Merge,
  Package,
  PackageOpen,
  Pencil,
  Plus,
  ShoppingCart,
  Trash2,
  Truck,
  Undo2,
  Unlink,
  X,
} from "lucide-react";
import {
  addPurchaseItem,
  attachPurchaseItems,
  createPurchase,
  createTrade,
  deletePurchase,
  deleteTrade,
  detachPurchaseItems,
  gameIsMultiLang,
  getAllPortfolio,
  getGames,
  getPacks,
  listPurchases,
  markPurchaseDelivered,
  markTradeDelivered,
  mergeTrades,
  moveTrade,
  productIDFromTcgURL,
  sellTrade,
  unsellTrade,
  updatePurchase,
  updateTrade,
  type AllPortfolioResponse,
  type GameInfo,
  type ItemRef,
  type PackLink,
  type PortfolioSummary,
  type PurchaseItem,
  type PurchaseView,
  type QuoteMatch,
  type Trade,
  type TradePatch,
} from "../api";
import { toCSV, downloadCSV } from "../csv";
import { brl2, dayLabel, usd } from "../format";
import { moneyOf, moneyText, optionalMoneyOf, readMoney } from "../money";
import type { OpenedNote } from "../packOpening";
import { qtyOf, unitsToSell } from "../quantity";
import {
  knownProducts,
  languageOf,
  languageOptions,
  stillSame,
  withLanguage,
  type Known,
  type Lang,
  type Typed,
} from "../sameProduct";
import { itemTraits, soldTraits } from "../itemLabel";
import { searchWords } from "../search";
import {
  DELIVER_ALL_LABEL,
  DELIVER_ALL_SHORT,
  deliverAllConfirm,
  deliverAllDone,
  deliverAllError,
  purchaseLots,
  toDeliver,
} from "../deliveryMark";
import { SOLD_MS, soldNote, type Sold } from "../soldNote";
import { reservedOrders, reservedWarning, siteNote } from "../counterReserve";
import { addCostSaved, dropCostSaved, type CostSaved } from "../costNote";
import { StaleContext, useListReader, useStale } from "../staleList";
import { onFocusBack } from "../focusReload";
import CardArt from "./CardArt";
import CostSavedNotice, { FLOATING_NOTICE, NoticeStack } from "./CostSavedNotice";
import DoneNotice from "./DoneNotice";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import OpenPackForm from "./OpenPackForm";
import StaleNotice, { StaleRow } from "./StaleNotice";
import { PhotoStrip, PhotoViewer, isOwnPhoto, photosOf, usePhotoUpload } from "./ItemPhotos";
import KnownProducts from "./KnownProducts";
import PhotoLeftNotice, { usePhotosLeft } from "./PhotosLeft";
import PhotoPick from "./PhotoPick";
import SaleExitSelect, { DEFAULT_EXIT, exitFields, type SaleExit } from "./SaleExitSelect";
import SearchNotice from "./SearchNotice";
import { Chip } from "./ui/chip";
import { useCardSearch } from "../useCardSearch";
import { changedFields, useUnsaved } from "../unsaved";
import { type PurchasesTab, purchasesParams, readPurchasesPlace, useAddress } from "../pageAddress";
import { WRITE_OFF_NOTE, buyerField, exitButton, firstTab, isNarrow, saleNote, soldLine, stays, useNarrow } from "../counterScreen";
import { lotChange, lotFor, lotShort, noteSent, type SentLot } from "../sentLot";
import {
  ACCESSORIES,
  foundElsewhere,
  itemLook,
  keepItem,
  kindOf,
  orderItems,
  orderText,
  primeItemTexts,
  noCost,
  showsEmptyOrder,
  type ItemKind,
  type SentItem,
  type StatusFilter,
  type StockFilter,
  type StockPlace,
} from "../stockView";
import { confirmUndo } from "../undoSale";
import { renameCheckOf, renameDialogProps, renameDoneText, type RenameCheck } from "../renameWarning";
import { ConfirmDialog } from "./ui/confirm";
import { useFormWrite, useWrite, type Look } from "../useWrite";
import WriteError from "./WriteError";
import { Kpi } from "./ui/kpi";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Checkbox, type CheckboxProps } from "./ui/checkbox";
import { EnterForm, Missing } from "./ui/enter-form";
import { Input } from "./ui/input";
import { Menu, type MenuItem } from "./ui/menu";
import { MoneyInput, moneyRow } from "./ui/money-input";
import { QtyInput } from "./ui/qty-input";
import { Select } from "./ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { plural } from "../orderReturn";

// Depois de anos de lançamentos os avulsos são centenas: a tabela corta aqui e
// diz quantos ficaram de fora, para a busca continuar respondendo.
const LOOSE_LIMIT = 200;

const kindLabels: Record<ItemKind, string> = {
  single: "Carta",
  sealed: "Selado",
  accessory: "Acessório",
};

/** Caixa de marcar com área de toque de 44 px no rótulo, sem mudar o desenho. */
function TapCheckbox(props: CheckboxProps) {
  return (
    <label className="relative after:absolute after:-inset-3.5 after:content-['']">
      <Checkbox {...props} />
    </label>
  );
}

// tradeGame says which ledger a write should hit: accessories live in the shared
// one, which the endpoints reach when no game is sent.
function tradeGame(item: PurchaseItem): string | undefined {
  return item.game === ACCESSORIES ? undefined : item.game;
}

// Categorias na ordem em que uma compra é conferida: as cartas, que são o grosso
// do pedido, depois os selados e por último os acessórios.
const GROUP_ORDER: ItemKind[] = ["single", "sealed", "accessory"];

const groupLabels: Record<ItemKind, string> = {
  single: "Cartas",
  sealed: "Selados",
  accessory: "Acessórios",
};

const statusLabels: Record<StatusFilter, string> = {
  holding: "Em estoque",
  sold: "Vendidos",
  all: "Todos",
};

type SortKey = "name" | "game" | "qty" | "unit" | "cost" | "date";

interface SortState {
  key: SortKey;
  dir: "asc" | "desc";
}

function sortValue(item: PurchaseItem, key: SortKey): string | number {
  switch (key) {
    case "game":
      return item.gameName;
    case "qty":
      return item.qty;
    case "unit":
      return item.buyBRL;
    case "cost":
      return item.costBRL;
    case "date":
      return item.buyDate ?? "";
    default:
      return item.name.toLowerCase();
  }
}

function sortItems(list: PurchaseItem[], sort: SortState): PurchaseItem[] {
  const dir = sort.dir === "asc" ? 1 : -1;
  return [...list].sort((a, b) => {
    const va = sortValue(a, sort.key);
    const vb = sortValue(b, sort.key);
    if (va === vb) {
      return a.name.localeCompare(b.name);
    }
    return (
      (typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb))) *
      dir
    );
  });
}

function useSort(initial: SortState): [SortState, (key: SortKey) => void] {
  const [sort, setSort] = useState<SortState>(initial);
  const toggle = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" }));
  return [sort, toggle];
}

// SortHead is a column header that sorts by its own key, showing which way the
// list is ordered right now.
function SortHead({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string;
  sortKey: SortKey;
  sort: SortState;
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === sortKey;
  return (
    <TableHead className={className}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 uppercase transition-colors hover:text-fg max-sm:-m-4 max-sm:p-4 ${active ? "text-fg" : ""}`}
      >
        {label}
        <ArrowUpDown className={`h-3 w-3 ${active ? "opacity-100" : "opacity-30"}`} />
      </button>
    </TableHead>
  );
}

// today is the local date: toISOString would roll over to tomorrow every evening
// in São Paulo, dating a purchase or a sale a day ahead.
function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function askOf(item: PurchaseItem): number {
  return item.askBRL || item.ligaPriceBRL || 0;
}

// G332: o aviso de troca de nome leva a Pedidos, e ao pedido, de dentro do Editar.
const OpenOrderContext = createContext<(id?: string) => void>(() => {});

export default function PurchasesPage({
  onPublish,
  onOpenOrder = () => {},
}: {
  onPublish: (game?: string, id?: string) => void;
  onOpenOrder?: (id?: string) => void;
}) {
  const [orders, setOrders] = useState<PurchaseView[]>([]);
  const [loose, setLoose] = useState<PurchaseItem[]>([]);
  const [games, setGames] = useState<GameInfo[]>([]);
  const [gamesFailed, setGamesFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const { error, loading, stale, load, saved } = useListReader(
    listPurchases,
    (r) => {
      // O texto de busca fica pronto na carga, e cada tecla só compara (G1236).
      for (const o of r.purchases) {
        orderText(o);
        primeItemTexts(o.items);
      }
      primeItemTexts(r.unassigned);
      setOrders(r.purchases);
      setLoose(r.unassigned);
      setLoaded(true);
    },
    "falha ao carregar as compras",
  );
  // G1257: a tela abre como estava no endereço, e cada mudança volta para ele.
  const [start] = useState(() => readPurchasesPlace(window.location.search));
  const [tab, setTab] = useState<PurchasesTab>(() => start.tab ?? firstTab(isNarrow()));
  // No celular o resumo fica recolhido; no computador fica sempre aberto.
  const narrow = useNarrow();
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [query, setQuery] = useState(start.query);
  const [gameFilter, setGameFilter] = useState<string>(start.game);
  const [creating, setCreating] = useState(false);
  const [addingLoose, setAddingLoose] = useState(false);
  const [open, setOpen] = useState<string | null>(start.open);
  const [status, setStatus] = useState<StatusFilter>(start.status);
  const [kinds, setKinds] = useState<Set<ItemKind>>(() => new Set(start.kinds));
  const [transitOnly, setTransitOnly] = useState(start.transitOnly);
  const [noCostOnly, setNoCostOnly] = useState(start.noCostOnly);
  useAddress(
    purchasesParams(
      { tab, query, status, kinds: [...kinds], transitOnly, noCostOnly, open, game: gameFilter },
      firstTab(narrow),
    ),
  );

  // Os vínculos de embalagem são por jogo, e só selado tem.
  const sealedGames = useRef<string[]>([]);
  const [packs, setPacks] = useState<PackLink[]>([]);
  const packsList = useListReader(
    async () => (await Promise.all(sealedGames.current.map((g) => getPacks(g)))).flat(),
    setPacks,
    "Tente de novo em instantes.",
  );
  const loadPacks = packsList.load;
  useEffect(() => {
    const held = [...orders.flatMap((o) => o.items), ...loose].filter((it) => it.kind === "sealed" && !it.realized);
    sealedGames.current = [...new Set(held.map((it) => it.game))];
    if (sealedGames.current.length > 0) {
      void loadPacks();
    }
  }, [orders, loose, loadPacks]);
  const packOf = useMemo(() => new Map(packs.flatMap((p) => p.parentIDs.map((id) => [id, p] as const))), [packs]);

  const [opened, setOpened] = useState<OpenedNote | null>(null);
  // Estáveis, para a linha memorizada não redesenhar a cada tecla (G1236).
  const noteOpened = useCallback((note: OpenedNote | null) => {
    setSold(null);
    setOpened(note);
  }, []);

  const [sold, setSold] = useState<Sold | null>(null);
  const noteSold = useCallback((sale: Sold) => {
    setOpened(null);
    setSold(sale);
  }, []);
  useEffect(() => {
    if (sold) {
      const id = window.setTimeout(() => setSold(null), SOLD_MS);
      return () => window.clearTimeout(id);
    }
  }, [sold]);

  // Um aviso por custo salvo, até 3, cada um com o próprio Desfazer e os próprios 8 s.
  const [costSaved, setCostSaved] = useState<CostSaved[]>([]);
  const costSeq = useRef(0);
  const noteCost = useCallback((s: CostSaved) => {
    costSeq.current += 1;
    setCostSaved((list) => addCostSaved(list, { ...s, at: costSeq.current }));
  }, []);
  const dropCost = (id: string) => setCostSaved((list) => dropCostSaved(list, id));
  // Mouse em cima do canto de baixo pausa a contagem; sem aviso, nada fica pausado.
  const [costPaused, setCostPaused] = useState(false);
  useEffect(() => {
    if (costSaved.length === 0) {
      setCostPaused(false);
    }
  }, [costSaved.length]);

  // Os outros filtros podem esconder o que acabou de sair.
  const showSold = () => {
    setSold(null);
    setStatus("sold");
    setTransitOnly(false);
    setNoCostOnly(false);
  };

  const toggleKind = (kind: ItemKind) =>
    setKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) {
        next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });

  useEffect(() => {
    load();
  }, [load]);

  // Compras também muda por fora (baixa de venda, cadastro por script), então a
  // tela recarrega ao voltar o foco em vez de ficar parada no que abriu. Uma leitura
  // por volta, com intervalo mínimo entre elas (G1233).
  useEffect(() => onFocusBack(() => void load()), [load]);

  const loadGames = useCallback(async () => {
    try {
      setGames((await getGames()).games);
      setGamesFailed(false);
    } catch {
      setGamesFailed(true);
    }
  }, []);

  useEffect(() => {
    void loadGames();
  }, [loadGames]);

  const q = query.trim();
  // One filter set drives both tabs: an item is shown when its game, category,
  // status and the search all match. Orders keep their own totals, which stay the
  // full order — a filter narrows what is listed, never what was paid.
  const filter = useMemo<StockFilter>(
    () => ({ q, words: searchWords(q), game: gameFilter, kinds, status, transitOnly, noCostOnly }),
    [q, gameFilter, kinds, status, transitOnly, noCostOnly],
  );
  const keep = useCallback((item: PurchaseItem) => keepItem(item, filter), [filter]);

  const visibleOrders = useMemo(
    () =>
      orders
        .flatMap((o) => {
          const items = orderItems(o, filter);
          return items ? [{ ...o, items }] : [];
        }),
    [orders, filter],
  );
  // G1256: só conta quando a lista de Compras fica vazia com uma busca.
  const elsewhere = useMemo(
    () => (tab === "orders" && visibleOrders.length === 0 ? foundElsewhere(orders, filter) : null),
    [tab, visibleOrders, orders, filter],
  );
  const visibleLoose = useMemo(() => loose.filter(keep), [loose, keep]);
  // A aba Itens é o estoque inteiro numa lista só, venha o item de um pedido ou
  // não.
  const allItems = useMemo(() => [...orders.flatMap((o) => o.items), ...loose], [orders, loose]);
  const visibleAll = useMemo(() => allItems.filter(keep), [allItems, keep]);
  const clearFilter = () => {
    setQuery("");
    setGameFilter("all");
    setKinds(new Set());
    setStatus((s) => (s === "sold" ? "holding" : s));
    setTransitOnly(false);
    setNoCostOnly(false);
  };
  const lookForItem = (place: StockPlace) => (sent: SentItem) => {
    const list = place.tab === "items" ? visibleAll : visibleLoose;
    const listed = list.filter((it) => kindOf(it) === kindOf(sent.item)).length;
    return itemLook(sent, place, filter, { listed, limit: LOOSE_LIMIT }, { clear: clearFilter, items: () => setTab("items") });
  };
  const missingCost = useMemo(() => {
    const rows = allItems.filter(
      (it) => noCost(it) && (status === "all" || (status === "sold") === it.realized),
    );
    return { count: rows.length, askBRL: rows.reduce((s, it) => s + askOf(it) * it.qty, 0) };
  }, [allItems, status]);

  const totals = useMemo(() => {
    let spent = 0;
    let units = 0;
    let items = 0;
    let sold = 0;
    let proceeds = 0;
    for (const o of visibleOrders) {
      spent += o.totalBRL;
      units += o.units;
      items += o.items.length;
      sold += o.sold;
      proceeds += o.proceedsBRL;
    }
    return { spent, units, items, sold, proceeds };
  }, [visibleOrders]);

  const gameOptions = useMemo(
    () => [...games.map((g) => ({ id: g.id, name: g.name })), { id: ACCESSORIES, name: "Acessórios" }],
    [games],
  );

  if (loading) {
    return <EmptyState>Carregando compras…</EmptyState>;
  }
  // A tela recarrega sozinha ao voltar o foco: se essa leitura falha, o que já
  // estava aberto fica (inclusive um formulário pela metade) e o aviso vai no topo.
  const loadError = error && <LoadError onRetry={load}>{`Não carregou as compras. ${error}`}</LoadError>;
  if (loadError && !loaded) {
    return loadError;
  }

  return (
    <div className="space-y-6">
      {loadError}
      <OpenOrderContext.Provider value={onOpenOrder}>
      <StaleContext.Provider value={stale}>
      {/* No celular as abas e a busca vêm primeiro, e o resumo fica recolhido. */}
      <div className="flex flex-col gap-6">
      <details
        className="group"
        open={!narrow || summaryOpen}
        onToggle={(e) => {
          if (narrow) {
            setSummaryOpen(e.currentTarget.open);
          }
        }}
      >
      <summary className="flex h-11 cursor-pointer list-none items-center gap-2 rounded-[8px] border-2 border-outline bg-panel px-3 text-sm font-bold text-slate-300 sm:hidden [&::-webkit-details-marker]:hidden">
        <ChevronRight className="h-4 w-4 transition-transform group-open:rotate-90" />
        Resumo do estoque
      </summary>
      <div className="space-y-6 max-sm:mt-3">
      <p className="max-w-2xl text-sm text-slate-400">
        Cada compra é um pedido com data, vendedor e frete. O frete entra no custo dos itens. Item comprado
        fora de um pedido é avulso.
      </p>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          icon={<Coins className="h-5 w-5" />}
          label="Total em compras"
          value={brl2(totals.spent)}
          sub={`${visibleOrders.length} ${visibleOrders.length === 1 ? "compra" : "compras"} no filtro`}
        />
        <Kpi
          icon={<Package className="h-5 w-5" />}
          label="Itens comprados"
          value={String(totals.items)}
          sub={plural(totals.units, "unidade", "unidades")}
        />
        <Kpi
          icon={<ShoppingCart className="h-5 w-5" />}
          label="Já vendido"
          value={brl2(totals.proceeds)}
          sub={`${plural(totals.sold, "item", "itens")} desses pedidos`}
        />
        <Kpi
          icon={<Boxes className="h-5 w-5" />}
          label="Itens avulsos"
          value={String(loose.length)}
          sub="lançados fora de uma compra"
        />
      </div>

      {missingCost.count > 0 && (
        <p className="text-[11px] text-amber-300">
          {missingCost.count} {missingCost.count === 1 ? "lote sem custo" : "lotes sem custo"}
          {missingCost.askBRL > 0 ? ` (${brl2(missingCost.askBRL)} a preço de venda)` : ""}. Filtre por
          “Sem custo” e preencha na linha.
        </p>
      )}

      <GameSummary active={gameFilter} onPick={setGameFilter} />
      </div>
      </details>

      {gamesFailed && <LoadError onRetry={loadGames}>Não carregou a lista de jogos do filtro e do cadastro.</LoadError>}

      <div className="flex flex-wrap items-center gap-2 max-sm:order-first">
        <Chip active={tab === "orders"} onClick={() => setTab("orders")}>
          Compras · {orders.length}
        </Chip>
        <Chip active={tab === "items"} onClick={() => setTab("items")}>
          Itens · {allItems.length}
        </Chip>
        <Chip active={tab === "loose"} onClick={() => setTab("loose")}>
          Avulsos · {loose.length}
        </Chip>
        <div className="ml-auto flex flex-wrap items-center gap-2 max-sm:w-full">
          <Input
            type="search"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar carta, vendedor, data, nota…"
            className="w-56 max-sm:h-11 max-sm:w-full max-sm:text-base sm:[&::-webkit-search-cancel-button]:appearance-none"
          />
          <div className="w-44">
            <Select value={gameFilter} onChange={(e) => setGameFilter(e.target.value)} className="max-sm:h-11 max-sm:text-base">
              <option value="all">Todos os jogos</option>
              {gameOptions.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </Select>
          </div>
          {tab === "items" && (
            <Button
              variant="outline"
              className="max-sm:hidden"
              onClick={() => exportItems(visibleAll)}
              disabled={visibleAll.length === 0}
              title="Baixar a lista filtrada como planilha"
            >
              <Download className="h-4 w-4" />
              Exportar CSV
            </Button>
          )}
          {tab === "orders" ? (
            <Button variant="primary" className="max-sm:h-11" onClick={() => setCreating((v) => !v)}>
              {creating ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {creating ? "Cancelar" : "Nova compra"}
            </Button>
          ) : (
            <Button variant="primary" className="max-sm:h-11" onClick={() => setAddingLoose((v) => !v)}>
              {addingLoose ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {addingLoose ? "Fechar" : "Novo item avulso"}
            </Button>
          )}
        </div>
      </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b-[3px] border-outline pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(Object.keys(statusLabels) as StatusFilter[]).map((s) => (
            <Chip key={s} active={status === s} onClick={() => setStatus(s)}>
              {statusLabels[s]}
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {GROUP_ORDER.map((kind) => (
            <Chip key={kind} active={kinds.has(kind)} onClick={() => toggleKind(kind)}>
              {groupLabels[kind]}
            </Chip>
          ))}
        </div>
        <Chip active={transitOnly} onClick={() => setTransitOnly((v) => !v)}>
          <span className="inline-flex items-center gap-1">
            <Truck className="h-3 w-3" /> Sem marca de entregue
          </span>
        </Chip>
        <Chip active={noCostOnly} onClick={() => setNoCostOnly((v) => !v)}>
          Sem custo · {missingCost.count}
        </Chip>
        <span className="ml-auto text-[11px] text-slate-500">
          {kinds.size === 0 ? "todas as categorias" : `${kinds.size} de 3 categorias`}
        </span>
      </div>

      <StaleNotice at="new" />
      {(sold || costSaved.length > 0) && (
        <NoticeStack onPause={setCostPaused}>
          {sold && (
            <DoneNotice
              className={FLOATING_NOTICE}
              detail={siteNote(sold.siteOrders)}
              action={
                <Button variant="ghost" size="sm" className="max-sm:h-11" onClick={showSold} whileStale>
                  Ver em Vendidos
                </Button>
              }
            >
              {soldNote(sold)}
            </DoneNotice>
          )}
          {costSaved.map((c) => (
            <CostSavedNotice
              key={`${c.id}:${c.at}`}
              saved={c}
              paused={costPaused}
              onExpired={() => dropCost(c.id)}
              onUndone={async () => {
                dropCost(c.id);
                await saved(c.id);
              }}
            />
          ))}
        </NoticeStack>
      )}
      {opened && (
        <DoneNotice
          className="sticky top-20 z-20 bg-panel"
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
      {packsList.error && (
        <LoadError onRetry={loadPacks}>Não carregou os vínculos de embalagem. Sem eles, “Abrir caixa” não aparece.</LoadError>
      )}
      {tab === "orders" && creating && (
        <PurchaseForm
          onCancel={() => setCreating(false)}
          onSaved={async (id) => {
            setCreating(false);
            await saved("new");
            setOpen(id);
          }}
          reread={() => saved("new", true)}
          lookFor={() => (showsEmptyOrder(filter) ? null : { text: "Confira sem o filtro.", go: clearFilter })}
        />
      )}

      {tab !== "orders" && addingLoose && (
        <AddItemForm
          defaultTarget=""
          defaultGame={gameFilter === "all" ? undefined : gameFilter}
          stock={allItems}
          orders={orders}
          games={gameOptions}
          onCancel={() => setAddingLoose(false)}
          onSaved={() => saved("new")}
          onPublish={onPublish}
          reread={() => saved("new", true)}
          lookFor={lookForItem({ tab })}
        />
      )}

      {tab === "items" ? (
        <ItemsList
          items={visibleAll}
          orders={orders}
          games={gameOptions}
          total={allItems.length}
          onChanged={saved}
          packOf={packOf}
          onOpened={noteOpened}
          onSold={noteSold}
          onCostSaved={noteCost}
          empty="Nada em estoque ainda — lance a primeira compra."
        />
      ) : tab === "orders" ? (
        visibleOrders.length === 0 ? (
          <EmptyState
            hint={elsewhere ? undefined : orders.length > 0 ? "ajuste a busca, o jogo ou os filtros" : "clique em Nova compra"}
          >
            {orders.length > 0 ? "Nenhuma compra bate com o filtro." : "Nenhuma compra registrada ainda."}
            {elsewhere && (
              <span role="status" className="mt-3 flex flex-wrap items-center justify-center gap-3 font-semibold text-slate-300">
                {`${elsewhere.count} em ${statusLabels[elsewhere.status]}`}
                <Button variant="outline" size="sm" className="max-sm:h-11" onClick={() => setStatus(elsewhere.status)}>
                  Ver em {statusLabels[elsewhere.status]}
                </Button>
              </span>
            )}
          </EmptyState>
        ) : (
          <div className="space-y-3">
            {visibleOrders.map((o) => (
              <OrderCard
                key={o.id}
                order={o}
                orders={orders}
                stock={allItems}
                games={gameOptions}
                open={open === o.id}
                onToggle={() => setOpen((k) => (k === o.id ? null : o.id))}
                onChanged={saved}
                packOf={packOf}
                onOpened={noteOpened}
                onSold={noteSold}
                onCostSaved={noteCost}
                onPublish={onPublish}
                lookFor={lookForItem({ tab: "order", id: o.id })}
              />
            ))}
          </div>
        )
      ) : (
        <ItemsList
          items={visibleLoose}
          orders={orders}
          games={gameOptions}
          total={loose.length}
          onChanged={saved}
          packOf={packOf}
          onOpened={noteOpened}
          onSold={noteSold}
          onCostSaved={noteCost}
        />
      )}
      </StaleContext.Provider>
      </OpenOrderContext.Provider>
    </div>
  );
}

const CSV_HEADERS = [
  "status",
  "jogo",
  "tipo",
  "numero",
  "nome",
  "colecao",
  "variante",
  "condicao",
  "qtd",
  "loja",
  "data_compra",
  "entregue",
  "custo_brl",
  "vendido_brl",
  "data_venda",
  "canal",
  "comprador",
];

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function exportItems(items: PurchaseItem[]) {
  const rows = items.map((it) => [
    it.realized ? "vendido" : "estoque",
    it.gameName,
    kindLabels[kindOf(it)],
    it.number,
    it.name,
    it.set,
    it.variant ?? "",
    it.condition ?? "",
    it.qty,
    it.store ?? "",
    it.buyDate ?? "",
    it.realized ? "" : it.delivered ? "sim" : "não",
    round2(it.costBRL),
    it.realized ? round2(it.valueBRL) : "",
    it.sellDate ?? "",
    it.channel ?? "",
    it.buyer ?? "",
  ]);
  downloadCSV(`itens-${today()}.csv`, toCSV(CSV_HEADERS, rows));
}

const totalInvested = (s: PortfolioSummary) => s.investedBRL + s.costOfSoldBRL;

function GameSummary({ active, onPick }: { active: string; onPick: (id: string) => void }) {
  const [data, setData] = useState<AllPortfolioResponse | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getAllPortfolio(90));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (failed) {
    return <LoadError onRetry={load}>Não carregou o resumo por jogo.</LoadError>;
  }

  if (!data) {
    return null;
  }
  const rows: { id: string; name: string; summary: PortfolioSummary }[] = data.games.map((g) => ({
    id: g.game.id,
    name: g.game.name,
    summary: g.summary,
  }));
  if (data.accessories) {
    rows.push({ id: ACCESSORIES, name: "Acessórios", summary: data.accessories });
  }
  rows.push({ id: "all", name: "Todos os jogos", summary: data.total });

  return (
    <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel">
      <Table className="min-w-[640px]">
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead>Jogo</TableHead>
            <TableHead className="text-right">Em estoque</TableHead>
            <TableHead className="text-right">Investido em estoque</TableHead>
            <TableHead className="text-right">Custo do vendido</TableHead>
            <TableHead className="text-right">Vendido</TableHead>
            <TableHead className="text-right">Investido total</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.id}
              onClick={() => onPick(row.id)}
              className={`cursor-pointer ${active === row.id ? "bg-brand/10" : ""} ${row.id === "all" ? "font-semibold" : ""}`}
            >
              <TableCell className="text-slate-100">{row.name}</TableCell>
              <TableCell className="text-right tabular-nums text-slate-400">{row.summary.holdings}</TableCell>
              <TableCell className="text-right tabular-nums text-slate-300">{brl2(row.summary.investedBRL)}</TableCell>
              <TableCell className="text-right tabular-nums text-slate-400">{brl2(row.summary.costOfSoldBRL)}</TableCell>
              <TableCell className="text-right tabular-nums text-emerald-300">{brl2(row.summary.proceedsBRL)}</TableCell>
              <TableCell className="text-right tabular-nums text-slate-200">{brl2(totalInvested(row.summary))}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function PurchaseForm({
  initial,
  onCancel,
  onSaved,
  reread,
  lookFor,
}: {
  initial?: PurchaseView;
  onCancel: () => void;
  onSaved: (id: string) => void;
  reread: () => Promise<void>;
  lookFor?: () => Look | null;
}) {
  const [date, setDate] = useState(initial?.date ?? today());
  const [store, setStore] = useState(initial?.store ?? "");
  const [shipping, setShipping] = useState(initial?.shippingBRL ? moneyText(initial.shippingBRL) : "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const { busy: saving, failed, write, looks, release } = useFormWrite(reread, lookFor);
  // G1258: trocar de tela com a compra pela metade pergunta antes, como em Anúncios.
  const [start] = useState(() => ({ date, store, shipping, notes }));
  useUnsaved(
    changedFields([
      [date, start.date],
      [store, start.store],
      [shipping, start.shipping],
      [notes, start.notes],
    ]),
  );

  const submit = async () => {
    await write(async (code) => {
      const body = {
        date,
        store: store.trim(),
        shippingBRL: optionalMoneyOf("Frete do pedido", shipping, initial?.shippingBRL),
        notes: notes.trim(),
      };
      const saved = initial ? await updatePurchase(initial.id, body) : await createPurchase(body, code);
      onSaved(saved?.id ?? "");
    });
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Field label="Data">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Vendedor / loja">
          <Input
            value={store}
            onChange={(e) => setStore(e.target.value)}
            placeholder="ex.: Legends, Fulano (WhatsApp)"
          />
        </Field>
        <Field label="Frete do pedido R$">
          <MoneyInput reserveNote value={shipping} onChange={setShipping} placeholder="0,00" />
        </Field>
        <Field label="Observação">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="opcional" />
        </Field>
      </div>
      <WriteError looks={looks} onRelease={release}>
        {failed}
      </WriteError>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={saving} whileStale>
          Cancelar
        </Button>
        <Button variant="primary" onClick={submit} disabled={saving}>
          {saving ? "Salvando…" : initial ? "Salvar compra" : "Criar compra"}
        </Button>
      </div>
    </Card>
  );
}

function OrderCard({
  order,
  orders,
  stock,
  games,
  open,
  onToggle,
  onChanged,
  packOf,
  onOpened,
  onSold,
  onCostSaved,
  onPublish,
  lookFor,
}: {
  order: PurchaseView;
  // Every order, so an item can be moved from this one into another.
  orders: PurchaseView[];
  stock: PurchaseItem[];
  games: { id: string; name: string }[];
  open: boolean;
  onToggle: () => void;
  onChanged: (at: string, unsure?: boolean) => Promise<void>;
  packOf: Map<string, PackLink>;
  onOpened: (note: OpenedNote | null) => void;
  onSold: (sold: Sold) => void;
  onCostSaved: (saved: CostSaved) => void;
  onPublish: (game?: string, id?: string) => void;
  lookFor: (sent: SentItem) => Look | null;
}) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const { busy, failed, write } = useWrite();
  const [sort, onSort] = useSort({ key: "cost", dir: "desc" });
  const [collapsed, setCollapsed] = useState<Set<ItemKind>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const togglePick = useCallback(
    (id: string) =>
      setPicked((prev) => {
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

  const pickMany = (rows: PurchaseItem[]) =>
    setPicked((prev) => {
      const next = new Set(prev);
      const allPicked = rows.every((it) => next.has(it.id));
      for (const it of rows) {
        if (allPicked) {
          next.delete(it.id);
        } else {
          next.add(it.id);
        }
      }
      return next;
    });

  const toggleGroup = (kind: ItemKind) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) {
        next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });

  const groups = GROUP_ORDER.map((kind) => {
    const items = order.items.filter((it) => kindOf(it) === kind);
    return {
      kind,
      items,
      open: !collapsed.has(kind),
      units: items.reduce((s, it) => s + it.qty, 0),
      cost: items.reduce((s, it) => s + it.costBRL, 0),
    };
  }).filter((g) => g.items.length > 0);

  const remove = () => {
    if (confirm(`Excluir a compra ${order.store || "sem vendedor"}?`)) {
      write(async () => {
        await deletePurchase(order.id);
        await onChanged(order.id);
      });
    }
  };

  const gameNames = [...new Set(order.items.map((it) => it.gameName))];

  // order.items vem filtrado; a conta usa a compra inteira, como o servidor (G587).
  const pending = toDeliver(purchaseLots(order.id, orders, order.items));
  const [deliveredNote, setDeliveredNote] = useState<string | null>(null);
  const deliverAll = () => {
    if (confirm(deliverAllConfirm(pending, order.date, new Date()))) {
      setDeliveredNote(null);
      write(async () => {
        const res = await markPurchaseDelivered(order.id).catch((err: unknown) => {
          throw new Error(deliverAllError(err));
        });
        setDeliveredNote(deliverAllDone(res));
        await onChanged(order.id);
      });
    }
  };

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {open ? (
            <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
          ) : (
            <ChevronRight className="h-4 w-4 shrink-0 text-slate-500" />
          )}
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-100">
              {order.store || "Compra sem vendedor"}
            </div>
            <div className="truncate text-[11px] text-slate-500">
              {[
                order.date ? dayLabel(order.date) : "sem data",
                `${plural(order.items.length, "item", "itens")} · ${order.units} un.`,
                gameNames.join(" · "),
                order.notes,
              ]
                .filter(Boolean)
                .join(" — ")}
            </div>
          </div>
        </button>
        <div className="text-right">
          <div className="font-bold tabular-nums text-slate-100">{brl2(order.totalBRL)}</div>
          <div className="text-[10px] text-slate-500">
            {order.shippingBRL
              ? `itens ${brl2(order.itemsCostBRL)} + frete ${brl2(order.shippingBRL)}`
              : "itens + frete"}
          </div>
        </div>
        {/* Com o botão de entrega, no celular as ações descem para uma linha própria: assim o nome da loja não some. */}
        <div className={`flex items-center gap-1 ${pending.lots > 0 ? "w-full justify-end sm:w-auto" : ""}`}>
          {pending.lots > 0 && (
            <Button variant="outline" size="sm" onClick={deliverAll} disabled={busy} title={DELIVER_ALL_LABEL}>
              <Truck className="h-4 w-4" />
              <span className="hidden sm:inline">{DELIVER_ALL_LABEL}</span>
              <span className="sm:hidden">{DELIVER_ALL_SHORT}</span>
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setEditing((v) => !v)} title="Editar compra">
            <Pencil className="h-4 w-4" />
          </Button>
          <Button variant="ghost" size="sm" onClick={remove} disabled={busy} title="Excluir compra">
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <WriteError className="px-4 pb-2">{failed}</WriteError>
      {deliveredNote && !failed && (
        <p role="status" className="px-4 pb-2 text-xs text-emerald-300">
          {deliveredNote}
        </p>
      )}
      <StaleNotice at={order.id} className="m-3" />

      {editing && (
        <div className="border-t-2 border-outline/20 p-3">
          <PurchaseForm
            initial={order}
            onCancel={() => setEditing(false)}
            onSaved={async () => {
              setEditing(false);
              await onChanged(order.id);
            }}
            reread={() => onChanged(order.id, true)}
          />
        </div>
      )}

      {open && (
        <div className="space-y-3 border-t-2 border-outline/20 bg-raised/30 p-3">
          {order.items.length === 0 ? (
            <p className="px-1 text-sm text-slate-500">Nenhum item nesta compra ainda.</p>
          ) : (
            <>
              <MergeBar
                items={order.items.filter((it) => picked.has(it.id))}
                onDone={async () => {
                  setPicked(new Set());
                  await onChanged(`merge:${order.id}`);
                }}
              />
              <StaleNotice at={`merge:${order.id}`} />
              <div className="@container overflow-x-auto">
                <Table className={`min-w-[720px] max-sm:min-w-0 ${itemCells}`}>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-10" />
                      <SortHead label="Item" sortKey="name" sort={sort} onSort={onSort} />
                      <SortHead label="Jogo" sortKey="game" sort={sort} onSort={onSort} className="max-sm:hidden" />
                      <SortHead
                        label="Un."
                        sortKey="qty"
                        sort={sort}
                        onSort={onSort}
                        className="text-right max-sm:hidden"
                      />
                      <SortHead
                        label="Preço un."
                        sortKey="unit"
                        sort={sort}
                        onSort={onSort}
                        className="text-right max-sm:hidden"
                      />
                      <SortHead
                        label="Custo"
                        sortKey="cost"
                        sort={sort}
                        onSort={onSort}
                        className="text-right max-sm:hidden"
                      />
                      <TableHead className="max-sm:hidden">Status</TableHead>
                      <TableHead className="max-sm:hidden" />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {groups.map((g) => (
                      <Fragment key={g.kind}>
                        <TableRow className="bg-raised/60">
                          <TableCell className="py-2">
                            <TapCheckbox
                              checked={g.items.length > 0 && g.items.every((it) => picked.has(it.id))}
                              onChange={() => pickMany(g.items)}
                              title="Selecionar os itens desta categoria"
                            />
                          </TableCell>
                          <TableCell
                            colSpan={2}
                            className="cursor-pointer py-2"
                            onClick={() => toggleGroup(g.kind)}
                          >
                            <div className="flex items-center gap-2">
                              {g.open ? (
                                <ChevronDown className="h-4 w-4 text-slate-500" />
                              ) : (
                                <ChevronRight className="h-4 w-4 text-slate-500" />
                              )}
                              <span className="font-semibold text-slate-200">{groupLabels[g.kind]}</span>
                              <span className="text-[11px] text-slate-500">
                                {g.items.length} {g.items.length === 1 ? "item" : "itens"}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="py-2 text-right tabular-nums text-slate-400 max-sm:hidden">
                            {g.units}
                          </TableCell>
                          <TableCell className="py-2 max-sm:hidden" />
                          <TableCell className="py-2 text-right font-semibold tabular-nums text-slate-200 max-sm:hidden">
                            {brl2(g.cost)}
                          </TableCell>
                          <TableCell className="py-2 max-sm:hidden" colSpan={2} />
                        </TableRow>
                        {g.open &&
                          sortItems(g.items, sort).map((it) => (
                            <ItemRow
                              key={it.id}
                              item={it}
                              orders={orders}
                              games={games}
                              selected={picked.has(it.id)}
                              onSelect={togglePick}
                              onChanged={onChanged}
                              packOf={packOf}
                              onOpened={onOpened}
                              onSold={onSold}
                              onCostSaved={onCostSaved}
                            />
                          ))}
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}

          <StaleNotice at={`add:${order.id}`} />
          {adding ? (
            <AddItemForm
              defaultTarget={order.id}
              stock={stock}
              orders={orders}
              games={games}
              onCancel={() => setAdding(false)}
              onSaved={() => onChanged(`add:${order.id}`)}
              onPublish={onPublish}
              reread={() => onChanged(`add:${order.id}`, true)}
              lookFor={lookFor}
            />
          ) : (
            <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" />
              Adicionar item
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

// Células mais justas na lista de itens, para Vender e as outras ações caberem em 1440px.
const itemCells = "[&_td]:px-2.5 [&_th]:px-2.5";

// A linha é memorizada: uma tecla na busca ou uma caixa marcada redesenha só as linhas
// que mudaram (G1236).
const ItemRow = memo(function ItemRow({
  item,
  orders,
  games,
  selected,
  onSelect,
  showOrigin,
  onChanged,
  packOf,
  onOpened,
  onSold,
  onCostSaved,
}: {
  item: PurchaseItem;
  orders: PurchaseView[];
  games: { id: string; name: string }[];
  selected?: boolean;
  onSelect?: (id: string) => void;
  // Outside a purchase card there is no header saying when and from whom the item
  // came, so the row carries it.
  showOrigin?: boolean;
  onChanged: (at: string, unsure?: boolean) => Promise<void>;
  packOf: Map<string, PackLink>;
  onOpened: (note: OpenedNote | null) => void;
  onSold: (sold: Sold) => void;
  onCostSaved: (saved: CostSaved) => void;
}) {
  const changed = () => onChanged(item.id);
  const { busy, failed, setFailed, write } = useWrite();
  const [panel, setPanel] = useState<"none" | "move" | "edit" | "sell" | "open">("none");
  const [viewing, setViewing] = useState(false);
  const photos = photosOf(item);
  const unit = item.qty > 0 ? item.buyBRL : 0;
  // Só o painel de mover precisa da lista; o menu só precisa saber se há outra (G1236).
  const hasOther = orders.some((o) => o.id !== item.purchaseID);
  const columns = onSelect ? 8 : 7;
  const pack = item.realized ? undefined : packOf.get(item.id);

  const run = (fn: () => Promise<unknown>) =>
    write(async () => {
      await fn();
      await changed();
    });

  const undoSale = () =>
    write(async () => {
      if (await confirmUndo(item, listPurchases)) {
        await unsellTrade(item.id, tradeGame(item));
        await changed();
      }
    });

  const photoUpload = usePhotoUpload({ item, game: tradeGame(item), onChanged: changed, onFailed: setFailed });

  const openPanel = (next: "none" | "move" | "edit" | "sell" | "open") => {
    setFailed(null);
    setPanel(next);
  };

  const sellButton = (className: string, variant: "ghost" | "outline") => (
    <Button
      variant={variant}
      size="sm"
      className={className}
      disabled={busy}
      title="Vender este item"
      onClick={() => openPanel("sell")}
    >
      <HandCoins className="h-4 w-4" />
      Vender
    </Button>
  );

  const traits = itemTraits(item);

  const moreActions: MenuItem[] = [
    {
      label: "Enviar fotos",
      icon: <Camera />,
      note: "Pode escolher várias",
      onSelect: photoUpload.choose,
    },
    {
      label: "Mover para outra compra",
      icon: <FolderInput />,
      disabled: !hasOther,
      note: !hasOther ? "Não há outra compra" : undefined,
      onSelect: () => openPanel("move"),
    },
    ...(item.purchaseID
      ? [
          {
            label: "Tirar desta compra",
            icon: <Unlink />,
            note: "Continua no estoque, como avulso",
            onSelect: () => {
              run(() => detachPurchaseItems([{ id: item.id, game: item.game }]));
            },
          },
        ]
      : []),
    {
      label: "Excluir do estoque",
      icon: <Trash2 />,
      danger: true,
      onSelect: () => {
        if (confirm(`Excluir ${item.name} do estoque?`)) {
          run(() => deleteTrade(item.id, item.game === ACCESSORIES ? undefined : item.game));
        }
      },
    },
  ];

  const undoButton = (className: string, variant: "ghost" | "outline") => (
    <Button
      variant={variant}
      size="sm"
      className={className}
      disabled={busy || item.channel === "site"}
      title={
        item.channel === "site"
          ? "Venda do site: desfaça pelo pedido em Pedidos"
          : "Desfazer venda: o lote volta para o estoque"
      }
      onClick={undoSale}
    >
      <Undo2 className="h-4 w-4" />
      Desfazer
    </Button>
  );

  const startOpening = () => {
    onOpened(null);
    openPanel("open");
  };

  // O vínculo pode ser desfeito em Anúncios com o formulário aberto: volta para a linha.
  if (panel !== "none" && (panel !== "open" || pack)) {
    return (
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={columns} className="bg-raised/40">
          {/* A tabela rola de lado no celular; o formulário fica na parte que se vê. */}
          <div className="sticky left-2.5 w-[calc(100cqw-1.25rem)]">
            {panel === "move" && (
              <MoveItem
                item={item}
                orders={orders.filter((o) => o.id !== item.purchaseID)}
                busy={busy}
                failed={failed}
                onCancel={() => openPanel("none")}
                onMove={async (target) => {
                  if (await run(() => attachPurchaseItems(target, [{ id: item.id, game: item.game }]))) {
                    setPanel("none");
                  }
                }}
              />
            )}
            {panel === "edit" && (
              <EditItemForm
                item={item}
                games={games}
                onCancel={() => setPanel("none")}
                onReload={changed}
                onSaved={async () => {
                  setPanel("none");
                  await changed();
                }}
                onRenamed={(title) => onOpened({ title, detail: "" })}
              />
            )}
            {panel === "sell" && (
              <SellItemForm
                item={item}
                onCancel={() => setPanel("none")}
                onSold={async (sold) => {
                  onSold(sold);
                  setPanel("none");
                  await changed();
                }}
                reread={() => onChanged(item.id, true)}
              />
            )}
            {panel === "open" && pack && (
              <OpenPackForm
                trade={item}
                game={item.game}
                content={pack.childName}
                units={pack.units}
                onCancel={() => setPanel("none")}
                onOpened={async (note) => {
                  onOpened(note);
                  setPanel("none");
                  await changed();
                }}
                reread={() => onChanged(item.id, true)}
              />
            )}
            <StaleNotice at={item.id} className="mt-2" />
          </div>
        </TableCell>
      </TableRow>
    );
  }

  return (
    <>
    <TableRow className={item.realized ? "opacity-70" : undefined}>
      {onSelect && (
        <TableCell>
          <TapCheckbox checked={Boolean(selected)} onChange={() => onSelect(item.id)} />
        </TableCell>
      )}
      {/* No celular só a coluna do item fica: nome, detalhes e botões. */}
      <TableCell className="w-[32%] min-w-[200px] max-w-[320px] max-sm:min-w-[min(20rem,calc(100cqw-3.25rem))]">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={photos.length === 0}
            onClick={() => setViewing(true)}
            title={photos.length > 0 ? `Ver ${photos.length === 1 ? "a foto" : `as ${photos.length} fotos`}` : undefined}
            className="relative shrink-0 disabled:cursor-default max-sm:-mx-[5px] max-sm:px-[5px]"
          >
            <CardArt
              set={item.set}
              number={item.number}
              name={item.name}
              game={item.game}
              imageURL={item.imageURL}
              productID={productIDFromTcgURL(item.tcgUrl)}
              className="h-12 w-[34px] rounded"
            />
            {photos.length > 1 && (
              <span className="absolute -bottom-1 -right-1 rounded-full bg-brand px-1 text-[9px] font-bold text-white">
                {photos.length}
              </span>
            )}
          </button>
          {viewing && (
            <PhotoViewer item={item} game={tradeGame(item)} onClose={() => setViewing(false)} onChanged={changed} />
          )}
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="text-slate-100 sm:line-clamp-2" title={item.name}>
                {item.name}
              </span>
              {noCost(item) && (
                <span className="shrink-0 rounded-[6px] border-2 border-outline bg-amber-500/10 px-1.5 text-[10px] font-bold text-amber-300">
                  sem custo
                </span>
              )}
            </div>
            <div className="sm:hidden">
              {traits && <p className="text-xs text-slate-300">{traits}</p>}
              {/* No celular as colunas somem: quantidade e custo vêm aqui. */}
              <p className="text-[11px] text-slate-400">
                {[
                  kindLabels[kindOf(item)],
                  `${item.qty} un.`,
                  noCost(item) ? "" : `custo ${brl2(item.costBRL)}`,
                  showOrigin && item.buyDate ? dayLabel(item.buyDate) : "",
                  showOrigin ? item.store : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {/* A coluna "Entregue" some no celular: o que saiu (venda ou baixa) e quando vêm aqui. */}
              {item.realized && (
                <p className={`text-[11px] font-semibold ${item.writeOff ? "text-amber-300" : "text-emerald-300"}`}>
                  {soldLine(item.writeOff, brl2(item.valueBRL), item.sellDate ? dayLabel(item.sellDate) : "")}
                </p>
              )}
              {noCost(item) && (
                <div className="mt-1.5 w-32">
                  <CostInput item={item} onChanged={changed} onSaved={onCostSaved} className="h-11 w-32 text-base" />
                </div>
              )}
            </div>
            <div className="hidden truncate text-[10px] text-slate-500 sm:block">
              {[
                item.number,
                item.set,
                item.variant,
                kindLabels[kindOf(item)],
                item.orderShippingBRL ? `frete rateado ${brl2(item.orderShippingBRL)}` : "",
                showOrigin && item.buyDate ? dayLabel(item.buyDate) : "",
                showOrigin ? item.store : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </div>
            <div className="flex flex-wrap gap-2 sm:hidden">
              {(item.realized ? undoButton : sellButton)("mt-1.5 h-11", "outline")}
              {pack && (
                <Button variant="outline" size="sm" className="mt-1.5 h-11" disabled={busy} onClick={startOpening}>
                  <PackageOpen /> Abrir caixa
                </Button>
              )}
              <Menu
                label={`Mais ações de ${item.name}`}
                disabled={busy || photoUpload.busy}
                variant="outline"
                className="mt-1.5 h-11 px-3.5"
                text="Mais"
                items={[{ label: "Editar", icon: <Pencil />, onSelect: () => openPanel("edit") }, ...moreActions]}
              />
            </div>
            {photoUpload.busy && <p className="mt-1 text-[11px] text-slate-400 sm:hidden">Enviando fotos…</p>}
            <WriteError className="mt-1 sm:hidden">{failed}</WriteError>
          </div>
        </div>
      </TableCell>
      <TableCell className="whitespace-nowrap text-[11px] text-slate-400 max-sm:hidden">{item.gameName}</TableCell>
      <TableCell className="text-right tabular-nums text-slate-400 max-sm:hidden">{item.qty}</TableCell>
      <TableCell className="text-right tabular-nums text-slate-400 max-sm:hidden">
        {noCost(item) ? <CostInput item={item} onChanged={changed} onSaved={onCostSaved} /> : brl2(unit)}
      </TableCell>
      <TableCell className="text-right font-semibold tabular-nums text-slate-200 max-sm:hidden">
        {brl2(item.costBRL)}
      </TableCell>
      <TableCell className="whitespace-nowrap text-[11px] max-sm:hidden">
        {item.realized ? (
          <span className="text-emerald-300">
            vendido {brl2(item.valueBRL)}
            {item.sellDate ? (
              <span className="block text-[10px] text-slate-500">{dayLabel(item.sellDate)}</span>
            ) : null}
          </span>
        ) : (
          <DeliveryToggle item={item} onChanged={changed} />
        )}
      </TableCell>
      <TableCell className="text-right max-sm:hidden">
        <div className="flex items-center justify-end gap-1">
          {photoUpload.field}
          {pack && (
            <Button variant="ghost" size="sm" className="hidden px-2.5 sm:inline-flex" disabled={busy} onClick={startOpening}>
              <PackageOpen className="h-4 w-4" />
              Abrir caixa
            </Button>
          )}
          {(item.realized ? undoButton : sellButton)("hidden px-2.5 sm:inline-flex", "ghost")}
          <Button
            variant="ghost"
            size="sm"
            className="px-2.5"
            disabled={busy}
            title={
              item.realized
                ? "Editar o lote vendido (nome, tipo, custo, loja…)"
                : "Editar o item (preço, quantidade, variante, loja…)"
            }
            aria-label={`Editar ${item.name}`}
            onClick={() => openPanel("edit")}
          >
            <Pencil className="h-4 w-4" />
          </Button>
          <Menu label={`Mais ações de ${item.name}`} disabled={busy || photoUpload.busy} items={moreActions} />
        </div>
        {photoUpload.busy && <p className="mt-1 text-[11px] text-slate-400">Enviando fotos…</p>}
        <WriteError className="ml-auto mt-1 max-w-[260px]">{failed}</WriteError>
      </TableCell>
    </TableRow>
    <StaleRow at={item.id} colSpan={columns} />
    </>
  );
});

// MergeBar collapses several lots of the same card into one, summing quantity and
// freight and averaging what was paid. Merging only works inside one ledger, so
// the selection has to be of a single game, and a sold lot can no longer change.
function MergeBar({ items, onDone }: { items: PurchaseItem[]; onDone: () => Promise<void> | void }) {
  const { busy, failed, write } = useWrite();

  if (items.length === 0) {
    return null;
  }
  const games = new Set(items.map((it) => it.game));
  const anySold = items.some((it) => it.realized);
  const canMerge = items.length >= 2 && games.size === 1 && !anySold;
  const why = anySold
    ? "um lote vendido não pode ser juntado"
    : games.size > 1
      ? "só dá para juntar itens do mesmo jogo"
      : "selecione dois ou mais itens";

  const merge = async () => {
    await write(async () => {
      await mergeTrades(
        items.map((it) => it.id),
        tradeGame(items[0]),
      );
      await onDone();
    });
  };

  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 rounded-[10px] border-2 border-outline bg-panel px-3 py-2">
      <span className="text-xs text-slate-400">{plural(items.length, "selecionado", "selecionados")}</span>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {!canMerge && <span className="text-[11px] text-slate-500">{why}</span>}
        <Button variant="primary" size="sm" className="max-sm:h-11" onClick={merge} disabled={busy || !canMerge}>
          <Merge className="h-4 w-4" />
          Juntar em um lote
        </Button>
      </div>
      <WriteError className="w-full">{failed}</WriteError>
    </div>
  );
}

function CostInput({
  item,
  onChanged,
  onSaved,
  className = "ml-auto h-8 w-24",
}: {
  item: PurchaseItem;
  onChanged: () => Promise<void> | void;
  onSaved: (saved: CostSaved) => void;
  className?: string;
}) {
  const [value, setValue] = useState("");
  const { busy, failed, write } = useWrite();
  const stale = useStale();

  const save = () => {
    // O que não dá para entender já aparece em vermelho embaixo do campo.
    const read = readMoney(value);
    if (read.kind !== "ok" || read.value <= 0 || stale) {
      return;
    }
    const cost = read.value;
    write(async () => {
      await updateTrade(item.id, { buyBRL: cost }, tradeGame(item));
      // A linha sai do filtro "Sem custo" na hora: a linha verde diz o que entrou.
      onSaved({ id: item.id, game: tradeGame(item), name: item.name, traits: itemTraits(item), unitBRL: cost });
      await onChanged();
    });
  };

  return (
    <>
      <MoneyInput
        value={value}
        onChange={setValue}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            save();
          }
        }}
        disabled={busy || stale}
        placeholder="custo un."
        title="Custo pago por unidade; Enter salva"
        className={`${className} text-right ${failed ? "border-rose-500" : ""}`}
        echo={(read) => `${read} por un.`}
        echoClassName="text-right text-[10px]"
      />
      <WriteError className="ml-auto mt-1 w-40">{failed}</WriteError>
    </>
  );
}

// DeliveryToggle flips whether the item already arrived. Without the mark nobody knows:
// it may be on its way or already on the shelf.
function DeliveryToggle({ item, onChanged }: { item: PurchaseItem; onChanged: () => Promise<void> | void }) {
  const { busy, failed, write } = useWrite();
  const stale = useStale();
  const toggle = () =>
    write(async () => {
      if (item.delivered) {
        await updateTrade(item.id, { delivered: false }, tradeGame(item));
      } else {
        await markTradeDelivered(item.id, tradeGame(item));
      }
      await onChanged();
    });
  return (
    <>
      <button
        type="button"
        onClick={toggle}
        disabled={busy || stale}
        title={
          item.delivered
            ? "Entregue: clique para tirar a marca"
            : "Sem marca de entregue: clique para marcar"
        }
        className={`flex items-center gap-1 rounded-[8px] border-2 border-outline px-2 py-1 text-xs font-bold disabled:opacity-50 ${
          item.delivered
            ? "bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
            : "bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
        }`}
      >
        {item.delivered ? <Check className="h-3 w-3" /> : <Truck className="h-3 w-3" />}
        {item.delivered ? "Entregue" : "Sem marca de entregue"}
      </button>
      <WriteError className="mt-1 w-40">{failed}</WriteError>
    </>
  );
}

// EditItemForm changes what was actually bought. Accessories live in the shared
// ledger, which the write endpoints reach without a game.
function EditItemForm({
  item,
  games,
  onCancel,
  onReload,
  onSaved,
  onRenamed,
}: {
  item: PurchaseItem;
  games: { id: string; name: string }[];
  onCancel: () => void;
  onReload: () => Promise<void> | void;
  onSaved: () => Promise<void> | void;
  // G332: a troca de código confirmada mostra o aviso verde com o que falta refazer.
  onRenamed: (title: string) => void;
}) {
  const accessory = kindOf(item) === "accessory";
  const [kind, setKind] = useState<ItemKind>(kindOf(item));
  const [game, setGame] = useState(item.game);
  const single = kind === "single";
  const [name, setName] = useState(item.name);
  const [number, setNumber] = useState(item.number);
  const [set, setSet] = useState(item.set);
  const [variant, setVariant] = useState(item.variant ?? "");
  const [condition, setCondition] = useState(item.condition ?? "");
  const [qty, setQty] = useState(String(item.qty));
  const [buyBRL, setBuyBRL] = useState(moneyText(item.buyBRL));
  const [shipping, setShipping] = useState(item.shippingBRL ? moneyText(item.shippingBRL) : "");
  const [store, setStore] = useState(item.store ?? "");
  const [buyDate, setBuyDate] = useState(item.buyDate ?? "");
  const [imageURL, setImageURL] = useState(item.imageURL ?? "");
  const [notes, setNotes] = useState(item.notes ?? "");
  const savedRef = (kindOf(item) === "single" ? item.refUSD : item.manualBRL) || 0;
  const [refValue, setRefValue] = useState(savedRef ? moneyText(savedRef) : "");
  const [gtin, setGtin] = useState(item.gtin ?? "");
  const { busy: saving, failed, write } = useWrite();
  // Mudar de jogo e mudar os campos são duas gravações: se só a primeira entrou,
  // repetir tem que partir do jogo onde o item já está.
  const [movedTo, setMovedTo] = useState<string | null>(null);
  // G332: o servidor parou a troca de código; a janela mostra o porquê. Nada foi salvo.
  const [rename, setRename] = useState<{ check: RenameCheck; patch: TradePatch; game: string | undefined } | null>(null);
  const openOrder = useContext(OpenOrderContext);

  useEffect(() => {
    setImageURL(item.imageURL ?? "");
  }, [item.imageURL]);

  const changeKind = (next: ItemKind) => {
    setKind(next);
    if (next === "sealed") {
      setSet("SEALED");
    } else if (set === "SEALED") {
      setSet("");
    }
  };

  const submit = async () => {
    await write(async () => {
      // Os valores são lidos antes de qualquer gravação: se um não dá para entender,
      // o item também não muda de jogo.
      const nextCost = moneyOf("Preço pago", buyBRL, item.buyBRL);
      const nextShipping = optionalMoneyOf("Frete do item", shipping, item.shippingBRL || 0);
      const nextRef = optionalMoneyOf(single ? "Referência de mercado" : "Valor atual", refValue, savedRef);
      const nextQty = item.realized ? item.qty : qtyOf(qty, item.qty);
      const at = movedTo ?? item.game;
      let moved = movedTo !== null;
      if (!accessory && game !== at) {
        await moveTrade(item.id, at, game);
        setMovedTo(game);
        moved = true;
      }
      const patch: TradePatch = {};
      if (!accessory && kind !== kindOf(item)) {
        patch.kind = kind === "sealed" ? "sealed" : "single";
      }
      if (name !== item.name) {
        patch.name = name;
      }
      if (number !== item.number) {
        patch.number = number;
      }
      if (set !== item.set) {
        patch.set = set;
      }
      if (variant !== (item.variant ?? "")) {
        patch.variant = variant;
      }
      if (condition !== (item.condition ?? "")) {
        patch.condition = condition;
      }
      if (nextQty !== item.qty) {
        patch.qty = nextQty;
      }
      if (nextCost !== item.buyBRL) {
        patch.buyBRL = nextCost;
      }
      if (nextShipping !== (item.shippingBRL || 0)) {
        patch.shippingBRL = nextShipping;
      }
      if (store !== (item.store ?? "")) {
        patch.store = store;
      }
      if (buyDate !== (item.buyDate ?? "")) {
        patch.buyDate = buyDate;
      }
      if (imageURL.trim() !== (item.imageURL ?? "")) {
        patch.imageURL = imageURL.trim();
      }
      if (notes !== (item.notes ?? "")) {
        patch.notes = notes;
      }
      const nextGtin = gtin.replace(/\D/g, "");
      if (nextGtin !== (item.gtin ?? "")) {
        patch.gtin = nextGtin;
      }
      if (single && nextRef !== (item.refUSD || 0)) {
        patch.refUSD = nextRef;
      }
      if (!single && nextRef !== (item.manualBRL || 0)) {
        patch.manualBRL = nextRef;
      }
      if (Object.keys(patch).length > 0) {
        const target = moved ? game : tradeGame(item);
        try {
          await updateTrade(item.id, patch, target);
        } catch (err: unknown) {
          const check = renameCheckOf(err);
          if (check) {
            setRename({ check, patch, game: target });
            return;
          }
          if (moved && err instanceof Error) {
            throw new Error(`O item já mudou de jogo, mas as outras mudanças não entraram. ${err.message}`);
          }
          throw err;
        }
      }
      await onSaved();
    });
  };

  // "Trocar mesmo assim": o mesmo patch, com a confirmação. O servidor confere de novo; um
  // bloqueio que nasceu no meio reabre a janela no lugar de salvar.
  const confirmRename = async () => {
    if (!rename) {
      return;
    }
    const { patch, game: target } = rename;
    setRename(null);
    await write(async () => {
      let done: RenameCheck | null = rename.check;
      try {
        await updateTrade(item.id, { ...patch, confirmRename: true }, target);
      } catch (err: unknown) {
        const check = renameCheckOf(err);
        if (check) {
          setRename({ check, patch, game: target });
          done = null;
        } else {
          throw err;
        }
      }
      if (done) {
        onRenamed(renameDoneText(done));
        await onSaved();
      }
    });
  };

  return (
    <div className="space-y-3">
      {rename && (
        <ConfirmDialog
          {...renameDialogProps(rename.check, {
            confirm: () => void confirmRename(),
            cancel: () => setRename(null),
            openOrders: (id) => {
              setRename(null);
              openOrder(id);
            },
          })}
        />
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <Field label="Nome">
          <Input value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {!accessory && (
          <Field label="Jogo">
            <Select value={game} onChange={(e) => setGame(e.target.value)}>
              {games
                .filter((g) => g.id !== ACCESSORIES)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </Select>
          </Field>
        )}
        {!accessory && (
          <Field label="Tipo">
            <Select value={kind} onChange={(e) => changeKind(e.target.value === "sealed" ? "sealed" : "single")}>
              <option value="single">Carta</option>
              <option value="sealed">Selado</option>
            </Select>
          </Field>
        )}
        {single && (
          <>
            <Field label="Número">
              <Input value={number} onChange={(e) => setNumber(e.target.value)} />
            </Field>
            <Field label="Coleção">
              <Input value={set} onChange={(e) => setSet(e.target.value)} />
            </Field>
            <Field label="Variante">
              <Input value={variant} onChange={(e) => setVariant(e.target.value)} placeholder="Foil" />
            </Field>
            <Field label="Condição">
              <Input value={condition} onChange={(e) => setCondition(e.target.value)} placeholder="NM" />
            </Field>
          </>
        )}
        {!item.realized && (
          <Field label="Un.">
            <QtyInput reserveNote value={qty} onChange={setQty} saved={item.qty} />
          </Field>
        )}
        <Field label="Preço pago R$ (un.)">
          <MoneyInput reserveNote value={buyBRL} onChange={setBuyBRL} />
        </Field>
        <Field label="Frete do item R$">
          <MoneyInput reserveNote value={shipping} onChange={setShipping} />
        </Field>
        <Field label="Vendedor / loja">
          <Input value={store} onChange={(e) => setStore(e.target.value)} />
        </Field>
        <Field label="Comprado em">
          <Input type="date" value={buyDate} onChange={(e) => setBuyDate(e.target.value)} />
        </Field>
        <Field label={single ? "Referência de mercado" : "Valor atual R$ (un.)"}>
          <MoneyInput reserveNote value={refValue} onChange={setRefValue} unit={single ? "US$" : "R$"} placeholder="0,00" />
        </Field>
        {!single && (
          <Field label="GTIN / código de barras">
            <Input
              value={gtin}
              onChange={(e) => setGtin(e.target.value)}
              inputMode="numeric"
              placeholder="0 00000 00000 0"
            />
          </Field>
        )}
        <Field label="Imagem (URL)">
          <Input value={imageURL} onChange={(e) => setImageURL(e.target.value)} placeholder="https://…" />
        </Field>
        <Field label="Observação">
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      <PhotoStrip item={item} game={tradeGame(item)} onChanged={onReload} />
      <WriteError>{failed}</WriteError>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
          Cancelar
        </Button>
        <Button variant="primary" size="sm" onClick={submit} disabled={saving}>
          {saving ? "Salvando…" : "Salvar item"}
        </Button>
      </div>
    </div>
  );
}

// SellItemForm gives an item its exit. Selling fewer units than the lot has splits
// it, so the rest stays in stock with its share of the freight.
function SellItemForm({
  item,
  onCancel,
  onSold,
  reread,
}: {
  item: PurchaseItem;
  onCancel: () => void;
  onSold: (sold: Sold) => Promise<void> | void;
  reread: () => Promise<void>;
}) {
  // Começa em 1: com o lote inteiro no campo, um clique vendia tudo e zerava no site.
  const [qty, setQty] = useState("1");
  const [priceEach, setPriceEach] = useState("");
  const [currency, setCurrency] = useState<"BRL" | "USD">("BRL");
  const [date, setDate] = useState(today());
  const [buyer, setBuyer] = useState("");
  const [exit, setExit] = useState<SaleExit>(DEFAULT_EXIT);
  const { busy: saving, failed, write, release, inDoubt } = useFormWrite(reread);
  const [sent, setSent] = useState<SentLot[]>([]);
  const [noArt, setNoArt] = useState(false);
  // Pedidos do site que a venda deixaria sem o item: o 409 do servidor (lote 151).
  const [reserved, setReserved] = useState<number[] | null>(null);
  const back = useRef<HTMLButtonElement>(null);
  const sellButton = useRef<HTMLButtonElement>(null);
  const traits = itemTraits(item);
  const lot = lotFor(sent, qty, item.qty, inDoubt);

  const writeOff = exit.kind === "writeOff";
  const whom = buyerField(exit);
  const units = unitsToSell(qty, lot);
  const short = lotShort(units, item.qty, saving || inDoubt);
  const change = lotChange(sent, qty, item.qty);
  const most = short ? item.qty : lot;
  const price = readMoney(priceEach);
  const each = price.kind === "ok" ? price.value : 0;
  const total = each * (units ?? 0);
  const partial = units === null || units < lot;
  const howMany = lot === 1 || units === null ? "" : partial ? ` ${writeOff ? "de " : ""}${units}` : ` ${writeOff ? "nas" : "as"} ${units}`;

  const missing = units === null ? "quantidade" : short ? "quantidade que caiba no lote" : !writeOff && each <= 0 ? (lot > 1 ? "preço por un." : "preço de venda") : null;

  // Mudar quantidade ou canal fecha o aviso: o próximo Vender confere de novo.
  const editQty = (v: string) => {
    setQty(v);
    setReserved(null);
  };
  const editExit = (v: SaleExit) => {
    setExit(v);
    setReserved(null);
  };
  useEffect(() => {
    if (reserved) {
      back.current?.focus();
    }
  }, [reserved]);
  const goBack = () => {
    setReserved(null);
    // O botão Vender volta no próximo desenho.
    window.setTimeout(() => sellButton.current?.focus(), 0);
  };

  const sell = async (sellReserved: boolean) => {
    if (units === null || short) {
      return;
    }
    setSent((all) => noteSent(all, qty, item.qty));
    await write(async (code) => {
      let sale;
      try {
        sale = await sellTrade(
          item.id,
          {
            qty: units,
            sellPrice: writeOff ? 0 : total,
            sellCurrency: currency,
            sellDate: date,
            // Campo escondido não grava: o que foi digitado antes de trocar para Perda fica de fora.
            buyer: whom ? buyer.trim() : "",
            ...exitFields(exit),
            ...(sellReserved ? { sellReserved: true } : {}),
          },
          tradeGame(item),
          code,
        );
      } catch (err: unknown) {
        const nums = sellReserved ? null : reservedOrders(err);
        if (!nums) {
          throw err;
        }
        // Não é erro: o aviso troca a fileira de botões e quem vende escolhe.
        setReserved(nums);
        return;
      }
      setReserved(null);
      await onSold({ name: item.name, traits: soldTraits(item), units, total, currency, exit, siteOrders: sale?.siteOrders });
    });
  };
  // Enter no formulário só vende pela fileira normal; com o aviso aberto, só o clique confirma.
  const submit = () => (reserved ? undefined : sell(false));
  const warning = reserved && reservedWarning(reserved, writeOff);

  return (
    <EnterForm
      onSubmit={submit}
      className="space-y-2 max-sm:[&_:is(button,input,select)]:h-11 max-sm:[&_:is(input,select)]:text-base"
    >
      <div className={`flex flex-wrap gap-2 ${moneyRow}`}>
        <div className="flex w-full items-center gap-3">
          {!noArt && (
            <CardArt
              set={item.set}
              number={item.number}
              name={item.name}
              game={item.game}
              imageURL={item.imageURL}
              productID={productIDFromTcgURL(item.tcgUrl)}
              onMissing={setNoArt}
              className="h-16 w-[46px] shrink-0 rounded"
            />
          )}
          <div className="min-w-0">
            <p className="line-clamp-3 text-sm text-slate-300">
              Vender <span className="font-semibold text-slate-100">{item.name}</span>
            </p>
            {traits && <p className="text-xs text-slate-300">{traits}</p>}
          </div>
        </div>
        {(item.qty > 1 || sent.some((s) => s.lot > 1)) && (
          <div className="w-36">
            <Field label={`Un. (de ${most})`}>
              <QtyInput value={qty} onChange={editQty} max={most} />
            </Field>
          </div>
        )}
        {(short || (partial && item.qty > 1)) && (
          <Button variant="outline" size="sm" onClick={() => editQty(String(item.qty))} disabled={saving}>
            {item.qty === 1 ? "Só 1" : `Todas as ${item.qty}`}
          </Button>
        )}
        <Field label="Canal">
          <SaleExitSelect value={exit} onChange={editExit} className="w-44" />
        </Field>
        {!writeOff && (
          <>
            <Field label={lot > 1 ? "Preço por un." : "Preço de venda"}>
              <MoneyInput
                value={priceEach}
                onChange={setPriceEach}
                unit={currency === "USD" ? "US$" : "R$"}
                placeholder="0,00"
                className="w-32"
              />
            </Field>
            <Field label="Moeda">
              <Select
                value={currency}
                onChange={(e) => setCurrency(e.target.value === "USD" ? "USD" : "BRL")}
                className="w-24"
              >
                <option value="BRL">R$</option>
                <option value="USD">US$</option>
              </Select>
            </Field>
          </>
        )}
        <Field label="Data">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-40" />
        </Field>
        {whom && (
          <div className="min-w-[9rem] flex-1 basis-36 sm:max-w-[13rem]">
            <Field label={whom.label}>
              <Input value={buyer} onChange={(e) => setBuyer(e.target.value)} placeholder={whom.placeholder} />
            </Field>
          </div>
        )}
      </div>
      {warning ? (
        <div role="alert" className="space-y-2 rounded-[10px] border-2 border-outline bg-amber-500/10 px-3 py-2 text-sm text-amber-300">
          <p>
            <span className="font-bold">{warning.title}</span>
            <br />
            {warning.detail}
          </p>
          <div className="flex items-center gap-2 max-sm:flex-col max-sm:items-stretch">
            <Button
              variant="outline"
              size="sm"
              onClick={() => void sell(true)}
              disabled={saving || missing !== null}
              className="text-amber-300 hover:bg-amber-500/20"
            >
              {saving ? "Salvando…" : warning.confirm}
            </Button>
            <Button ref={back} variant="ghost" size="sm" onClick={goBack} disabled={saving} whileStale>
              Voltar
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          {/* A baixa não tem a cara da venda: contorno âmbar e o motivo no texto. */}
          <Button
            ref={sellButton}
            type="submit"
            variant={writeOff ? "outline" : "primary"}
            size="sm"
            className={writeOff ? "!border-amber-400 text-amber-200" : undefined}
            disabled={saving || missing !== null}
          >
            {saving ? "Salvando…" : exitButton(exit, howMany)}
          </Button>
          <Button variant="ghost" size="sm" onClick={onCancel} disabled={saving} whileStale>
            <X className="h-4 w-4 max-sm:hidden" />
            <span className="sm:hidden">Cancelar</span>
          </Button>
        </div>
      )}
      <WriteError onRelease={release}>{failed}</WriteError>
      {!saving && <Missing>{missing}</Missing>}
      {writeOff ? (
        <p className="text-xs text-amber-300">
          {WRITE_OFF_NOTE}
          {partial && !short && units !== null ? ` ${stays(lot - units)}.` : ""}
        </p>
      ) : (
        <p className="text-[10px] text-slate-500">
          {saleNote(
            price.kind !== "ok" ? null : units === null ? "—" : currency === "USD" ? usd(total) : brl2(total),
            partial && !short && units !== null ? lot - units : null,
          )}
        </p>
      )}
      {!saving && change && <p className="text-[11px] text-slate-300">{change}</p>}
    </EnterForm>
  );
}

// MoveItem picks which order an item should belong to. Attaching to another order
// is the move: an item points at exactly one purchase.
function MoveItem({
  item,
  orders,
  busy,
  failed,
  onCancel,
  onMove,
}: {
  item: PurchaseItem;
  orders: PurchaseView[];
  busy: boolean;
  failed: string | null;
  onCancel: () => void;
  onMove: (target: string) => Promise<void> | void;
}) {
  const [target, setTarget] = useState("");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-sm text-slate-300">
        Mover <span className="font-semibold text-slate-100">{item.name}</span> para:
      </span>
      <div className="w-64">
        <Select value={target} onChange={(e) => setTarget(e.target.value)}>
          <option value="">Escolha a compra…</option>
          {orders.map((o) => (
            <option key={o.id} value={o.id}>
              {[o.date, o.store || "sem vendedor"].filter(Boolean).join(" · ")}
            </option>
          ))}
        </Select>
      </div>
      <Button variant="primary" size="sm" disabled={busy || !target} onClick={() => onMove(target)}>
        <Link2 className="h-4 w-4" />
        Mover
      </Button>
      <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
        <X className="h-4 w-4" />
      </Button>
      <WriteError className="w-full">{failed}</WriteError>
    </div>
  );
}

function AddItemForm({
  defaultTarget,
  defaultGame,
  stock,
  orders,
  games,
  onCancel,
  onSaved,
  onPublish,
  reread,
  lookFor,
}: {
  defaultTarget: string;
  defaultGame?: string;
  // Tudo o que já entrou, vendido também: é onde o formulário procura o mesmo produto.
  stock: PurchaseItem[];
  orders: PurchaseView[];
  games: { id: string; name: string }[];
  onCancel: () => void;
  onSaved: () => Promise<void> | void;
  // Abre Anúncios no jogo do item, já nele. Sem jogo: acessório, que aparece em todos.
  onPublish: (game?: string, id?: string) => void;
  reread: () => Promise<void>;
  lookFor: (sent: SentItem) => Look | null;
}) {
  // The item lands in the order it was opened from, but a lot bought in one go
  // often gets typed in from another order's card — so the target is a field.
  const [target, setTarget] = useState(defaultTarget);
  const [game, setGame] = useState(defaultGame ?? games[0]?.id ?? "onepiece");
  const [store, setStore] = useState("");
  const [buyDate, setBuyDate] = useState(today());
  const [kind, setKind] = useState<ItemKind>("single");
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");
  const [number, setNumber] = useState("");
  const [name, setName] = useState("");
  const [set, setSet] = useState("");
  const [variant, setVariant] = useState("");
  const [condition, setCondition] = useState("NM");
  const [qty, setQty] = useState("1");
  const [buyBRL, setBuyBRL] = useState("");
  const [shipping, setShipping] = useState("");
  const [refValue, setRefValue] = useState("");
  const { busy: saving, failed, write, looks, release } = useFormWrite(reread, lookFor);
  const [entered, setEntered] = useState<{ id?: string; name: string; game?: string; priced: boolean } | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [chosen, setChosen] = useState<Known | null>(null);
  const [samePrice, setSamePrice] = useState(false);
  const [gtin, setGtin] = useState("");
  const photos = usePhotosLeft(stock, onSaved);
  // G1258: o item pela metade também pergunta antes de sair. Conta o que o "salvar"
  // limpa (reset): vendedor e data ficam de um item para o outro do mesmo lote.
  useUnsaved(
    changedFields([
      [query, ""],
      [number, ""],
      [name, ""],
      [set, ""],
      [variant, ""],
      [qty, "1"],
      [buyBRL, ""],
      [shipping, ""],
      [refValue, ""],
      [files.length, 0],
    ]),
  );

  const typed = useMemo<Typed>(
    () => ({ kind, game, name, number, variant, condition }),
    [kind, game, name, number, variant, condition],
  );
  const found = useMemo(() => knownProducts(stock, typed), [stock, typed]);
  const same = chosen && stillSame(chosen, typed) ? chosen : null;
  const copied = same ? photosOf(same.ref) : [];

  const choose = (k: Known) => {
    setName(k.ref.name);
    if (kind === "single") {
      setNumber(k.ref.number);
      setSet(k.ref.set);
      setVariant(k.ref.variant ?? "");
      setCondition(k.ref.condition ?? "");
    }
    setChosen(k);
    setSamePrice(false);
    setGtin(k.gtin);
  };

  const language = languageOf(kind, kind === "single" ? variant : name);
  const languages = languageOptions(kind, gameIsMultiLang(game));
  const changeLanguage = (next: Lang | "") =>
    kind === "single" ? setVariant(withLanguage(kind, variant, next)) : setName(withLanguage(kind, name, next));
  // O que vem da busca não diz o idioma: fica o que a pessoa já escolheu.
  const keepLanguage = (text: string) => (language && !languageOf(kind, text) ? withLanguage(kind, text, language) : text);

  // Accessories have no catalog to search and belong to no game, so picking them
  // both locks the game picker and drops the search box.
  const searchable = kind !== "accessory" && game !== ACCESSORIES;

  useEffect(() => {
    if (game === ACCESSORIES) {
      setKind("accessory");
    }
  }, [game]);

  // Coleção, número e variante são de um tipo só, e no selado nem aparecem na tela.
  useEffect(() => {
    setNumber("");
    setSet("");
    setVariant("");
  }, [kind]);

  // Depois de escolher, o campo mostra o item escolhido: não há o que buscar.
  const { matches, nothing, error, retry } = useCardSearch(query, {
    limit: 25,
    kind: kind === "sealed" ? "sealed" : undefined,
    game,
    off: !searchable || query === picked,
  });

  const pick = (m: QuoteMatch) => {
    setNumber(m.number);
    setName(kind === "sealed" ? keepLanguage(m.name) : m.name);
    setSet(m.set);
    setVariant(kind === "single" ? keepLanguage(m.variant ?? "") : (m.variant ?? ""));
    setRefValue(m.marketUSD ? moneyText(m.marketUSD) : "");
    const label = m.number ? `${m.number} · ${m.name}` : m.name;
    setQuery(label);
    setPicked(label);
  };

  const reset = () => {
    setQuery("");
    setNumber("");
    setName("");
    setSet("");
    setVariant("");
    setQty("1");
    setBuyBRL("");
    setShipping("");
    setRefValue("");
    setFiles([]);
    setChosen(null);
    setSamePrice(false);
  };

  const submit = async () => {
    setEntered(null);
    // O lote novo fica no mesmo produto só com o texto igual, letra por letra.
    const product = {
      kind: kind === "single" ? undefined : kind,
      number: same ? same.ref.number : number,
      name: same ? same.ref.name : name.trim(),
      set: kind === "sealed" ? "SEALED" : kind === "accessory" ? "ACESSORIO" : set,
    };
    const price = readMoney(buyBRL);
    const ledgerID = kind === "accessory" ? ACCESSORIES : game;
    const sent: SentItem = {
      order: target,
      item: {
        ...product,
        game: ledgerID,
        gameName: games.find((g) => g.id === ledgerID)?.name ?? "",
        store: (target ? orders.find((o) => o.id === target)?.store : store.trim()) ?? "",
        buyBRL: price.kind === "ok" ? price.value : 0,
        realized: false,
      },
    };
    await write(async (code) => {
      const manual = kind !== "single";
      const ref = optionalMoneyOf(manual ? "Valor atual" : "Referência de mercado", refValue);
      const own = files.length > 0 ? [] : copied.filter(isOwnPhoto);
      const outside = copied.find((url) => !isOwnPhoto(url));
      const body: Partial<Trade> = {
        ...product,
        variant: same ? same.ref.variant : variant,
        condition: same ? same.ref.condition : kind === "single" ? condition : undefined,
        qty: qtyOf(qty),
        buyBRL: moneyOf("Preço pago", buyBRL),
        shippingBRL: optionalMoneyOf("Frete do item", shipping),
        refUSD: manual ? 0 : ref,
        manualBRL: manual ? ref : 0,
        status: "holding",
        // Foto de fora vai pelo endereço: o navegador não deixa baixar.
        ...(files.length === 0 && outside ? { imageURL: outside } : {}),
        ...(same?.gtin ? { gtin: gtin.replace(/\D/g, "") || undefined } : {}),
        ...(same && samePrice ? { askBRL: same.askBRL, cardBRL: same.cardBRL || undefined } : {}),
      };
      const ledger = game === ACCESSORIES ? undefined : game;
      const made = target
        ? await addPurchaseItem(target, game, body, code)
        : await createTrade({ ...body, store: store.trim(), buyDate }, ledger, code);
      // O item já entrou: daqui para baixo nada pode parecer que ele falhou.
      reset();
      const label = body.name || number;
      const shopGame = kind === "accessory" ? undefined : game;
      setEntered({ id: made?.id, name: label, game: shopGame, priced: Boolean(body.askBRL) });
      if (files.length > 0 || own.length > 0) {
        await photos.send({ id: made?.id, name: label, game: ledger, shopGame, files, copies: own });
      }
      await onSaved();
    }, sent);
  };

  const cost = readMoney(buyBRL);
  const named = kind === "sealed" ? withLanguage(kind, name, "") : name.trim();
  // O aviso do item anterior sai quando o próximo começa: com o mesmo produto nos dois, ele
  // pareceria dizer que o segundo já entrou. Sem a foto, quem avisa é a caixa amarela.
  const started = [query, name, number, buyBRL].some((text) => text.trim() !== "");
  const noPhoto = entered !== null && photos.left.some((job) => job.id === entered.id && job.name === entered.name);
  const valid = (number || named) && cost.kind !== "empty" && !(cost.kind === "ok" && cost.value <= 0);

  return (
    <Card className="space-y-3 p-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Field label="Compra">
          <Select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Sem compra (avulso)</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {[o.date, o.store || "sem vendedor"].filter(Boolean).join(" · ")}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Jogo">
          <Select value={game} onChange={(e) => setGame(e.target.value)}>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Tipo">
          <Select
            value={kind}
            onChange={(e) => setKind(e.target.value as ItemKind)}
            disabled={game === ACCESSORIES}
          >
            <option value="single">Carta</option>
            <option value="sealed">Selado</option>
            <option value="accessory">Acessório</option>
          </Select>
        </Field>
        {searchable && (
          <div className="relative col-span-2 lg:col-span-4">
            <Field label={kind === "sealed" ? "Buscar produto selado" : "Buscar carta (nome ou número)"}>
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={kind === "sealed" ? "ex.: Booster OP-16" : "ex.: Luffy ou OP16-080"}
                className="w-full"
              />
            </Field>
            {matches.length > 0 && (
              <ul className="sticker sticker-sm absolute z-10 mt-1 max-h-72 w-full overflow-y-auto rounded-[10px] bg-panel">
                {matches.map((m) => (
                  <li key={`${m.number}-${m.name}`}>
                    <button
                      type="button"
                      onClick={() => pick(m)}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-raised"
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <CardArt
                          set={m.set}
                          number={m.number}
                          name={m.name}
                          game={game}
                          productID={m.productID}
                          className="h-12 w-[34px] shrink-0 rounded"
                        />
                        <span className="min-w-0">
                          <span className="block truncate text-slate-100">{m.name}</span>
                          <span className="font-mono text-[11px] text-slate-500">{m.number}</span>
                        </span>
                      </span>
                      {m.ligaLowBRL ? (
                        <span className="shrink-0 tabular-nums text-emerald-300">{brl2(m.ligaLowBRL)}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <SearchNotice
              error={error}
              nothing={
                nothing
                  ? `${kind === "sealed" ? "Nenhum produto encontrado" : "Nenhuma carta encontrada"} com “${query.trim()}”.`
                  : null
              }
              onRetry={retry}
            />
          </div>
        )}
      </div>

      <div className="grid grid-flow-row-dense grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        <div className="col-span-2">
          <Field label="Nome">
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome do item" />
          </Field>
        </div>
        <KnownProducts
          kind={kind}
          found={found}
          chosen={same}
          onChoose={choose}
          samePrice={samePrice}
          onSamePrice={setSamePrice}
          paidBRL={cost.kind === "ok" ? cost.value : 0}
        />
        {kind === "single" && (
          <>
            <Field label="Número">
              <Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="OP16-080" />
            </Field>
            <Field label="Coleção">
              <Input value={set} onChange={(e) => setSet(e.target.value)} placeholder="OP16" />
            </Field>
            <Field label="Variante">
              <Input value={variant} onChange={(e) => setVariant(e.target.value)} placeholder="Foil" />
            </Field>
            <Field label="Condição">
              <Input value={condition} onChange={(e) => setCondition(e.target.value)} placeholder="NM" />
            </Field>
          </>
        )}
        {kind !== "accessory" && (
          <Field label="Idioma">
            <Select value={language} onChange={(e) => changeLanguage(e.target.value as Lang | "")}>
              <option value="">Não informado</option>
              {languages.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Un.">
          <QtyInput reserveNote value={qty} onChange={setQty} />
        </Field>
        <Field label="Preço pago R$ (un.)">
          <MoneyInput reserveNote value={buyBRL} onChange={setBuyBRL} placeholder="0,00" />
        </Field>
        <Field label="Frete do item R$">
          <MoneyInput reserveNote value={shipping} onChange={setShipping} placeholder="0,00" />
        </Field>
        <Field label={kind === "single" ? "Referência de mercado" : "Valor atual R$ (un.)"}>
          <MoneyInput reserveNote
            value={refValue}
            onChange={setRefValue}
            unit={kind === "single" ? "US$" : "R$"}
            placeholder="0,00"
          />
        </Field>
        {same?.gtin && (
          <Field label="GTIN / código de barras">
            <Input value={gtin} onChange={(e) => setGtin(e.target.value)} inputMode="numeric" />
          </Field>
        )}
        {!target && (
          <>
            <Field label="Vendedor / loja">
              <Input value={store} onChange={(e) => setStore(e.target.value)} placeholder="ex.: Legends" />
            </Field>
            <Field label="Comprado em">
              <Input type="date" value={buyDate} onChange={(e) => setBuyDate(e.target.value)} />
            </Field>
          </>
        )}
        <PhotoPick
          files={files}
          onFiles={setFiles}
          copied={copied}
          empty={kind === "single" ? "Sem foto, o site usa a arte da carta." : "Sem foto, o site mostra um quadro vazio."}
        />
      </div>

      <WriteError looks={looks} onRelease={release}>
        {failed}
      </WriteError>
      {photos.left.map((job) => (
        <PhotoLeftNotice
          key={job.key}
          job={job}
          busy={photos.busy}
          onSend={() => void photos.retry(job)}
          onPublish={() => onPublish(job.shopGame, job.id)}
        />
      ))}
      {entered && !started && !noPhoto && (
        <DoneNotice
          detail={entered.name}
          action={
            <Button variant="outline" size="sm" onClick={() => onPublish(entered.game, entered.id)} whileStale>
              Abrir em Anúncios
            </Button>
          }
        >
          {entered.priced ? "Entrou no estoque com preço. Falta publicar." : "Entrou no estoque. Falta preço e publicar."}
        </DoneNotice>
      )}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={saving} whileStale>
          Fechar
        </Button>
        <Button variant="primary" onClick={submit} disabled={!valid || saving}>
          {saving ? "Salvando…" : "Adicionar item"}
        </Button>
      </div>
      <p className="text-[10px] text-slate-500">
        {target
          ? `O item entra no estoque de ${games.find((g) => g.id === game)?.name ?? game}, dentro da compra escolhida acima, e herda a data e o vendedor dela.`
          : `O item entra no estoque de ${games.find((g) => g.id === game)?.name ?? game} como avulso, fora de qualquer compra.`}{" "}
        Depois de salvar, o formulário fica aberto para o próximo item.
      </p>
    </Card>
  );
}

// ItemsList is the flat stock list: every item of a filter, grouped by category,
// with the same row actions as inside a purchase. It serves both the Itens tab
// (everything) and the Avulsos tab (what belongs to no order).
function ItemsList({
  items,
  orders,
  games,
  total,
  onChanged,
  packOf,
  onOpened,
  onSold,
  onCostSaved,
  empty,
}: {
  items: PurchaseItem[];
  orders: PurchaseView[];
  games: { id: string; name: string }[];
  total: number;
  onChanged: (at: string, unsure?: boolean) => Promise<void>;
  packOf: Map<string, PackLink>;
  onOpened: (note: OpenedNote | null) => void;
  onSold: (sold: Sold) => void;
  onCostSaved: (saved: CostSaved) => void;
  empty?: string;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const { busy, failed, write } = useWrite();
  const [sort, onSort] = useSort({ key: "date", dir: "desc" });
  const [collapsed, setCollapsed] = useState<Set<ItemKind>>(new Set());
  // Milhares de linhas com arte travam a tela, então cada categoria começa
  // cortada e cresce sob demanda em vez de esconder o resto atrás da busca.
  const [limit, setLimit] = useState(LOOSE_LIMIT);

  const toggle = useCallback(
    (id: string) =>
      setPicked((prev) => {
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

  const toggleGroup = (kind: ItemKind) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) {
        next.delete(kind);
      } else {
        next.add(kind);
      }
      return next;
    });

  // Picking a whole category at once is the point of the grouping here: bulk was
  // bought as one lot, so it gets attached to an order as one lot.
  const toggleAll = (rows: PurchaseItem[]) =>
    setPicked((prev) => {
      const next = new Set(prev);
      const allPicked = rows.every((it) => next.has(it.id));
      for (const it of rows) {
        if (allPicked) {
          next.delete(it.id);
        } else {
          next.add(it.id);
        }
      }
      return next;
    });

  const attach = async () => {
    if (!target || picked.size === 0) {
      return;
    }
    await write(async () => {
      const refs: ItemRef[] = items
        .filter((it) => picked.has(it.id))
        .map((it) => ({ id: it.id, game: it.game }));
      await attachPurchaseItems(target, refs);
      setPicked(new Set());
      await onChanged("bulk");
    });
  };

  // Anos de lançamentos avulsos são centenas de linhas, então cada categoria
  // mostra as primeiras e diz quantas ficaram de fora, em vez de travar a tela.
  // Ordenar não roda de novo ao marcar uma caixa, e as linhas mantêm o mesmo objeto (G1236).
  const groups = useMemo(
    () =>
      GROUP_ORDER.map((kind) => {
        const all = sortItems(
          items.filter((it) => kindOf(it) === kind),
          sort,
        );
        return {
          kind,
          total: all.length,
          rows: all.slice(0, limit),
          units: all.reduce((s, it) => s + it.qty, 0),
          cost: all.reduce((s, it) => s + it.costBRL, 0),
          open: !collapsed.has(kind),
        };
      }).filter((g) => g.total > 0),
    [items, sort, limit, collapsed],
  );

  if (total === 0) {
    return <EmptyState>{empty ?? "Todo item lançado está dentro de uma compra."}</EmptyState>;
  }
  if (items.length === 0) {
    return <EmptyState hint="ajuste a busca ou os filtros">Nenhum item bate com o filtro.</EmptyState>;
  }

  return (
    <div className={`space-y-3 ${picked.size > 0 ? "max-sm:pb-36" : ""}`}>
      <MergeBar
        items={items.filter((it) => picked.has(it.id))}
        onDone={async () => {
          setPicked(new Set());
          await onChanged("bulk");
        }}
      />
      {/* No balcão ninguém vincula compra: no celular o bloco só aparece com item marcado, preso embaixo. */}
      <div
        className={`flex flex-wrap items-center gap-2 ${
          picked.size === 0
            ? "max-sm:hidden"
            : "max-sm:fixed max-sm:inset-x-4 max-sm:bottom-4 max-sm:z-40 max-sm:rounded-[12px] max-sm:border-[3px] max-sm:border-outline max-sm:bg-panel max-sm:p-3 max-sm:shadow-2xl max-sm:shadow-black/60"
        }`}
      >
        <span className="text-xs text-slate-500">
          {picked.size > 0 ? (
            <>
              <span className="sm:hidden">{plural(picked.size, "marcado", "marcados")}</span>
              <span className="max-sm:hidden">{plural(picked.size, "selecionado", "selecionados")}</span>
            </>
          ) : (
            "Selecione itens para vincular a uma compra"
          )}
        </span>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2 max-sm:w-full max-sm:flex-nowrap">
          <div className="w-64 max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
            <Select value={target} onChange={(e) => setTarget(e.target.value)} className="max-sm:h-11 max-sm:text-base">
              <option value="">Escolha a compra…</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {[o.date, o.store || "sem vendedor"].filter(Boolean).join(" · ")}
                </option>
              ))}
            </Select>
          </div>
          <Button variant="primary" className="max-sm:h-11" onClick={attach} disabled={busy || !target || picked.size === 0}>
            <Link2 className="h-4 w-4" />
            <span className="max-sm:hidden">Mover p/ esta compra</span>
            <span className="sm:hidden">Mover</span>
          </Button>
        </div>
      </div>
      <WriteError>{failed}</WriteError>
      <StaleNotice at="bulk" />

      <div className="sticker sticker-sm @container overflow-x-auto rounded-[12px] bg-panel">
        <Table className={`min-w-[760px] max-sm:min-w-0 ${itemCells}`}>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10" />
              <SortHead label="Item" sortKey="name" sort={sort} onSort={onSort} />
              <SortHead label="Jogo" sortKey="game" sort={sort} onSort={onSort} className="max-sm:hidden" />
              <SortHead label="Un." sortKey="qty" sort={sort} onSort={onSort} className="text-right max-sm:hidden" />
              <SortHead label="Preço un." sortKey="unit" sort={sort} onSort={onSort} className="text-right max-sm:hidden" />
              <SortHead label="Custo" sortKey="cost" sort={sort} onSort={onSort} className="text-right max-sm:hidden" />
              <TableHead className="max-sm:hidden">Status</TableHead>
              <TableHead className="max-sm:hidden" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map((g) => (
              <Fragment key={g.kind}>
                <TableRow className="bg-raised/60">
                  <TableCell className="py-2">
                    <TapCheckbox
                      checked={g.rows.length > 0 && g.rows.every((it) => picked.has(it.id))}
                      onChange={() => toggleAll(g.rows)}
                      title="Selecionar os itens listados desta categoria"
                    />
                  </TableCell>
                  <TableCell colSpan={2} className="cursor-pointer py-2" onClick={() => toggleGroup(g.kind)}>
                    <div className="flex items-center gap-2">
                      {g.open ? (
                        <ChevronDown className="h-4 w-4 text-slate-500" />
                      ) : (
                        <ChevronRight className="h-4 w-4 text-slate-500" />
                      )}
                      <span className="font-semibold text-slate-200">{groupLabels[g.kind]}</span>
                      <span className="text-[11px] text-slate-500">
                        {g.total} {g.total === 1 ? "item" : "itens"}
                        {g.total > g.rows.length && ` · mostrando ${g.rows.length}`}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="py-2 text-right tabular-nums text-slate-400 max-sm:hidden">{g.units}</TableCell>
                  <TableCell className="py-2 max-sm:hidden" />
                  <TableCell className="py-2 text-right font-semibold tabular-nums text-slate-200 max-sm:hidden">
                    {brl2(g.cost)}
                  </TableCell>
                  <TableCell className="py-2 max-sm:hidden" colSpan={2} />
                </TableRow>
                {g.open &&
                  g.rows.map((it) => (
                    <ItemRow
                      key={it.id}
                      item={it}
                      orders={orders}
                      games={games}
                      showOrigin
                      selected={picked.has(it.id)}
                      onSelect={toggle}
                      onChanged={onChanged}
                      packOf={packOf}
                      onOpened={onOpened}
                      onSold={onSold}
                      onCostSaved={onCostSaved}
                    />
                  ))}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </div>
      {groups.some((g) => g.total > g.rows.length) && (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => setLimit((n) => n + LOOSE_LIMIT)}>
            Mostrar mais {LOOSE_LIMIT}
          </Button>
          <span className="text-[11px] text-slate-500">
            Cada categoria mostra até {limit} itens — a busca e os filtros alcançam o resto na hora.
          </span>
        </div>
      )}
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
