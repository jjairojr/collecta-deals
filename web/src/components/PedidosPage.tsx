import { Component, Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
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
import { isNewOrder, type OrderAlerts } from "../orderAlerts";
import { addressLabel, isPickup, paidWaitLine, phoneLabel, pickupWait, recipientOf, serviceLabel } from "../orderAddress";
import { originRows, originSummary } from "../orderOrigin";
import { afterWrite, emptyDraft, hasUnsaved, shown } from "../orderDraft";
import {
  HalfwayError,
  cleanTracking,
  goesIn,
  leftBehind,
  riderLabel,
  ridersOf,
  ridersToMark,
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
import {
  leaves,
  markTogether,
  marksOut,
  oldestPaidFirst,
  packing,
  paidWait,
  preorderQuestion,
  togetherQuestion,
  waitNote,
  type Leaving,
  type StopQuestion,
  type TogetherQuestion,
} from "../orderPosting";
import { repeatLabel, repeatOf, repeatQuestion } from "../repeatPurchase";
import { cn } from "../lib/utils";
import { useCopy } from "../useCopy";
import { useWrite } from "../useWrite";
import { useOrderFollowUps } from "./ConversasPage";
import CopyByHand from "./CopyByHand";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import { ExtraPaymentAlert, MispaidAlert, NoStockAlert, StockWaitAlert } from "./OrderAlert";
import MarkedNote from "./MarkedNote";
import PostBox from "./PostBox";
import ReturnDialog from "./ReturnDialog";
import TokenCard from "./TokenCard";
import WriteError from "./WriteError";
import { Kpi, missingOf } from "./ui/kpi";
import { Badge, type BadgeProps } from "./ui/badge";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/confirm";
import { Select } from "./ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";
import { ToggleGroup } from "./ui/toggle-group";

type Filter = "all" | "paid" | "shipped" | "delivered" | "pending" | "problems" | "closed";

const filterStatuses: Record<Filter, OrderStatus[]> = {
  all: ["pending", "paid", "failed", "expired", "cancelled", "oversold", "shipped", "delivered", "refunded"],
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
};

const fulfilled: OrderStatus[] = ["paid", "shipped", "delivered"];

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

export default function PedidosPage({ alerts }: { alerts: OrderAlerts }) {
  // A lista é a mesma do número do menu e se renova sozinha.
  const { orders, loaded, failure, since, refresh, replace: replaceOrder, markSeen } = alerts;
  const [refreshing, setRefreshing] = useState(false);
  const [showToken, setShowToken] = useState(false);
  const [picked, setPicked] = useState<Filter | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  // Quem acabou de ser marcado, com quem foi na mesma caixa: o servidor já confirmou.
  const [marked, setMarked] = useState<string[]>([]);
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
    };
    let revenue = 0;
    for (const o of orders) {
      byStatus[o.status] += 1;
      if (fulfilled.includes(o.status)) {
        revenue += o.totals.totalBRL;
      }
    }
    return { byStatus, revenue };
  }, [orders]);

  const filter: Filter = picked ?? (counts.byStatus.paid > 0 ? "paid" : "all");

  const { followUps, followUpsError, reloadFollowUps } = useOrderFollowUps(counts.byStatus.paid > 0);

  // O pedido aberto fica na tela mesmo quando outra pessoa muda o status dele.
  const visible = useMemo(() => {
    const list = orders.filter((o) => inFilter(o, filter) || o.id === open);
    return filter === "paid" ? oldestPaidFirst(list) : list;
  }, [orders, filter, open]);

  const pick = (next: Filter) => {
    setPicked(next);
    setMarked([]);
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

  // O pedido marcado está noutra aba, talvez longe do começo: leva a tela e o foco até ele.
  const goToOpen = useRef(false);
  const openMarked = (o: Order) => {
    if (!inFilter(o, filter)) {
      setPicked(o.status === "delivered" ? "delivered" : "shipped");
    }
    goToOpen.current = true;
    setOpen(o.id);
    setMarked([]);
  };
  useEffect(() => {
    if (goToOpen.current) {
      goToOpen.current = false;
      openRow.current?.focus({ preventScroll: true });
      openRow.current?.scrollIntoView({ block: "start" });
    }
  }, [open, marked]);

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
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setShowToken((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-sky-300 hover:text-sky-200"
          >
            <KeyRound className="h-3 w-3" /> trocar token
          </button>
          <Button variant="outline" size="sm" onClick={load} disabled={refreshing}>
            <RefreshCw className={refreshing ? "animate-spin" : ""} /> Atualizar
          </Button>
        </div>
      </div>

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
          value={brl2(counts.revenue)}
          missing={missing}
          sub="pagos, enviados e entregues, com frete"
        />
        <Kpi
          icon={<Clock className="h-5 w-5" />}
          label="Pendentes"
          value={String(counts.byStatus.pending - stockWait.length)}
          missing={missing}
          sub="aguardando pagamento"
        />
      </div>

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

      <MarkedNote ids={marked} orders={orders} onOpen={openMarked} />

      {unauthorized && !loaded ? (
        <EmptyState hint="informe o token acima">Os pedidos pedem o token de administrador.</EmptyState>
      ) : missing ? (
        missing === "loading" && <EmptyState>Carregando pedidos…</EmptyState>
      ) : orders.length === 0 ? (
        <EmptyState>Nenhum pedido pelo site ainda.</EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState hint="troque o filtro">Nenhum pedido em “{filterLabels[filter]}”.</EmptyState>
      ) : (
        <KeepInPlace anchor={openRow} openID={open} orders={orders} marked={marked}>
          <Table className="min-w-[900px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>Nº</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Comprador</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Frete</TableHead>
                <TableHead>{filter === "paid" ? "Itens" : "Rastreio"}</TableHead>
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
                  fresh={isNewOrder(o, since)}
                  wait={filter === "paid" ? paidWait(o, new Date()) : null}
                  toPack={filter === "paid"}
                  followUp={o.status === "paid" ? followUps[o.id] : undefined}
                  open={open === o.id}
                  onToggle={() => {
                    setOpen(open === o.id ? null : o.id);
                    if (open !== o.id && marked.includes(o.id)) {
                      setMarked([]);
                    }
                  }}
                  onChanged={replace}
                  onMarked={setMarked}
                  onReread={refresh}
                />
              ))}
            </TableBody>
          </Table>
        </KeepInPlace>
      )}
    </div>
  );
}

interface KeepInPlaceProps {
  anchor: RefObject<HTMLElement | null>;
  openID: string | null;
  orders: Order[];
  marked: string[];
  children: ReactNode;
}

// KeepInPlace segura o pedido aberto na mesma altura da tela quando uma linha nova, ou o aviso
// de pedido marcado, entra ou sai acima dele. O Safari não faz isso sozinho; nos outros, overflow-anchor evita contar duas vezes.
class KeepInPlace extends Component<KeepInPlaceProps> {
  getSnapshotBeforeUpdate(): number | null {
    return this.props.anchor.current?.getBoundingClientRect().top ?? null;
  }

  componentDidUpdate(prev: KeepInPlaceProps, _: unknown, before: number | null) {
    const now = this.props.anchor.current?.getBoundingClientRect().top;
    const changed = prev.orders !== this.props.orders || prev.marked !== this.props.marked;
    if (before !== null && now !== undefined && changed && prev.openID === this.props.openID) {
      window.scrollBy({ top: now - before, behavior: "instant" });
    }
  }

  render() {
    return (
      <div className="sticker sticker-sm overflow-x-auto rounded-[12px] bg-panel [overflow-anchor:none]">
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

type Step = { about: "stop"; ask: StopQuestion } | { about: "together"; ask: TogetherQuestion<Order> };

type Question =
  | { about: "tracking"; mark: Mark; doubt: TrackingDoubt }
  // left são as perguntas que ainda faltam, e riders, quem já se sabe que vai junto.
  | { about: "leaving"; mark: Mark; status: Leaving; step: Step; left: Step[]; riders: Order[] };

// Onde a pessoa tocou para gravar: o erro aparece ali.
type Place = "post" | "foot" | "tell" | "untell";

interface Mark {
  sent: OrderPatch;
  from: Place;
}

// Os avisos do pedido aberto cabem na largura do celular, sem arrastar a tabela.
const PHONE_WIDTH = "max-w-[calc(100vw-81px)] sm:max-w-none";
// Com botão à direita, a caixa também para na parte visível da tabela até ela caber inteira. A partir de 1024 px desconta o menu lateral.
const VISIBLE_WIDTH =
  "max-w-[calc(100vw-81px)] sm:max-w-[calc(100vw-100px)] lg:max-w-[calc(100vw-372px)] xl:max-w-none";

function OrderRow({
  rowRef,
  order,
  orders,
  fresh,
  wait,
  toPack,
  followUp,
  open,
  onToggle,
  onChanged,
  onMarked,
  onReread,
}: {
  rowRef?: RefObject<HTMLTableRowElement | null>;
  order: Order;
  orders: Order[];
  fresh: boolean;
  wait: ReturnType<typeof paidWait>;
  // Em "A enviar" a linha diz o que separar, no lugar do rastreio que ainda não existe.
  toPack: boolean;
  followUp?: string;
  open: boolean;
  onToggle: () => void;
  onChanged: (o: Order, unsaved: boolean) => void;
  onMarked: (ids: string[]) => void;
  onReread: () => void;
}) {
  const [draft, setDraft] = useState(emptyDraft);
  const tracking = shown(draft, order, "trackingCode");
  const notes = shown(draft, order, "notes");
  const { busy, failed, write } = useWrite();
  const [halted, setHalted] = useState<string | null>(null);
  const [wrote, setWrote] = useState<Place>("foot");
  const { copied, refused, copy } = useCopy();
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

  // went são os que foram junto e já entraram: o aviso de marcado só cita o que o servidor confirmou.
  const run = (call: () => Promise<Order>, { sent, from }: Mark = { sent: {}, from: "foot" }, went: string[] = []) =>
    write(async () => {
      const marking = marksOut(order, sent.status);
      if (marking) {
        onMarked([]);
      }
      setWrote(from);
      setHalted(null);
      setReturned(null);
      try {
        const updated = await call();
        onChanged(updated, hasUnsaved(afterWrite(draft, sent), updated));
        setDraft((d) => afterWrite(d, sent));
        if (marking) {
          onMarked([updated.id, ...went]);
        }
      } catch (err: unknown) {
        if (went.length > 0) {
          onMarked(went);
        }
        if (isUnauthorized(err)) {
          onReread();
        } else if (err instanceof HalfwayError) {
          setHalted(err.message);
        } else {
          throw err;
        }
      }
    });

  const patch = (mark: Mark) => run(() => updateOrder(order.id, mark.sent), mark);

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

  // Grava depois de perguntar o que precisa, uma pergunta de cada vez: o rastreio, a
  // pré-venda deste pedido, a compra repetida e quem vai junto.
  const ask = (sent: OrderPatch, from: Place = "foot") => {
    const mark = { sent, from };
    const doubt = trackingDoubt(order, sent, orders);
    if (doubt) {
      setQuestion({ about: "tracking", mark, doubt });
    } else {
      askLeaving(mark);
    }
  };

  // Relê os pedidos antes de perguntar: o Pix de quem vai junto pode ter caído agora, e a
  // outra compra igual, saído ou sido cancelada. Se a leitura falhar, vale o que está na tela.
  const askLeaving = async (mark: Mark) => {
    setQuestion(null);
    const { status } = mark.sent;
    if (status !== "shipped" && status !== "delivered") {
      patch(mark);
      return;
    }
    const steps: Step[] = [];
    const read = await write(async () => {
      const list = await listOrders().catch(() => orders);
      const now = new Date();
      const leaving = leaves(order, status);
      const early = leaving ? preorderQuestion(order, status, now) : null;
      if (early) {
        steps.push({ about: "stop", ask: early });
      }
      const twin = leaving ? repeatQuestion(order, status, list) : null;
      if (twin) {
        steps.push({ about: "stop", ask: twin });
      }
      const ready = ridersToMark(order, status, list);
      if (ready.length > 0) {
        steps.push({ about: "together", ask: togetherQuestion(order, ready, status, shipped, now) });
      }
    });
    if (read) {
      next(mark, status, steps, []);
    }
  };

  const next = (mark: Mark, status: Leaving, [step, ...left]: Step[], together: Order[]) => {
    if (step) {
      setQuestion({ about: "leaving", mark, status, step, left, riders: together });
      return;
    }
    setQuestion(null);
    if (together.length > 0) {
      patchTogether(mark, status, together);
    } else {
      patch(mark);
    }
  };

  const patchTogether = (mark: Mark, status: Leaving, together: Order[]) => {
    const went: string[] = [];
    return run(
      () =>
        markTogether(order, mark.sent, status, together, updateOrder, (rider) => {
          onChanged(rider, false);
          went.push(rider.id);
        }),
      mark,
      went,
    );
  };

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
  const targets: OrderStatus[] = stockWait ? ["refunded"] : manualTargets[order.status];
  const statusLabel = stockWait ? STOCK_WAIT_LABEL : statusLabels[order.status];
  const statusBadge = <Badge variant={stockWait ? "rose" : statusVariants[order.status]}>{statusLabel}</Badge>;
  const shipped = order.status === "shipped" || order.status === "delivered";
  const canShip = order.status === "paid";
  const pickup = isPickup(order);
  const waiting = pickupWait(order, new Date());
  const pack = toPack ? packing(order) : null;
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
  const sendTold = (from: "tell" | "untell") => {
    toldTapped.current = true;
    const send = from === "tell" ? markTrackingTold : undoTrackingTold;
    return run(
      () =>
        send(order.id, order.trackingCode ?? "").catch((err: unknown) => {
          throw isUnauthorized(err) ? err : new Error(trackingToldError(err, from === "untell"));
        }),
      { sent: {}, from },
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
  const writeProblem = (
    <>
      <WriteError className={cn("mt-2", PHONE_WIDTH)}>{failed}</WriteError>
      {halted && (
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
      <TableRow ref={rowRef} tabIndex={open ? -1 : undefined} className={cn("cursor-pointer scroll-mt-20", rowNotes && "border-b-0 sm:border-b-2")} onClick={onToggle}>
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
          {wait && (
            <div className={cn("text-xs font-semibold", wait.late ? "text-amber-300" : "text-slate-400")}>{wait.text}</div>
          )}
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
            {pack && <div className="whitespace-nowrap text-xs font-bold text-slate-100 sm:hidden">{pack.phone}</div>}
            {/* No celular a coluna Status fica fora da tela. */}
            {waiting && <div className="whitespace-nowrap text-[10px] font-semibold text-amber-300 sm:hidden">{waiting}</div>}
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
        {pack ? (
          <>
            <TableCell className="whitespace-nowrap">
              <div className="text-sm font-bold text-slate-100">{pack.service}</div>
              {pack.company && <div className="text-[11px] text-slate-400">{pack.company}</div>}
            </TableCell>
            <TableCell className="w-[200px] min-w-[120px]">
              <div className="text-sm font-semibold text-slate-100">{pack.units}</div>
              <div className="line-clamp-2 text-[11px] text-slate-400">{pack.names}</div>
            </TableCell>
          </>
        ) : (
          <>
            <TableCell className="whitespace-nowrap text-[11px] text-slate-400">
              {[order.shipping.company, serviceLabel(order)].filter(Boolean).join(" · ") || "—"}
            </TableCell>
            <TableCell className="font-mono text-[11px] text-slate-300">{order.trackingCode || "—"}</TableCell>
          </>
        )}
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
        <TableRow className="bg-raised/30 hover:bg-raised/30">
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
            <div className={cn("grid grid-cols-1 gap-4 lg:grid-cols-3", PHONE_WIDTH)}>
              <section className="min-w-0 space-y-2 lg:col-span-2">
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
                <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-500 sm:grid-cols-4">
                  <Stamp label="Criado" value={order.createdAt} />
                  <Stamp label="Pago" value={order.paidAt} />
                  <Stamp label="Enviado" value={order.shippedAt} />
                  <Stamp label="Entregue" value={order.deliveredAt} />
                  <Stamp label="Estoque devolvido" value={order.stockReturnedAt ?? ""} />
                  {order.status === "pending" && !stockWait && <Stamp label="Expira" value={order.expiresAt} />}
                </dl>
              </section>

              <section className="min-w-0 space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <SectionTitle>Endereço</SectionTitle>
                    <Button variant="outline" size="sm" className="max-md:h-11" onClick={() => copy(addressLabel(order))}>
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
                </div>
                {!pickup && (
                  <PostBox
                    order={order}
                    tracking={tracking}
                    field={trackingField}
                    busy={busy}
                    onType={(trackingCode) => setDraft({ ...draft, trackingCode })}
                    onSend={(sent) => ask(sent, "post")}
                  >
                    {wrote === "post" && writeProblem}
                  </PostBox>
                )}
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
              {pickup && (canShip || order.status === "shipped") && (
                <Button
                  variant="primary"
                  size="sm"
                  className="max-md:h-11"
                  disabled={busy}
                  onClick={() => ask({ status: "delivered" })}
                >
                  <PackageCheck className="h-4 w-4" /> Marcar retirado
                </Button>
              )}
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
                onClick={() => patch({ sent: { notes: notes.trim() }, from: "foot" })}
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
            {wrote === "foot" && writeProblem}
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
                onConfirm={() => askLeaving(question.mark)}
              >
                {question.doubt.reasons.map((reason) => (
                  <p key={reason}>{reason}</p>
                ))}
              </ConfirmDialog>
            )}
            {question?.about === "leaving" && question.step.about === "stop" && (
              <ConfirmDialog
                key={question.step.ask.title}
                title={question.step.ask.title}
                confirm={question.step.ask.go}
                cancel={question.step.ask.stay}
                stayFirst
                onCancel={dropQuestion}
                onConfirm={() => next(question.mark, question.status, question.left, question.riders)}
              >
                {question.step.ask.reasons.map((reason) => (
                  <p key={reason}>{reason}</p>
                ))}
              </ConfirmDialog>
            )}
            {question?.about === "leaving" && question.step.about === "together" && (
              <TogetherDialog
                ask={question.step.ask}
                onCancel={dropQuestion}
                onPick={(together) => next(question.mark, question.status, question.left, together)}
              />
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

// TogetherDialog pergunta quem vai no mesmo pacote. O destaque é marcar todos, menos quando
// um deles espera pré-venda: aí é deixar esse pedido na loja.
function TogetherDialog({
  ask,
  onCancel,
  onPick,
}: {
  ask: TogetherQuestion<Order>;
  onCancel: () => void;
  onPick: (together: Order[]) => void;
}) {
  const all = { label: ask.all, onClick: () => onPick(ask.riders) };
  const only = { label: ask.only, onClick: () => onPick(ask.onlyRiders) };
  const [other, main] = ask.waiting ? [all, only] : [only, all];
  const now = new Date();
  return (
    <ConfirmDialog title={ask.title} confirm={main.label} other={other} onCancel={onCancel} onConfirm={main.onClick}>
      {ask.riders.map((r) => (
        <p key={r.id}>
          {riderLabel(r, waitNote(r, now))}:{" "}
          {r.lines
            .filter((l) => boxOf(l).count > 0)
            .map((l) => `${boxOf(l).text} ${l.name}`)
            .join(", ")}
        </p>
      ))}
    </ConfirmDialog>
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}
