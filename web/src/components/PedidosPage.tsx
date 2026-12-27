import { Component, createRef, Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  ImageOff,
  KeyRound,
  PackageCheck,
  RefreshCw,
  Truck,
  Undo2,
  X,
} from "lucide-react";
import {
  listOrders,
  markTrackingTold,
  returnOrderStock,
  undoOrderReturn,
  undoTrackingTold,
  updateOrder,
  type Order,
  type OrderLine,
  type OrderPatch,
  type OrderStatus,
  type ReturnChoice,
} from "../api";
import { ApiError, isUnauthorized, reasonOf } from "../errors";
import { brl2, fullStamp, hasTime, shipsFromLabel } from "../format";
import { extraPayments, extraPaymentsOf, settledDraft, withSettled, type ExtraPayment } from "../extraPayment";
import { mispaidOf, mispaidOrders } from "../mispaid";
import {
  CARD_BOX,
  CARD_CANCEL,
  CARD_LINE,
  PAID_AFTER_CANCEL_LINE,
  cardConfirming,
  notesRows,
  paidAfterCancel,
  replacedOf,
  supersededPaidLine,
} from "../orderWatch";
import type { OrderAlerts } from "../orderAlerts";
import { addressLabel, isPickup, paidWaitLine, phoneLabel, pickupWait, recipientOf, serviceLabel } from "../orderAddress";
import { originRows, originSummary } from "../orderOrigin";
import { declaredLabel, declaredValue, packageLines } from "../orderPackage";
import { byPostDeadline, postDeadline, type PostDeadline } from "../postDeadline";
import { serviceBadge, trackingInputProps } from "../shipLabel";
import {
  newCodeWarning,
  nextInQueue,
  notifiedLine,
  postTitle,
  shippedNow,
  shippedText,
  SHIPPED_TOAST_MS,
  UNDO_SHIPPED,
  undoneText,
} from "../postBlock";
import { afterWrite, emptyDraft, hasUnsaved, shown } from "../orderDraft";
import {
  HalfwayError,
  cleanTracking,
  goesIn,
  halfway,
  leftBehind,
  riderLabel,
  ridersOf,
  ridersToMark,
  togetherTitle,
  trackingDoubt,
  type TrackingDoubt,
} from "../orderShipping";
import {
  TRACKING_FAILED_LINE,
  anyTrackingUntold,
  trackingFailureBox,
  trackingToldError,
  trackingToldLine,
} from "../trackingFailure";
import { moneyStatus, moneyWarning, stockOnly } from "../orderRefund";
import { STOCK_WAIT_LABEL, STOCK_WAIT_RULE, stockWaitLine, stockWaitOf, stockWaits } from "../stockPending";
import {
  boxOf,
  canUndo,
  closingText,
  goneText,
  itemsTitle,
  outOf,
  partialMoney,
  plural,
  removedUnits,
  resaleNote,
  returnButton,
  returnDone,
  rowNote,
  rowsOf,
  undoDone,
  undoQuestion,
  unitsOut,
  wholeAdvice,
  wholeQuestion,
  type ReturnDone,
} from "../orderReturn";
import { repeatLabel, repeatOf } from "../repeatPurchase";
import { matchesSearch, newOrders, newOrdersLine, summaryLine } from "../orderList";
import { cn } from "../lib/utils";
import { useCopy } from "../useCopy";
import { useWrite } from "../useWrite";
import { useOrderFollowUps } from "./ConversasPage";
import CopyByHand from "./CopyByHand";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import { ExtraPaymentAlert, MispaidAlert, NoStockAlert, StockWaitAlert } from "./OrderAlert";
import ReturnDialog from "./ReturnDialog";
import TokenCard from "./TokenCard";
import WriteError from "./WriteError";
import { Kpi, missingOf } from "./ui/kpi";
import { Badge, type BadgeProps } from "./ui/badge";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/confirm";
import { Input } from "./ui/input";
import { Menu } from "./ui/menu";
import { Select } from "./ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { ToggleGroup } from "./ui/toggle-group";
import { paidRevenue } from "../revenue";

type Filter = "all" | "paid" | "shipped" | "delivered" | "pending" | "problems" | "closed";

const filterStatuses: Record<Filter, OrderStatus[]> = {
  all: ["pending", "paid", "failed", "expired", "cancelled", "oversold", "shipped", "delivered", "refunded", "vault"],
  paid: ["paid"],
  shipped: ["shipped"],
  delivered: ["delivered"],
  pending: ["pending"],
  problems: ["oversold", "failed", "refunded"],
  closed: ["expired", "cancelled"],
};

// Pagamento a mais é problema também em pedido pago, enviado ou entregue. Pago depois de
// cancelado também: o cliente pagou duas vezes. Pago com a baixa pendente é problema, e não
// "aguardando pagamento".
function inFilter(o: Order, f: Filter): boolean {
  if (stockWaitOf(o)) {
    return f === "all" || f === "problems";
  }
  return (
    filterStatuses[f].includes(o.status) ||
    (f === "problems" && (extraPaymentsOf(o).length > 0 || paidAfterCancel(o, false) !== null))
  );
}

const filterLabels: Record<Filter, string> = {
  all: "Todos",
  paid: "A enviar",
  shipped: "Enviados",
  delivered: "Entregues",
  pending: "Pendentes",
  problems: "Problemas",
  closed: "Expirados",
};

const FILTER_ORDER: Filter[] = ["all", "paid", "shipped", "delivered", "pending", "problems", "closed"];

const statusLabels: Record<OrderStatus, string> = {
  pending: "Aguardando pagamento",
  paid: "Pago",
  failed: "Pagamento falhou",
  expired: "Expirado",
  cancelled: "Cancelado",
  oversold: "Sem estoque",
  shipped: "Enviado",
  delivered: "Entregue",
  refunded: "Reembolsado",
  vault: "No cofre",
};

const statusVariants: Record<OrderStatus, BadgeProps["variant"]> = {
  pending: "amber",
  paid: "emerald",
  failed: "rose",
  expired: "default",
  cancelled: "default",
  oversold: "rose",
  shipped: "sky",
  delivered: "default",
  refunded: "rose",
  vault: "violet",
};

const manualTargets: Record<OrderStatus, OrderStatus[]> = {
  pending: ["cancelled"],
  failed: ["cancelled"],
  expired: ["cancelled"],
  oversold: ["paid", "shipped", "delivered", "refunded", "cancelled"],
  paid: ["shipped", "delivered", "refunded"],
  shipped: ["paid", "delivered", "refunded"],
  delivered: ["paid", "shipped", "refunded"],
  refunded: ["paid", "shipped", "delivered"],
  cancelled: [],
  // Do cofre só sai pela retirada (entregue) ou pelo envio que o cliente pede no site.
  vault: ["delivered", "refunded"],
};

// stillKept: comprado para o cofre e ainda não saiu. Só ele volta ao cofre (estorno desfeito).
const stillKept = (o: Order) => Boolean(o.vault && !o.vault.shipOrder && !o.vault.releasedAt);

function targetsOf(o: Order): OrderStatus[] {
  const list = manualTargets[o.status];
  if (!stillKept(o)) {
    return list;
  }
  if (o.status === "oversold" || o.status === "refunded") {
    return ["vault", ...list.filter((s) => s !== "paid" && s !== "shipped")];
  }
  return list;
}

const fulfilled: OrderStatus[] = ["paid", "shipped", "delivered", "vault"];

function holdsStock(o: Order): boolean {
  return o.lines.some((l) => (l.tradeIDs ?? []).length > 0);
}

function isStatus(value: string): value is OrderStatus {
  return filterStatuses.all.some((s) => s === value);
}

function isFilter(value: string): value is Filter {
  return FILTER_ORDER.some((f) => f === value);
}

function cpfLabel(cpf: string): string {
  return cpf.length === 11
    ? `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`
    : cpf;
}

function preorderDate(o: Order): string {
  return o.lines.reduce((latest, l) => (l.shipsFrom && l.shipsFrom > latest ? l.shipsFrom : latest), "");
}

const paymentLabels: Record<"pix" | "card", string> = { pix: "Pix", card: "Cartão" };

// O cartão em análise não aparece em inglês na tela.
function mpStatusLabel(status?: string): string {
  return status === "in_process" ? "em análise" : (status ?? "");
}

// Pedidos abre em "A enviar": sem o ponto, ninguém vê o aviso que está em Enviados (G726).
function UntoldDot() {
  return (
    <>
      <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-amber-400 ring-2 ring-outline" aria-hidden />
      <span className="sr-only">, tem rastreio não avisado</span>
    </>
  );
}

export default function PedidosPage({
  alerts,
  focus,
  onFocused,
}: {
  alerts: OrderAlerts;
  /** Pedido para abrir ao entrar, vindo de outra tela (ex.: Avaliações). */
  focus?: string | null;
  onFocused?: () => void;
}) {
  // A lista é a mesma do número do menu e se renova sozinha.
  const { orders, loaded, failure, since, refresh, replace: replaceOrder, markSeen } = alerts;
  const [refreshing, setRefreshing] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [picked, setPicked] = useState<Filter | null>(focus ? "all" : null);
  const [open, setOpen] = useState<string | null>(focus ?? null);
  // G955: "Buscar nº, nome ou CEP", dentro do filtro escolhido.
  const [query, setQuery] = useState("");
  const unauthorized = isUnauthorized(failure);
  const error =
    failure === null || unauthorized ? null : failure instanceof Error ? failure.message : "falha ao carregar os pedidos";

  const load = useCallback(async () => {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }, [refresh]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const byStatus: Record<OrderStatus, number> = {
      pending: 0,
      paid: 0,
      failed: 0,
      expired: 0,
      cancelled: 0,
      oversold: 0,
      shipped: 0,
      delivered: 0,
      refunded: 0,
      vault: 0,
    };
    for (const o of orders) {
      byStatus[o.status] += 1;
    }
    return { byStatus, revenue: paidRevenue(orders) };
  }, [orders]);

  const filter: Filter = picked ?? (counts.byStatus.paid > 0 ? "paid" : "all");

  const { followUps, followUpsError, reloadFollowUps } = useOrderFollowUps(counts.byStatus.paid > 0);

  // O pedido aberto fica na tela mesmo quando outra pessoa muda o status dele. Em "A
  // enviar", o mais urgente vem no topo (G840): pelo "postar até", não pela data do pedido.
  const visible = useMemo(() => {
    const shown = orders.filter((o) => (inFilter(o, filter) && matchesSearch(o, query)) || o.id === open);
    return filter === "paid" ? byPostDeadline(shown) : shown;
  }, [orders, filter, open, query]);

  // G955: "Novo" só no pago desde a última vez que a lista foi vista e nas últimas 12 h.
  // Com mais de 5, um aviso só acima da lista.
  const fresh = useMemo(() => newOrders(orders, since, Date.now()), [orders, since]);

  const pick = (next: Filter) => {
    setPicked(next);
    setOpen((id) => (orders.some((o) => o.id === id && inFilter(o, next)) ? id : null));
  };

  // Com texto por salvar, o pedido que mudou de status continua aberto até alguém fechar.
  const replace = (updated: Order, unsaved: boolean) => {
    replaceOrder(updated);
    if (!unsaved && !inFilter(updated, filter)) {
      setOpen((id) => (id === updated.id ? null : id));
    }
  };

  // Só conta como visto o que apareceu: com outro filtro, ou com a aba escondida, o
  // pedido novo não está na frente de ninguém.
  const showsPaid = loaded && (filter === "paid" || filter === "all");
  useEffect(() => {
    if (!showsPaid) {
      return;
    }
    const seen = () => {
      if (document.visibilityState === "visible") {
        markSeen();
      }
    };
    seen();
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, [showsPaid, markSeen]);

  const openRow = useRef<HTMLTableRowElement>(null);

  // O pedido que veio de outra tela abre e rola até ficar à vista, uma vez só.
  const focused = useRef(false);
  useEffect(() => {
    if (!focus || focused.current || !loaded) {
      return;
    }
    focused.current = true;
    openRow.current?.scrollIntoView({ block: "center" });
    onFocused?.();
  }, [focus, loaded, onFocused]);

  // G955: depois de "Marcar enviado", um aviso com Desfazer por 6 s, e o próximo da fila
  // abre no topo da tela. O Desfazer volta o status a Pago, como o seletor de Status.
  const [shippedToast, setShippedToast] = useState<ShippedToast | null>(null);
  const [jumpTo, setJumpTo] = useState<string | null>(null);
  useEffect(() => {
    if (jumpTo !== null && open === jumpTo) {
      setJumpTo(null);
      openRow.current?.scrollIntoView({ block: "start" });
    }
  }, [jumpTo, open]);
  useEffect(() => {
    if (!shippedToast || shippedToast.busy || shippedToast.failed || shippedToast.notice) {
      return;
    }
    const timer = window.setTimeout(() => setShippedToast(null), SHIPPED_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [shippedToast]);

  const onShipped = (marked: Order[]) => {
    const [main] = marked;
    const next = nextInQueue(visible, main.id, marked.map((o) => o.id));
    setShippedToast({
      text: shippedText(marked.map((o) => o.number), main.trackingCode ?? ""),
      left: marked,
      busy: false,
      failed: null,
      notice: null,
    });
    if (next) {
      setOpen(next);
      setJumpTo(next);
    }
  };

  const undoShipped = async () => {
    if (!shippedToast || shippedToast.busy) {
      return;
    }
    const left = [...shippedToast.left];
    const back = left[0].id;
    // O pedido que volta já diz se o cliente recebeu o rastreio (caso c): aí o aviso fica.
    let notice = shippedToast.notice;
    setShippedToast({ ...shippedToast, busy: true, failed: null });
    try {
      while (left.length > 0) {
        const updated = await updateOrder(left[0].id, UNDO_SHIPPED);
        replaceOrder(updated);
        if (updated.id === back) {
          notice = undoneText(updated);
        }
        left.shift();
      }
    } catch (err: unknown) {
      setShippedToast({ ...shippedToast, left, busy: false, failed: reasonOf(err), notice });
      refresh();
      return;
    }
    setShippedToast(notice ? { ...shippedToast, text: notice, left: [], busy: false, failed: null, notice } : null);
    setOpen(back);
    setJumpTo(back);
  };

  const mispaid = useMemo(() => mispaidOrders(orders), [orders]);
  const extra = useMemo(() => extraPayments(orders), [orders]);
  const stockWait = useMemo(() => stockWaits(orders), [orders]);

  const untold = useMemo(() => anyTrackingUntold(orders), [orders]);

  const countOf = (f: Filter) => orders.filter((o) => inFilter(o, f)).length;

  const missing = missingOf(loaded, error !== null || unauthorized);

  const tokenCard = (unauthorized || showToken) && (
    <TokenCard
      onSaved={() => {
        setShowToken(false);
        load();
      }}
      onCancel={unauthorized ? undefined : () => setShowToken(false)}
    />
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ToggleGroup
          className="flex-wrap rounded-[20px]!"
          value={filter}
          onChange={(v) => {
            if (isFilter(v)) {
              pick(v);
            }
          }}
          options={FILTER_ORDER.map((f) => ({
            value: f,
            label: missing ? (
              filterLabels[f]
            ) : (
              <>
                {`${filterLabels[f]} · ${countOf(f)}`}
                {f === "shipped" && untold && <UntoldDot />}
              </>
            ),
          }))}
        />
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar nº, nome ou CEP"
            aria-label="Buscar nº, nome ou CEP"
            autoComplete="off"
            className="min-w-0 flex-1 text-base sm:w-60 sm:flex-none sm:text-sm"
          />
          <Button
            variant="outline"
            size="sm"
            className="max-md:h-9"
            onClick={load}
            disabled={refreshing}
            aria-label="Atualizar pedidos"
            title="Atualizar pedidos"
          >
            <RefreshCw className={refreshing ? "animate-spin" : ""} />
          </Button>
          <Menu
            label="Mais opções dos pedidos"
            variant="outline"
            items={[
              {
                label: showToken ? "Fechar o token" : "Trocar token",
                icon: <KeyRound className="h-4 w-4" />,
                onSelect: () => setShowToken((v) => !v),
                note: "O token de administrador deste navegador",
              },
            ]}
          />
        </div>
      </div>

      {/* G955: fora de "Todos", uma linha de resumo no lugar dos cartões, e a lista começa acima da dobra. */}
      {filter !== "all" ? (
        !missing && (
          <p className="flex min-h-8 items-center text-sm text-slate-300">
            {summaryLine(orders, brl2(counts.revenue.salesBRL))}
          </p>
        )
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi
            icon={<PackageCheck className="h-5 w-5" />}
            label="Pagos para enviar"
            value={String(counts.byStatus.paid)}
            missing={missing}
            sub={paidWaitLine(orders)}
            subWraps
          />
          <Kpi
            icon={<Truck className="h-5 w-5" />}
            label="Enviados"
            value={String(counts.byStatus.shipped)}
            missing={missing}
            sub={`já postados · ${plural(counts.byStatus.delivered, "entregue", "entregues")}`}
          />
          <Kpi
            icon={<Coins className="h-5 w-5" />}
            label="Receita paga"
            value={brl2(counts.revenue.salesBRL)}
            missing={missing}
            sub={
              counts.revenue.vaultFreightBRL > 0
                ? `pagos, enviados e entregues, com frete · frete do cofre à parte: ${brl2(counts.revenue.vaultFreightBRL)}`
                : "pagos, enviados e entregues, com frete"
            }
          />
          <Kpi
            icon={<Clock className="h-5 w-5" />}
            label="Pendentes"
            value={String(counts.byStatus.pending - stockWait.length)}
            missing={missing}
            sub="aguardando pagamento"
          />
        </div>
      )}

      {tokenCard}

      {counts.byStatus.oversold > 0 && filter !== "problems" && (
        <NoStockAlert count={counts.byStatus.oversold} action="Ver quais são" onOpen={() => pick("problems")} />
      )}

      {stockWait.length > 0 && (
        <StockWaitAlert
          orders={stockWait}
          action="Ver quais são"
          onOpen={filter === "problems" ? undefined : () => pick("problems")}
        />
      )}

      {mispaid.length > 0 && (
        <MispaidAlert
          orders={mispaid}
          action="Ver quais são"
          onOpen={filter === "problems" ? undefined : () => pick("problems")}
        />
      )}

      {extra.length > 0 && (
        <ExtraPaymentAlert
          payments={extra}
          action="Ver quais são"
          onOpen={filter === "problems" ? undefined : () => pick("problems")}
        />
      )}

      {error && <LoadError onRetry={load}>{`Não carregou os pedidos. ${error}`}</LoadError>}

      {followUpsError && (
        <LoadError onRetry={reloadFollowUps}>
          {`Não carregou as etiquetas do pós-venda. Antes de postar, veja em Conversas se algum pedido está esperando. ${followUpsError}`}
        </LoadError>
      )}

      {!fresh.badges && (filter === "paid" || filter === "all") && (
        <p role="status" className="text-sm font-semibold text-rose-300">
          {newOrdersLine(fresh.ids.size, fresh.from, Date.now())}
        </p>
      )}

      {unauthorized && !loaded ? (
        <EmptyState hint="informe o token acima">Os pedidos pedem o token de administrador.</EmptyState>
      ) : missing ? (
        missing === "loading" && <EmptyState>Carregando pedidos…</EmptyState>
      ) : orders.length === 0 ? (
        <EmptyState>Nenhum pedido pelo site ainda.</EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState hint={query ? "mude a busca ou olhe em Todos" : "troque o filtro"}>
          {query ? `Nenhum pedido com “${query}” em “${filterLabels[filter]}”.` : `Nenhum pedido em “${filterLabels[filter]}”.`}
        </EmptyState>
      ) : (
        <KeepInPlace anchor={openRow} openID={open} orders={orders}>
          <Table className="min-w-[900px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Nº</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Comprador</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Frete</TableHead>
                <TableHead>Rastreio</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((o) => (
                <OrderRow
                  key={o.id}
                  rowRef={open === o.id ? openRow : undefined}
                  order={o}
                  orders={orders}
                  fresh={fresh.badges && fresh.ids.has(o.id)}
                  followUp={o.status === "paid" ? followUps[o.id] : undefined}
                  open={open === o.id}
                  onToggle={() => setOpen((k) => (k === o.id ? null : o.id))}
                  onChanged={replace}
                  onReread={refresh}
                  onShipped={onShipped}
                />
              ))}
            </TableBody>
          </Table>
        </KeepInPlace>
      )}

      {shippedToast && (
        <div
          role="status"
          className={cn(
            "fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-md items-center gap-3 rounded-[12px] border-2 border-emerald-500 bg-panel px-4 py-3 shadow-lg",
            (shippedToast.notice || shippedToast.failed) && "max-md:flex-wrap",
          )}
        >
          <div className={cn("min-w-0 flex-1 text-sm font-semibold", (shippedToast.notice || shippedToast.failed) && "max-md:basis-full")}>
            <p className={cn("break-words", shippedToast.notice ? "text-amber-300" : "text-emerald-300")}>{shippedToast.text}</p>
            {shippedToast.failed && (
              <p className="mt-1 text-[11px] font-medium text-rose-300">Não voltou para Pago. {shippedToast.failed}</p>
            )}
          </div>
          {shippedToast.left.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              className={cn("shrink-0 max-md:h-11", (shippedToast.notice || shippedToast.failed) && "max-md:ml-auto")}
              disabled={shippedToast.busy}
              onClick={undoShipped}
            >
              <Undo2 className="h-3 w-3" /> {shippedToast.failed ? "Tentar de novo" : "Desfazer"}
            </Button>
          )}
          {(shippedToast.failed || shippedToast.notice) && (
            <Button
              variant="ghost"
              size="sm"
              className={cn("shrink-0 max-md:h-11", shippedToast.left.length === 0 && "max-md:ml-auto")}
              onClick={() => setShippedToast(null)}
            >
              Fechar
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

interface ShippedToast {
  text: string;
  /** Os pedidos que o Desfazer ainda volta a Pago: o aberto primeiro, depois quem foi junto. */
  left: Order[];
  busy: boolean;
  failed: string | null;
  /** Depois do Desfazer: o cliente já recebeu o rastreio, ou ele já está indo. Fica até Fechar. */
  notice: string | null;
}

interface KeepInPlaceProps {
  anchor: RefObject<HTMLElement | null>;
  openID: string | null;
  orders: Order[];
  children: ReactNode;
}

// KeepInPlace segura o pedido aberto na mesma altura da tela quando uma linha nova entra
// acima dele. O Safari não faz isso sozinho; nos outros, overflow-anchor evita contar duas vezes.
class KeepInPlace extends Component<KeepInPlaceProps> {
  // G955: a largura da caixa vai para --box-w, e o pedido aberto cabe nela a 1024 em vez
  // de seguir os 900 px da tabela (o endereço ficava cortado).
  private box = createRef<HTMLDivElement>();
  private sizes: ResizeObserver | null = null;

  componentDidMount() {
    const el = this.box.current;
    if (!el || typeof ResizeObserver === "undefined") {
      return;
    }
    this.sizes = new ResizeObserver(() => el.style.setProperty("--box-w", `${el.clientWidth}px`));
    this.sizes.observe(el);
  }

  componentWillUnmount() {
    this.sizes?.disconnect();
  }

  getSnapshotBeforeUpdate(): number | null {
    return this.props.anchor.current?.getBoundingClientRect().top ?? null;
  }

  componentDidUpdate(prev: KeepInPlaceProps, _: unknown, before: number | null) {
    const now = this.props.anchor.current?.getBoundingClientRect().top;
    if (before !== null && now !== undefined && prev.orders !== this.props.orders && prev.openID === this.props.openID) {
      window.scrollBy({ top: now - before, behavior: "instant" });
    }
  }

  render() {
    return (
      <div ref={this.box} className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel [overflow-anchor:none]">
        {this.props.children}
      </div>
    );
  }
}

type Returning = { order: Order; refused: string | null } & (
  | { about: "items" }
  | { about: "whole" }
  | { about: "undo"; line: OrderLine; id: string; units: number }
);

type Question =
  | { about: "tracking"; sent: OrderPatch; doubt: TrackingDoubt }
  | { about: "riders"; sent: OrderPatch; status: "shipped" | "delivered"; riders: Order[] };

// O botão do rastreio avisado à mão que foi tocado: o erro dele aparece na caixa, não no pé do pedido.
type Told = "tell" | "untell";

// Os avisos do pedido aberto cabem na largura do celular, sem arrastar a tabela.
const PHONE_WIDTH = "max-w-[calc(100vw-81px)] sm:max-w-none";
// Com botão à direita, a caixa também para na parte visível da tabela até ela caber inteira. A partir de 1024 px desconta o menu lateral.
const VISIBLE_WIDTH =
  "max-w-[calc(100vw-81px)] sm:max-w-[calc(100vw-100px)] lg:max-w-[calc(100vw-372px)] xl:max-w-none";

// G840: até quando postar, a previsão que o cliente viu e o destaque de atrasado, em texto
// pequeno para a linha não crescer. Abaixo de xl (1280) a coluna Frete pode ficar fora da
// caixa da tabela (celular, e tablet ou 1024 com o menu aberto): as linhas ficam na célula
// do comprador, com o destaque embaixo, para não sair da tela.
function PostDeadlineLines({ deadline, className, stacked }: { deadline: PostDeadline; className?: string; stacked?: boolean }) {
  const mark = (text: string, tone: string) => (
    <span className={cn("rounded px-1 font-bold", stacked ? "mt-0.5 block w-fit" : "ml-1", tone)}>{text}</span>
  );
  return (
    <div className={cn("whitespace-nowrap text-[10px]", className)}>
      <div className={cn("font-semibold", deadline.late ? "text-amber-300" : "text-slate-200")}>
        {deadline.line}
        {deadline.late && mark("Atrasado", "bg-amber-400 text-slate-950")}
      </div>
      {deadline.promised && <div className="font-medium text-slate-400">{deadline.promised}</div>}
    </div>
  );
}

function OrderRow({
  rowRef,
  order,
  orders,
  fresh,
  followUp,
  open,
  onToggle,
  onChanged,
  onReread,
  onShipped,
}: {
  rowRef?: RefObject<HTMLTableRowElement | null>;
  order: Order;
  orders: Order[];
  fresh: boolean;
  followUp?: string;
  open: boolean;
  onToggle: () => void;
  onChanged: (o: Order, unsaved: boolean) => void;
  onReread: () => void;
  /** O pedido aberto saiu de "A enviar": ele primeiro, depois quem foi junto. */
  onShipped: (marked: Order[]) => void;
}) {
  const [draft, setDraft] = useState(emptyDraft);
  const tracking = shown(draft, order, "trackingCode");
  const notes = shown(draft, order, "notes");
  const { busy, failed, write } = useWrite();
  const [halted, setHalted] = useState<string | null>(null);
  const { copied, refused, copy } = useCopy();
  // Lote 273: o valor declarado tem o seu próprio "Copiado", separado do endereço.
  const declaredCopy = useCopy();
  const [viewing, setViewing] = useState<string | null>(null);
  const [target, setTarget] = useState<OrderStatus>(order.status);
  const [returned, setReturned] = useState<ReturnDone | null>(null);
  // A linha do que saiu entra acima do botão e empurra o aviso para fora da tela do celular.
  const returnedNote = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (returned) {
      returnedNote.current?.scrollIntoView({ block: "nearest" });
    }
  }, [returned]);

  useEffect(() => {
    setTarget(order.status);
  }, [order.status]);

  // wrote: o botão do rastreio avisado à mão que gravou por último, ou null para os outros.
  const [wrote, setWrote] = useState<Told | null>(null);
  // Quem foi marcado junto nesta gravação, para o aviso e o Desfazer (G955).
  const marked = useRef<Order[]>([]);
  const run = (call: () => Promise<Order>, sent: OrderPatch = {}, from: Told | null = null) =>
    write(async () => {
      setWrote(from);
      setHalted(null);
      setReturned(null);
      marked.current = [];
      try {
        const updated = await call();
        const unsaved = hasUnsaved(afterWrite(draft, sent), updated);
        onChanged(updated, unsaved);
        setDraft((d) => afterWrite(d, sent));
        if (shippedNow(order, sent, updated, unsaved)) {
          onShipped([updated, ...marked.current]);
        }
      } catch (err: unknown) {
        if (isUnauthorized(err)) {
          onReread();
        } else if (err instanceof HalfwayError) {
          setHalted(err.message);
        } else {
          throw err;
        }
      }
    });

  const patch = (body: OrderPatch) => run(() => updateOrder(order.id, body), body);

  const riders = ridersOf(order, orders);
  const stranded = leftBehind(order, orders);
  const box = goesIn(order, orders);
  // Com o aviso de pago depois de cancelado, o de compra repetida não aparece.
  const repeat = paidAfterCancel(order, false) ? null : repeatOf(order, orders);
  const [question, setQuestion] = useState<Question | null>(null);
  const dropQuestion = useCallback(() => setQuestion(null), []);
  const trackingField = useRef<HTMLInputElement>(null);
  const backToTracking = useCallback(() => {
    setQuestion(null);
    trackingField.current?.focus();
  }, []);

  // Grava depois de perguntar o que precisa: primeiro o rastreio, depois quem vai junto.
  const ask = (sent: OrderPatch) => {
    const doubt = trackingDoubt(order, sent, orders);
    if (doubt) {
      setQuestion({ about: "tracking", sent, doubt });
    } else {
      askRiders(sent);
    }
  };

  // Relê os pedidos antes de perguntar: o Pix de quem vai junto pode ter caído agora. Se
  // a leitura falhar, vale o que está na tela.
  const askRiders = async (sent: OrderPatch) => {
    setQuestion(null);
    const { status } = sent;
    if (status === "shipped" || status === "delivered") {
      let ready: Order[] = [];
      await write(async () => {
        const now = await listOrders().catch(() => orders);
        ready = ridersToMark(order, status, now);
      });
      if (ready.length > 0) {
        setQuestion({ about: "riders", sent, status, riders: ready });
        return;
      }
    }
    patch(sent);
  };

  // Quem vai junto é gravado antes: se algum falhar, este pedido ainda está na tela para
  // dizer qual foi, e tentar de novo só repete o que faltou.
  const patchTogether = (sent: OrderPatch, status: "shipped" | "delivered", together: Order[]) =>
    run(async () => {
      const left = [...together, order];
      const done: number[] = [];
      for (;;) {
        const next = left[0];
        try {
          const updated = await updateOrder(next.id, next.id === order.id ? sent : { status });
          if (next.id === order.id) {
            return updated;
          }
          onChanged(updated, false);
          marked.current.push(updated);
        } catch (err: unknown) {
          if (isUnauthorized(err)) {
            throw err;
          }
          throw halfway(status, done, left.map((o) => o.number), reasonOf(err));
        }
        done.push(next.number);
        left.shift();
      }
    }, sent);

  // A janela guarda o pedido como ele estava ao abrir: é o que a pessoa leu para escolher.
  const [returning, setReturning] = useState<Returning | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const closeReturn = useCallback(() => setReturning(null), []);
  useEffect(() => {
    if (returning === null && !busy) {
      opener.current?.focus({ preventScroll: true });
      opener.current = null;
    }
  }, [returning, busy]);

  // Uma recusa fica na janela, com o motivo. Nos outros erros parte pode ter entrado: a janela
  // fecha, o motivo fica no pedido e a lista é lida de novo.
  const sendReturn = (call: () => Promise<Order>, done: (updated: Order) => ReturnDone) =>
    run(async () => {
      try {
        const updated = await call();
        closeReturn();
        setReturned(done(updated));
        return updated;
      } catch (err: unknown) {
        const reason = reasonOf(err);
        if (err instanceof ApiError && err.status === 409 && !reason.startsWith("Só parte voltou")) {
          setReturning(returning && { ...returning, refused: reason });
          return order;
        }
        closeReturn();
        if (!isUnauthorized(err)) {
          onReread();
        }
        throw reason.startsWith("Só parte voltou") ? new HalfwayError(reason) : err;
      }
    });

  const sendChosen = (chosen: ReturnChoice[] | null, units: number) =>
    sendReturn(
      () => returnOrderStock(order.id, chosen),
      (updated) => returnDone(updated, units, statusLabels[updated.status]),
    );

  const reloadReturn = () =>
    run(async () => {
      const all = await listOrders().catch((err: unknown) => {
        setReturning(returning && { ...returning, refused: reasonOf(err) });
        return orders;
      });
      const now = all.find((o) => o.id === order.id) ?? order;
      if (all !== orders) {
        const next = returnButton(now);
        setReturning(next && { about: next.whole ? "whole" : "items", order: now, refused: null });
      }
      return now;
    });

  const changeStatus = () => {
    if (
      (target === "cancelled" || target === "refunded") &&
      !window.confirm(
        [
          returnsStock
            ? `Mudar o pedido #${order.number} para "${statusLabels[target]}"? ${closingText(order)}`
            : keepsStock
              ? `Mudar o pedido #${order.number} para "${statusLabels[target]}"? O pedido já foi enviado: os itens não voltam ao estoque sozinhos, use "Devolver ao estoque" quando o produto voltar.`
              : `Mudar o pedido #${order.number} para "${statusLabels[target]}"?`,
          warning,
          target === "cancelled" && confirming ? CARD_CANCEL : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      )
    ) {
      return;
    }
    const code = cleanTracking(tracking);
    ask(target === "shipped" && code !== (order.trackingCode ?? "") ? { status: target, trackingCode: code } : { status: target });
  };

  // O servidor só aceita "Reembolsado" enquanto a baixa espera.
  const stockWait = stockWaitOf(order);
  const targets: OrderStatus[] = stockWait ? ["refunded"] : targetsOf(order);
  const statusLabel = stockWait ? STOCK_WAIT_LABEL : statusLabels[order.status];
  const statusBadge = <Badge variant={stockWait ? "rose" : statusVariants[order.status]}>{statusLabel}</Badge>;
  const shipped = order.status === "shipped" || order.status === "delivered";
  const canShip = order.status === "paid";
  const pickup = isPickup(order);
  // G841: o pacote da etiqueta. Lote 273: e o valor a declarar, até R$ 111,80.
  const packages = packageLines(order.packages);
  const declared = declaredLabel(order);
  const waiting = pickupWait(order, new Date());
  const deadline = postDeadline(order, new Date());
  const badge = serviceBadge(order);
  const post = canShip || shipped ? postTitle(order, deadline) : null;
  // O cliente já tem o rastreio (casos a, b e c): o painel só informa, o servidor não muda.
  const notified = pickup ? null : notifiedLine(order);
  const codeWarning = pickup ? null : newCodeWarning(order, cleanTracking(tracking));
  // O erro aparece colado no que a pessoa clicou: no bloco Postar ou no fim do pedido.
  const postBlock = useRef<HTMLDivElement>(null);
  const [fromPost, setFromPost] = useState(false);
  const takesStock = (order.status === "oversold" || order.status === "refunded") && fulfilled.includes(target);
  const releasing = (target === "cancelled" || target === "refunded") && holdsStock(order);
  const returnsStock = releasing && !shipped;
  const keepsStock = releasing && shipped;
  const button = returnButton(order);
  const removed = removedUnits(order);
  const gone = rowNote(order);
  const partial = partialMoney(order);
  const whatsapp = `https://wa.me/55${order.buyer.phone}`;
  const preorder = preorderDate(order);
  const mispaid = mispaidOf(order);
  const warning = moneyWarning(order, target);
  const money = moneyStatus(order);
  const extra = extraPaymentsOf(order);
  const confirming = cardConfirming(order);
  const replaced = replacedOf(order, Date.now());
  const doublePaid = paidAfterCancel(order, pickup);
  const supersededLine = supersededPaidLine(order);
  const untold = trackingFailureBox(order);
  const told = trackingToldLine(order);
  const [settling, setSettling] = useState<ExtraPayment | null>(null);
  const keepAlert = useCallback(() => setSettling(null), []);

  // Só um dos dois botões existe por vez. O que foi tocado some ao salvar, e o foco cairia no topo da página.
  const toldButton = useRef<HTMLButtonElement>(null);
  const toldTapped = useRef(false);
  useEffect(() => {
    if (toldTapped.current && !busy) {
      toldTapped.current = false;
      if (document.activeElement === document.body) {
        toldButton.current?.focus({ preventScroll: true });
      }
    }
  }, [busy]);

  // Na falha a lista não é relida: com o código novo na tela, o próximo toque marcaria um código que o cliente não tem.
  const sendTold = (from: Told) => {
    toldTapped.current = true;
    const send = from === "tell" ? markTrackingTold : undoTrackingTold;
    return run(
      () =>
        send(order.id, order.trackingCode ?? "").catch((err: unknown) => {
          throw isUnauthorized(err) ? err : new Error(trackingToldError(err, from === "untell"));
        }),
      {},
      from,
    );
  };

  // Grava só o "resolvido", por cima da nota que já estava salva.
  const settle = (paymentID: number) =>
    run(async () => {
      const saved = order.notes ?? "";
      const updated = await updateOrder(order.id, { notes: withSettled(saved, paymentID) });
      setDraft((d) => ({ ...d, notes: settledDraft(d.notes, saved, paymentID) }));
      return updated;
    });
  // As linhas embaixo do status. No celular, a coluna Status fica fora da tela: elas se
  // repetem na célula do comprador.
  const statusLines = (
    <>
      {confirming && <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-amber-300">{CARD_LINE}</div>}
      {replaced?.qr && <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-amber-300">{replaced.line}</div>}
      {replaced && !replaced.qr && replaced.line && (
        <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-slate-400">{replaced.line}</div>
      )}
      {supersededLine && <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-slate-400">{supersededLine}</div>}
      {doublePaid && (
        <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-rose-300">{PAID_AFTER_CANCEL_LINE}</div>
      )}
      {untold && <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-amber-300">{TRACKING_FAILED_LINE}</div>}
      {mispaid && (
        <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-rose-300">
          {mispaid.paid === null ? "Pago com valor diferente" : `Pagou ${brl2(mispaid.paid)}, valor diferente`}
        </div>
      )}
      {extra.map((p) => (
        <div key={p.paymentID} className="mt-1 whitespace-nowrap text-[10px] font-semibold text-rose-300">
          {p.amount === null ? "Pagamento a mais" : `Entrou mais ${brl2(p.amount)}`}
        </div>
      ))}
    </>
  );
  const rowNotes = (repeat || riders.length > 0 || box || stranded || gone) && (
    <>
      {gone && <BoxNote className={gone.alert ? "text-amber-300" : "text-slate-400"}>{gone.text}</BoxNote>}
      {repeat && <BoxNote className="text-amber-300">{repeatLabel(repeat)}</BoxNote>}
      {riders.map((r) => (
        <BoxNote key={r.id} className={r.status === "pending" ? "text-slate-400" : "text-amber-300"}>
          Vai junto: {riderLabel(r)}
        </BoxNote>
      ))}
      {box && <BoxNote className="text-amber-300">{box}</BoxNote>}
      {stranded && <BoxNote className="text-rose-300">{stranded}</BoxNote>}
    </>
  );

  return (
    <>
      <TableRow ref={rowRef} className={cn("cursor-pointer", rowNotes && "border-b-0 sm:border-b-2")} onClick={onToggle}>
        <TableCell className="whitespace-nowrap font-semibold tabular-nums text-slate-100">
          {/* A coluna guarda o lugar do selo: pedido novo não empurra as outras. */}
          <div className="sm:min-w-[88px]">
            #{order.number}
            {fresh && (
              <Badge variant="rose" className="mt-1 flex w-fit sm:ml-2 sm:mt-0 sm:inline-flex">
                Novo
              </Badge>
            )}
          </div>
        </TableCell>
        <TableCell className="whitespace-nowrap tabular-nums text-slate-400">
          {fullStamp(order.createdAt)}
        </TableCell>
        <TableCell>
          <div className="min-w-0">
            <div className="truncate font-medium text-slate-100">{order.buyer.name}</div>
            {recipientOf(order) && (
              <div className="truncate text-[10px] font-medium text-amber-300">Recebe: {recipientOf(order)}</div>
            )}
            <div className="truncate text-[10px] text-slate-500">
              {order.address.city ? `${order.address.city} - ${order.address.state}` : serviceLabel(order)}
            </div>
            {/* G955: o serviço à vista mesmo com a coluna Frete fora da caixa da tabela. */}
            {badge && (
              <Badge
                className={cn(
                  "mt-0.5 h-5 bg-transparent px-1.5 text-[10px] text-slate-300",
                  badge.rush && "border-amber-400 text-amber-300",
                )}
              >
                {badge.text}
              </Badge>
            )}
            {/* No celular a coluna Status fica fora da tela. */}
            {waiting && <div className="whitespace-nowrap text-[10px] font-semibold text-amber-300 sm:hidden">{waiting}</div>}
            {deadline && <PostDeadlineLines deadline={deadline} className="xl:hidden" stacked />}
            <div className="sm:hidden">
              {order.status !== "paid" && (
                <div className="mt-1">
                  {statusBadge}
                </div>
              )}
              {statusLines}
            </div>
          </div>
        </TableCell>
        <TableCell>
          {statusBadge}
          {preorder && (
            <Badge variant="amber" className="ml-1">
              Pré-venda · {shipsFromLabel(preorder)}
            </Badge>
          )}
          {waiting && (
            <div className="mt-1 hidden whitespace-nowrap text-[10px] font-semibold text-amber-300 sm:block">{waiting}</div>
          )}
          {statusLines}
          {followUp && <div className="mt-1 whitespace-nowrap text-[10px] font-medium text-amber-300">{followUp}</div>}
          {rowNotes && <div className="hidden sm:block">{rowNotes}</div>}
        </TableCell>
        <TableCell className="text-right font-semibold tabular-nums text-slate-200">
          {brl2(order.totals.totalBRL)}
        </TableCell>
        <TableCell className="whitespace-nowrap text-[11px] text-slate-400">
          {[order.shipping.company, serviceLabel(order)].filter(Boolean).join(" · ") || "—"}
          {deadline && <PostDeadlineLines deadline={deadline} className="hidden xl:block" stacked />}
        </TableCell>
        <TableCell className="font-mono text-[11px] text-slate-300">{order.trackingCode || "—"}</TableCell>
        <TableCell className="text-right">
          {open ? (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-500" />
          )}
        </TableCell>
      </TableRow>
      {rowNotes && (
        <TableRow className="cursor-pointer sm:hidden" onClick={onToggle}>
          <TableCell colSpan={8} className="pb-3 pt-0">
            <div className="-mt-1 max-w-[calc(100vw-81px)]">{rowNotes}</div>
          </TableCell>
        </TableRow>
      )}
      {open && (
        <TableRow
          className="bg-raised/30 hover:bg-raised/30 [&>td>*:not(.fixed)]:max-w-[calc(var(--box-w,100vw)_-_2rem)]"
          onClickCapture={(e) => {
            if (e.currentTarget.contains(e.target as Node)) {
              setFromPost(postBlock.current?.contains(e.target as Node) ?? false);
            }
          }}
        >
          <TableCell colSpan={8} className="p-4">
            {stockWait && (
              <div
                className={cn(
                  "mb-4 rounded-[10px] border-2 border-rose-500 bg-rose-950/40 px-3 py-2 text-sm font-semibold text-fg",
                  PHONE_WIDTH,
                )}
              >
                O dinheiro entrou, mas o estoque não baixou ({stockWaitLine(stockWait)}). {STOCK_WAIT_RULE}
              </div>
            )}
            {doublePaid && (
              <div
                className={cn(
                  "mb-4 rounded-[10px] border-2 border-rose-500 bg-rose-950/40 px-3 py-2 text-sm font-semibold text-fg",
                  PHONE_WIDTH,
                )}
              >
                {doublePaid}
              </div>
            )}
            {confirming && (
              <div
                className={cn(
                  "mb-4 rounded-[10px] border-2 border-amber-400 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-300",
                  PHONE_WIDTH,
                )}
              >
                {CARD_BOX}
              </div>
            )}
            {replaced &&
              (replaced.qr ? (
                <div
                  className={cn(
                    "mb-4 rounded-[10px] border-2 border-amber-400 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-300",
                    PHONE_WIDTH,
                  )}
                >
                  {replaced.box}
                </div>
              ) : (
                <p className={cn("mb-4 text-sm text-slate-400", PHONE_WIDTH)}>{replaced.box}</p>
              ))}
            {untold && (
              <div
                className={cn(
                  "mb-4 rounded-[10px] border-2 border-amber-400 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-300",
                  VISIBLE_WIDTH,
                )}
              >
                <div className="flex flex-col items-start gap-x-4 gap-y-2 pb-1 sm:flex-row sm:items-center sm:justify-between sm:pb-0">
                  <p>{untold}</p>
                  <Button
                    ref={toldButton}
                    variant="outline"
                    size="sm"
                    className="shrink-0 max-md:h-11"
                    disabled={busy}
                    onClick={() => sendTold("tell")}
                  >
                    {busy && wrote === "tell" ? "Salvando…" : "Já avisei o cliente"}
                  </Button>
                </div>
                {wrote === "tell" && <WriteError className="mt-2 font-normal">{failed}</WriteError>}
              </div>
            )}
            {told && (
              <div className={cn("mb-4 text-sm text-slate-400", PHONE_WIDTH)}>
                <div className="flex flex-wrap items-center gap-x-3">
                  <p role="status">{told}</p>
                  <button
                    ref={toldButton}
                    type="button"
                    disabled={busy}
                    onClick={() => sendTold("untell")}
                    className="flex min-h-11 min-w-[74px] items-center text-xs font-bold text-brand-label underline underline-offset-4 disabled:opacity-50 sm:min-h-8"
                  >
                    {busy && wrote === "untell" ? "Desfazendo…" : "Desfazer"}
                  </button>
                </div>
                {wrote === "untell" && <WriteError>{failed}</WriteError>}
              </div>
            )}
            {repeat && (
              <div
                className={cn(
                  "mb-4 rounded-[10px] border-2 border-amber-400 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-300",
                  PHONE_WIDTH,
                )}
              >
                {repeatLabel(repeat)}. Confirme antes de {pickup ? "entregar" : "enviar"}.
              </div>
            )}
            {stranded && (
              <div
                className={cn(
                  "mb-4 rounded-[10px] border-2 border-rose-500 bg-rose-950/40 px-3 py-2 text-sm font-semibold text-fg",
                  PHONE_WIDTH,
                )}
              >
                {stranded}
              </div>
            )}
            {box && (
              <div
                className={cn(
                  "mb-4 rounded-[10px] border-2 border-amber-400 bg-amber-500/10 px-3 py-2 text-sm font-semibold text-amber-300",
                  PHONE_WIDTH,
                )}
              >
                {box}
              </div>
            )}
            {riders.map((r) => (
              <div
                key={r.id}
                className={cn(
                  "mb-4 rounded-[10px] border-2 px-3 py-2",
                  r.status === "pending" ? "border-dashed border-slate-500" : "border-amber-400 bg-amber-500/10",
                  PHONE_WIDTH,
                )}
              >
                <div className={cn("text-sm font-semibold", r.status === "pending" ? "text-slate-400" : "text-amber-300")}>
                  Vai junto: {riderLabel(r)}
                </div>
                <ul className="mt-1 space-y-0.5 text-sm text-slate-200">
                  {r.lines.filter((l) => boxOf(l).count > 0).map((l) => (
                    <li key={l.sku}>
                      {boxOf(l).text} {l.name}
                      {l.meta && <span className="text-xs text-slate-400"> · {l.meta}</span>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="grid gap-4 xl:grid-cols-3">
              <section className="space-y-2 xl:col-span-2">
                <SectionTitle>{itemsTitle(order)}</SectionTitle>
                <div className="sticker sticker-sm overflow-x-auto rounded-[10px] bg-panel">
                  <table className="w-full text-sm">
                    <tbody>
                      {order.lines.map((l) => {
                        const { box: kept, unitBRL, gone: left } = rowsOf(l);
                        return (
                          <Fragment key={l.sku}>
                            {kept && (
                              <tr className="border-b-2 border-outline/15 last:border-0">
                                <td className="w-16 px-3 py-1">
                                  <LineArt src={l.imageURL} alt={l.name} onOpen={() => setViewing(l.imageURL ?? null)} />
                                </td>
                                <td
                                  className={cn(
                                    "w-12 whitespace-nowrap px-3 py-2 tabular-nums",
                                    kept.text === "1×" ? "text-slate-400" : "text-base font-bold text-slate-100",
                                  )}
                                >
                                  {kept.text}
                                </td>
                                <td className="px-3 py-2">
                                  <div className="max-w-[190px] font-display text-base font-bold text-slate-100 sm:max-w-none">
                                    {l.name}
                                  </div>
                                  {l.meta && <div className="text-xs text-slate-500">{l.meta}</div>}
                                  {kept.note && <div className="text-xs font-bold text-amber-300">{kept.note}</div>}
                                  {l.shipsFrom && (
                                    <div className="text-xs font-bold text-amber-300">
                                      Pré-venda · não enviar antes de {shipsFromLabel(l.shipsFrom)}
                                    </div>
                                  )}
                                </td>
                                <td className="px-3 py-2 text-right tabular-nums text-slate-400">
                                  {unitBRL !== null && brl2(unitBRL)}
                                </td>
                                <td className="px-3 py-2 text-right font-semibold tabular-nums text-slate-200">
                                  {brl2(kept.totalBRL)}
                                </td>
                              </tr>
                            )}
                            {left.map(({ back, text, totalBRL }) => {
                              const state = goneText(order, back);
                              return (
                                <tr key={back.id} className="border-b-2 border-outline/15 bg-raised/40 text-slate-400 last:border-0">
                                  <td className="w-16 px-3 py-2">
                                    <Undo2 className="mx-auto h-4 w-4" aria-hidden />
                                  </td>
                                  <td className="w-12 whitespace-nowrap px-3 py-2 tabular-nums">{text}</td>
                                  <td className="px-3 py-2">
                                    <div className="max-w-[190px] sm:max-w-none">{l.name}</div>
                                    <div className={cn("text-xs font-bold", state.alert ? "text-amber-300" : "text-slate-300")}>
                                      {state.text}
                                    </div>
                                    {canUndo(order, back) && (
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={(e) => {
                                          opener.current = e.currentTarget;
                                          setReturning({ about: "undo", order, line: l, id: back.id, units: back.units, refused: null });
                                        }}
                                        className="flex min-h-11 min-w-[74px] items-center text-xs font-bold text-brand-label underline underline-offset-4 disabled:opacity-50 sm:min-h-8"
                                      >
                                        Desfazer
                                      </button>
                                    )}
                                  </td>
                                  <td className="px-3 py-2 text-right tabular-nums">{unitBRL !== null && brl2(unitBRL)}</td>
                                  <td className="px-3 py-2 text-right tabular-nums">{brl2(totalBRL)}</td>
                                </tr>
                              );
                            })}
                          </Fragment>
                        );
                      })}
                      <tr className="bg-raised/60">
                        <td colSpan={4} className="px-3 py-2 text-right text-[11px] text-slate-500">
                          itens {brl2(order.totals.itemsBRL)} + frete {brl2(order.totals.shippingBRL)}
                          {order.totals.discountBRL ? ` − cupom ${brl2(order.totals.discountBRL)}` : ""}
                        </td>
                        <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-100">
                          {brl2(order.totals.totalBRL)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                {post && (
                  <div
                    ref={postBlock}
                    className={cn(
                      "space-y-2 rounded-[10px] border-2 bg-panel p-3",
                      deadline?.late && !shipped ? "border-amber-400" : "border-outline/30",
                      PHONE_WIDTH,
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <h3 className="text-sm font-semibold text-slate-100">{post}</h3>
                      {deadline?.late && !shipped && <Badge variant="amber">Atrasado</Badge>}
                      {waiting && <span className="text-[11px] font-semibold text-amber-300">{waiting}</span>}
                    </div>
                    {deadline?.promised && !shipped && <p className="text-[11px] text-slate-400">{deadline.promised}</p>}
                    {pickup ? (
                      (canShip || order.status === "shipped") && (
                        <Button
                          variant="primary"
                          size="sm"
                          className="max-md:h-11"
                          disabled={busy}
                          onClick={() => ask({ status: "delivered" })}
                        >
                          <PackageCheck className="h-4 w-4" /> Marcar retirado
                        </Button>
                      )
                    ) : (
                      <div className="flex items-end gap-2 max-sm:flex-wrap">
                        <Field label="Rastreio" className="min-w-0 flex-1 sm:flex-none max-sm:basis-full">
                          <Input
                            ref={trackingField}
                            value={tracking}
                            onChange={(e) => setDraft({ ...draft, trackingCode: e.target.value })}
                            placeholder="AA123456789BR"
                            {...trackingInputProps}
                            disabled={busy}
                          />
                        </Field>
                        <Button
                          variant="primary"
                          size="sm"
                          className="shrink-0 max-md:h-11 max-sm:w-full justify-center"
                          disabled={busy}
                          onClick={() =>
                            ask(shipped ? { trackingCode: cleanTracking(tracking) } : { status: "shipped", trackingCode: cleanTracking(tracking) })
                          }
                        >
                          <Truck className="h-4 w-4" /> {shipped ? "Atualizar rastreio" : "Marcar enviado"}
                        </Button>
                      </div>
                    )}
                    {notified && <p className="text-[11px] text-slate-400">{notified}</p>}
                    {codeWarning && <p className="text-[11px] text-slate-300">{codeWarning}</p>}
                    {fromPost && <WriteError>{failed}</WriteError>}
                    {fromPost && halted && (
                      <div role="alert" className="rounded-[10px] border-2 border-rose-500 bg-rose-950/40 px-3 py-2 text-sm font-semibold text-fg">
                        {halted}
                      </div>
                    )}
                  </div>
                )}
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-500 sm:grid-cols-4">
                  <Stamp label="Criado" value={order.createdAt} />
                  <Stamp label="Pago" value={order.paidAt} />
                  <Stamp label="Enviado" value={order.shippedAt} />
                  <Stamp label="Entregue" value={order.deliveredAt} />
                  <Stamp label="Estoque devolvido" value={order.stockReturnedAt ?? ""} />
                  {order.status === "pending" && !stockWait && <Stamp label="Expira" value={order.expiresAt} />}
                </dl>
              </section>

              <section className="space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <SectionTitle>Endereço</SectionTitle>
                    <Button variant="outline" size="sm" onClick={() => copy(addressLabel(order))}>
                      <Copy className="h-3 w-3" /> {copied ? "Copiado" : "Copiar endereço"}
                    </Button>
                  </div>
                  {recipientOf(order) && (
                    <p className="text-[11px] font-medium text-amber-300">
                      Outra pessoa recebe. Quem comprou está em Contato.
                    </p>
                  )}
                  {refused ? (
                    <CopyByHand text={refused} className="ml-auto max-w-[320px]" />
                  ) : (
                    <p className="whitespace-pre-line text-sm text-slate-200">{addressLabel(order)}</p>
                  )}
                  {packages.length > 0 && (
                    <div className="text-[11px]">
                      <span className="font-semibold text-slate-500">Etiqueta</span>
                      {packages.map((line, i) => (
                        <p key={i} className="tabular-nums text-slate-200">
                          {line}
                        </p>
                      ))}
                      {declared && (
                        <div className="mt-1 flex max-w-[320px] items-center justify-between gap-2 xl:max-w-none">
                          <p className="tabular-nums text-slate-200">{declared}</p>
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label="Copiar valor declarado"
                            onClick={() => declaredCopy.copy(declaredValue(order))}
                          >
                            <Copy className="h-3 w-3" /> {declaredCopy.copied ? "Copiado" : "Copiar valor"}
                          </Button>
                        </div>
                      )}
                      {declaredCopy.refused && <CopyByHand text={declaredCopy.refused} className="mt-2 max-w-[320px]" />}
                    </div>
                  )}
                </div>
                <div className="space-y-1">
                  <SectionTitle>Contato</SectionTitle>
                  {recipientOf(order) && <div className="text-sm font-medium text-slate-100">{order.buyer.name}</div>}
                  <div className="text-sm text-slate-200">
                    <a href={`mailto:${order.buyer.email}`} className="hover:underline">
                      {order.buyer.email}
                    </a>
                  </div>
                  <div className="text-sm">
                    <a
                      href={whatsapp}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-emerald-300 hover:underline"
                    >
                      {phoneLabel(order.buyer.phone)} <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <div className="text-[11px] text-slate-500">CPF {cpfLabel(order.buyer.cpf)}</div>
                </div>
                <div className="space-y-1">
                  <SectionTitle>Mercado Pago</SectionTitle>
                  <div className="text-sm text-slate-200">
                    {order.mp.paymentID ? (
                      <a
                        href="https://www.mercadopago.com.br/activities"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-mono hover:underline"
                      >
                        {order.mp.paymentID} <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-slate-500">sem pagamento</span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {[order.paymentMethod ? paymentLabels[order.paymentMethod] : "", order.mp.method, mpStatusLabel(order.mp.status)]
                      .filter(Boolean)
                      .join(" · ") || "—"}
                  </div>
                  {money && (
                    <p className={cn("text-[11px] font-medium", PHONE_WIDTH, money.returned ? "text-emerald-300" : "text-amber-300")}>
                      {money.text}
                    </p>
                  )}
                  {partial && <p className={cn("text-[11px] font-medium text-amber-300", PHONE_WIDTH)}>{partial}</p>}
                  {extra.map((p) => (
                    <div
                      key={p.paymentID}
                      className={cn("space-y-2 rounded-[10px] border-2 border-rose-500 bg-rose-950/40 p-3", PHONE_WIDTH)}
                    >
                      <div className="text-sm font-semibold text-fg">
                        Pagamento a mais: {p.amount === null ? "valor não registrado" : brl2(p.amount)}, nº {p.paymentID}
                      </div>
                      <p className="text-[11px] text-rose-200">
                        Devolva o {p.paymentID} no Mercado Pago.
                        {order.mp.paymentID && fulfilled.includes(order.status)
                          ? ` Não devolva o ${order.mp.paymentID}: ele é o do pedido, e devolver muda o pedido para “Reembolsado”.`
                          : ""}
                      </p>
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => setSettling(p)}>
                        Já resolvi
                      </Button>
                    </div>
                  ))}
                </div>
                <div className="space-y-1">
                  <SectionTitle>Origem da visita</SectionTitle>
                  <div className="break-words text-sm text-slate-200">{originSummary(order)}</div>
                  {(originRows(order).length > 0 || order.origin?.landedAt) && (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[11px]">
                      {originRows(order).map((r) => (
                        <Fragment key={r.label}>
                          <dt className="text-slate-500">{r.label}</dt>
                          <dd className="break-all text-slate-300">{r.value}</dd>
                        </Fragment>
                      ))}
                      {order.origin?.landedAt && hasTime(order.origin.landedAt) && (
                        <>
                          <dt className="text-slate-500">Chegou ao site</dt>
                          <dd className="tabular-nums text-slate-300">{fullStamp(order.origin.landedAt)}</dd>
                        </>
                      )}
                    </dl>
                  )}
                </div>
              </section>
            </div>

            <div className={cn("mt-4 flex flex-wrap items-end gap-2 border-t-2 border-outline/20 pt-4", PHONE_WIDTH)}>
              {targets.length > 0 && (
                <>
                  <Field label="Status">
                    <div className="w-52">
                      <Select
                        value={target}
                        disabled={busy}
                        onChange={(e) => {
                          if (isStatus(e.target.value)) {
                            setTarget(e.target.value);
                          }
                        }}
                      >
                        {[order.status, ...targets].map((s) => (
                          <option key={s} value={s}>
                            {s === order.status ? statusLabel : statusLabels[s]}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </Field>
                  <Button variant="outline" size="sm" disabled={busy || target === order.status} onClick={changeStatus}>
                    Mudar status
                  </Button>
                </>
              )}
              <Field label="Notas">
                <textarea
                  value={notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  rows={notesRows(notes)}
                  disabled={busy}
                  className={cn(
                    "flex min-h-9 w-72 rounded-[8px] border-2 border-outline bg-panel px-3 py-1.5 text-sm text-fg transition-colors placeholder:text-slate-500 disabled:cursor-not-allowed disabled:opacity-50 sm:w-64",
                    PHONE_WIDTH,
                  )}
                />
              </Field>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || notes.trim() === (order.notes ?? "")}
                onClick={() => patch({ notes: notes.trim() })}
              >
                Salvar notas
              </Button>
            </div>
            {takesStock && (
              <p className={cn("mt-2 text-[11px] text-amber-300", PHONE_WIDTH)}>
                Mudar o status dá baixa no estoque do que ainda falta deste pedido; sem estoque suficiente, o status não
                muda.{removed > 0 && " O que foi tirado antes não volta para o pedido."}
              </p>
            )}
            {warning && <p className={cn("mt-2 text-[11px] font-semibold text-amber-300", PHONE_WIDTH)}>{warning}</p>}
            {returnsStock && target !== order.status && (
              <p className={cn("mt-2 text-[11px] text-amber-300", PHONE_WIDTH)}>
                {removed > 0
                  ? "Mudar o status devolve ao estoque o que ainda está no pedido."
                  : unitsOut(order) > 1
                    ? "Mudar o status devolve ao estoque todos os itens já baixados deste pedido, e não só um."
                    : "Mudar o status devolve ao estoque os itens já baixados deste pedido."}
              </p>
            )}
            {keepsStock && (
              <p className={cn("mt-2 text-[11px] text-amber-300", PHONE_WIDTH)}>
                O pedido já foi enviado: mudar o status não devolve os itens ao estoque.
              </p>
            )}
            {button && (
              <div className={cn("mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5", PHONE_WIDTH)}>
                <Button
                  variant="outline"
                  className="h-11 sm:h-9"
                  disabled={busy}
                  onClick={(e) => {
                    opener.current = e.currentTarget;
                    setReturning({ about: button.whole ? "whole" : "items", order, refused: null });
                  }}
                >
                  <PackageCheck /> {button.label}
                </Button>
                <span className="text-[11px] text-slate-400">{button.help}</span>
              </div>
            )}
            {returned && (
              <div
                ref={returnedNote}
                role="status"
                className={cn("mt-3 scroll-mb-4 rounded-[10px] border-2 border-emerald-500 bg-emerald-500/10 px-3 py-2 text-sm font-semibold", PHONE_WIDTH)}
              >
                <p className="text-emerald-300">{returned.text}</p>
                {returned.remind && <p className="mt-1 text-amber-300">{returned.remind}</p>}
              </div>
            )}
            <WriteError className={cn("mt-2", PHONE_WIDTH)}>{wrote || fromPost ? null : failed}</WriteError>
            {halted && !fromPost && (
              <div
                role="alert"
                className={cn(
                  "mt-3 rounded-[10px] border-2 border-rose-500 bg-rose-950/40 px-3 py-2 text-sm font-semibold text-fg",
                  PHONE_WIDTH,
                )}
              >
                {halted}
              </div>
            )}
            {returning?.about === "items" && (
              <ReturnDialog
                key={`${returning.order.updatedAt} ${unitsOut(returning.order)}`}
                order={returning.order}
                busy={busy}
                refused={returning.refused}
                onSend={sendChosen}
                onReload={reloadReturn}
                onCancel={closeReturn}
              />
            )}
            {returning?.about === "whole" && (
              <ConfirmDialog
                title={returning.refused ? "Não deu para devolver" : wholeQuestion(returning.order)}
                confirm={returning.refused ? undefined : "Devolver ao estoque"}
                onCancel={closeReturn}
                onConfirm={() => sendChosen(null, unitsOut(returning.order))}
              >
                <p>{returning.refused ?? wholeAdvice}</p>
                {!returning.refused &&
                  returning.order.lines.map((l) => {
                    const resale = resaleNote(l, outOf(l), brl2);
                    return resale && <p key={l.sku} className="text-amber-300">{resale}</p>;
                  })}
                {!returning.refused && stockOnly(order) && <p className="text-amber-300">{stockOnly(order)}</p>}
              </ConfirmDialog>
            )}
            {returning?.about === "undo" && (
              <ConfirmDialog
                title={returning.refused ? "Não deu para desfazer" : undoQuestion(returning.order, returning.line, returning.units).title}
                confirm={returning.refused ? undefined : undoQuestion(returning.order, returning.line, returning.units).confirm}
                onCancel={closeReturn}
                onConfirm={() =>
                  sendReturn(
                    () => undoOrderReturn(order.id, returning.id),
                    () => ({ text: undoDone(returning.line, returning.units), remind: null }),
                  )
                }
              >
                <p>{returning.refused ?? undoQuestion(returning.order, returning.line, returning.units).text}</p>
              </ConfirmDialog>
            )}
            {question?.about === "tracking" && (
              <ConfirmDialog
                title={question.doubt.title}
                confirm={question.doubt.confirm}
                cancel={question.doubt.fix ? "Corrigir" : "Cancelar"}
                stayFirst={question.doubt.fix}
                onCancel={backToTracking}
                onConfirm={() => askRiders(question.sent)}
              >
                {question.doubt.reasons.map((reason) => (
                  <p key={reason}>{reason}</p>
                ))}
              </ConfirmDialog>
            )}
            {question?.about === "riders" && (
              <ConfirmDialog
                title={togetherTitle(question.riders.map((r) => r.number), shipped)}
                confirm={question.riders.length === 1 ? "Marcar os dois" : `Marcar os ${question.riders.length + 1}`}
                other={{
                  label: `Só o #${order.number}`,
                  onClick: () => {
                    setQuestion(null);
                    patch(question.sent);
                  },
                }}
                onCancel={dropQuestion}
                onConfirm={() => {
                  setQuestion(null);
                  patchTogether(question.sent, question.status, question.riders);
                }}
              >
                {question.riders.map((r) => (
                  <p key={r.id}>
                    {riderLabel(r)}:{" "}
                    {r.lines
                      .filter((l) => boxOf(l).count > 0)
                      .map((l) => `${boxOf(l).text} ${l.name}`)
                      .join(", ")}
                  </p>
                ))}
              </ConfirmDialog>
            )}
            {settling && (
              <ConfirmDialog
                title={`O pagamento ${settling.paymentID} está resolvido?`}
                confirm="Está resolvido"
                cancel="Ainda não"
                onCancel={keepAlert}
                onConfirm={() => {
                  setSettling(null);
                  settle(settling.paymentID);
                }}
              >
                <p>O aviso sai e fica escrito nas notas do pedido. Isto não devolve dinheiro nem muda o pedido.</p>
              </ConfirmDialog>
            )}
            {viewing && <ArtViewer src={viewing} onClose={() => setViewing(null)} />}
          </TableCell>
        </TableRow>
      )}
    </>
  );
}

// BoxNote é o aviso de envio em conjunto na linha do pedido. Quebra a linha quando falta
// espaço, para a tabela não passar da largura da tela.
function BoxNote({ className, children }: { className: string; children: ReactNode }) {
  return <div className={cn("mt-1 text-[11px] font-semibold leading-tight", className)}>{children}</div>;
}

function LineArt({ src, alt, onOpen }: { src?: string; alt: string; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return (
      <div
        className="relative flex h-14 w-10 flex-col items-center justify-center overflow-hidden rounded-[8px] border-2 border-outline/40 bg-panel"
        aria-hidden
      >
        <div className="art-stripes-45 pointer-events-none absolute inset-0 opacity-70" />
        <ImageOff className="relative h-5 w-5 text-brand-label/60" />
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
      className="sticker sticker-sm block overflow-hidden rounded-[8px] bg-panel transition-transform hover:-translate-y-0.5"
      aria-label={`Ver ${alt} em tamanho grande`}
    >
      <img
        src={src}
        alt={alt}
        width={40}
        height={56}
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-14 w-10 object-cover"
      />
    </button>
  );
}

function ArtViewer({ src, onClose }: { src: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Fechar"
        className="absolute right-5 top-5 rounded-full border-2 border-outline bg-panel p-2 text-slate-200"
      >
        <X className="h-5 w-5" />
      </button>
      <img
        src={src}
        alt=""
        onClick={(e) => e.stopPropagation()}
        className="sticker max-h-[90vh] max-w-[92vw] rounded-[12px] bg-panel object-contain"
      />
    </div>
  );
}

function Stamp({ label, value }: { label: string; value: string }) {
  if (!hasTime(value)) {
    return null;
  }
  return (
    <div>
      <dt className="font-pixel text-[8px] uppercase text-brand-label">{label}</dt>
      <dd className="tabular-nums text-slate-400">{fullStamp(value)}</dd>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="font-pixel text-[8px] uppercase text-brand-label">{children}</h3>;
}

function Field({ label, className, children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <label className={cn("flex flex-col gap-1", className)}>
      <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}
