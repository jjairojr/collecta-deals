import { Component, Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import {
  Check,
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
  returnOrderStock,
  undoOrderReturn,
  updateOrder,
  type Order,
  type OrderLine,
  type OrderPatch,
  type OrderStatus,
  type ReturnChoice,
} from "../api";
import { ApiError, isUnauthorized, reasonOf } from "../errors";
import { brl2, fullStamp, hasTime, shipsFromLabel } from "../format";
import { followUpLine } from "../followUpLine";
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
import {
  addressLabel,
  cpfLabel,
  isPickup,
  labelFields,
  type LabelField,
  paidWaitLine,
  phoneLabel,
  pickupWait,
  postedAge,
  quotedLine,
  recipientOf,
  serviceLabel,
} from "../orderAddress";
import { originRows, originSummary } from "../orderOrigin";
import { declaredLabel, declaredValue, packageLines } from "../orderPackage";
import { byPostDeadline, postDeadline, type PostDeadline } from "../postDeadline";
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
import { moneyStatus, moneyWarning, stockOnly } from "../orderRefund";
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
import { cn } from "../lib/utils";
import { useCopy } from "../useCopy";
import { useWrite } from "../useWrite";
import { useOrderFollowUps } from "./ConversasPage";
import CopyByHand from "./CopyByHand";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import { ExtraPaymentAlert, MispaidAlert, NoStockAlert } from "./OrderAlert";
import ReturnDialog from "./ReturnDialog";
import TokenCard from "./TokenCard";
import WriteError from "./WriteError";
import { Kpi, missingOf } from "./ui/kpi";
import { Badge, type BadgeProps } from "./ui/badge";
import { Button } from "./ui/button";
import { ConfirmDialog } from "./ui/confirm";
import { Input } from "./ui/input";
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
// cancelado também: o cliente pagou duas vezes.
function inFilter(o: Order, f: Filter): boolean {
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

function preorderDate(o: Order): string {
  return o.lines.reduce((latest, l) => (l.shipsFrom && l.shipsFrom > latest ? l.shipsFrom : latest), "");
}

const paymentLabels: Record<"pix" | "card", string> = { pix: "Pix", card: "Cartão" };

// O cartão em análise não aparece em inglês na tela.
function mpStatusLabel(status?: string): string {
  return status === "in_process" ? "em análise" : (status ?? "");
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
    const shown = orders.filter((o) => inFilter(o, filter) || o.id === open);
    return filter === "paid" ? byPostDeadline(shown) : shown;
  }, [orders, filter, open]);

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

  const mispaid = useMemo(() => mispaidOrders(orders), [orders]);
  const extra = useMemo(() => extraPayments(orders), [orders]);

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
            label: missing ? filterLabels[f] : `${filterLabels[f]} · ${countOf(f)}`,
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

      {/* No celular os cartões repetem as abas e escondem o 1º pedido: fica só a linha do que falta (G807). */}
      {!missing && <p className="-mt-4 text-xs text-slate-400 md:hidden">{paidWaitLine(orders)}</p>}

      <div className="hidden grid-cols-2 gap-3 md:grid lg:grid-cols-4">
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
          value={String(counts.byStatus.pending)}
          missing={missing}
          sub="aguardando pagamento"
        />
      </div>

      {tokenCard}

      {counts.byStatus.oversold > 0 && filter !== "problems" && (
        <NoStockAlert count={counts.byStatus.oversold} action="Ver quais são" onOpen={() => pick("problems")} />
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

      {unauthorized && !loaded ? (
        <EmptyState hint="informe o token acima">Os pedidos pedem o token de administrador.</EmptyState>
      ) : missing ? (
        missing === "loading" && <EmptyState>Carregando pedidos…</EmptyState>
      ) : orders.length === 0 ? (
        <EmptyState>Nenhum pedido pelo site ainda.</EmptyState>
      ) : visible.length === 0 ? (
        <EmptyState hint="troque o filtro">Nenhum pedido em “{filterLabels[filter]}”.</EmptyState>
      ) : (
        <KeepInPlace anchor={openRow} openID={open} orders={orders}>
          {/* De 1024 a 1279 o cartão tem uns 700 px: a tabela encolhe em vez de rolar de lado.
              A data vai para baixo do número; no celular a rolagem lateral continua como era. */}
          <Table className="min-w-[900px] lg:min-w-0 xl:min-w-[900px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={SNUG}>Nº</TableHead>
                <TableHead className={cn(SNUG, "lg:hidden xl:table-cell")}>Data</TableHead>
                <TableHead className={SNUG}>Comprador</TableHead>
                <TableHead className={SNUG}>Status</TableHead>
                <TableHead className={cn(SNUG, "text-right")}>Total</TableHead>
                <TableHead className={SNUG}>Frete</TableHead>
                <TableHead className={SNUG}>Rastreio</TableHead>
                <TableHead className={cn(SNUG, "w-10")} />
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
                  followUp={o.status === "paid" ? followUps[o.id] : undefined}
                  open={open === o.id}
                  onToggle={() => setOpen((k) => (k === o.id ? null : o.id))}
                  onChanged={replace}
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
  children: ReactNode;
}

// KeepInPlace segura o pedido aberto na mesma altura da tela quando uma linha nova entra
// acima dele. O Safari não faz isso sozinho; nos outros, overflow-anchor evita contar duas vezes.
class KeepInPlace extends Component<KeepInPlaceProps> {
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
      <div className="sticker sticker-sm @container overflow-x-auto rounded-[12px] bg-panel [overflow-anchor:none]">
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

// Os avisos do pedido aberto cabem na largura do celular, sem arrastar a tabela.
const PHONE_WIDTH = "max-w-[calc(100vw-81px)] sm:max-w-none";

// Células da lista mais justas só de 1024 a 1279, onde a tabela precisa caber no cartão.
const SNUG = "lg:px-2 xl:px-4";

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

  const run = (call: () => Promise<Order>, sent: OrderPatch = {}) =>
    write(async () => {
      setHalted(null);
      setReturned(null);
      try {
        const updated = await call();
        onChanged(updated, hasUnsaved(afterWrite(draft, sent), updated));
        setDraft((d) => afterWrite(d, sent));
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

  const targets = targetsOf(order);
  const shipped = order.status === "shipped" || order.status === "delivered";
  const canShip = order.status === "paid";
  const pickup = isPickup(order);
  // G841: o pacote da etiqueta. Lote 273: e o valor a declarar, até R$ 111,80.
  const packages = packageLines(order.packages);
  const declared = declaredLabel(order);
  const waiting = pickupWait(order, new Date());
  const deadline = postDeadline(order, new Date());
  const posted = postedAge(order, new Date());
  const quoted = quotedLine(order);
  const hold = followUpLine(followUp);
  const label = labelFields(order);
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
  const [settling, setSettling] = useState<ExtraPayment | null>(null);
  const keepAlert = useCallback(() => setSettling(null), []);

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
      {posted && (
        <div
          className={cn(
            "mt-1 whitespace-nowrap text-[10px] font-semibold",
            posted.late ? "text-amber-300" : "text-slate-400",
          )}
        >
          {posted.text}
        </div>
      )}
      {confirming && <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-amber-300">{CARD_LINE}</div>}
      {replaced?.qr && <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-amber-300">{replaced.line}</div>}
      {replaced && !replaced.qr && replaced.line && (
        <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-slate-400">{replaced.line}</div>
      )}
      {supersededLine && <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-slate-400">{supersededLine}</div>}
      {doublePaid && (
        <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-rose-300">{PAID_AFTER_CANCEL_LINE}</div>
      )}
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
        <TableCell className={cn(SNUG, "whitespace-nowrap font-semibold tabular-nums text-slate-100")}>
          {/* A coluna guarda o lugar do selo: pedido novo não empurra as outras. */}
          <div className="sm:min-w-[88px] lg:min-w-0 xl:min-w-[88px]">
            #{order.number}
            {fresh && (
              <Badge variant="rose" className="mt-1 flex w-fit sm:ml-2 sm:mt-0 sm:inline-flex lg:ml-0 lg:mt-1 lg:flex xl:ml-2 xl:mt-0 xl:inline-flex">
                Novo
              </Badge>
            )}
            <div className="mt-1 hidden text-[10px] font-normal text-slate-400 lg:block xl:hidden">{fullStamp(order.createdAt)}</div>
          </div>
        </TableCell>
        <TableCell className={cn(SNUG, "whitespace-nowrap tabular-nums text-slate-400 lg:hidden xl:table-cell")}>
          {fullStamp(order.createdAt)}
        </TableCell>
        <TableCell className={SNUG}>
          {/* Nome comprido corta com reticências em vez de esticar a tabela; inteiro no pedido aberto. */}
          <div className="min-w-0 lg:max-w-[160px] xl:max-w-[240px]">
            <div className="truncate font-medium text-slate-100">{order.buyer.name}</div>
            {recipientOf(order) && (
              <div className="truncate text-[10px] font-medium text-amber-300">Recebe: {recipientOf(order)}</div>
            )}
            <div className="truncate text-[10px] text-slate-500">
              {order.address.city ? `${order.address.city} - ${order.address.state}` : serviceLabel(order)}
            </div>
            {/* No celular a coluna Status fica fora da tela. */}
            {waiting && <div className="whitespace-nowrap text-[10px] font-semibold text-amber-300 sm:hidden">{waiting}</div>}
            {deadline && <PostDeadlineLines deadline={deadline} className="xl:hidden" stacked />}
            <div className="sm:hidden">
              {order.status !== "paid" && (
                <div className="mt-1">
                  <Badge variant={statusVariants[order.status]}>{statusLabels[order.status]}</Badge>
                </div>
              )}
              {statusLines}
              {preorder && (
                <div className="mt-1">
                  <Badge variant="amber">Pré-venda · {shipsFromLabel(preorder)}</Badge>
                </div>
              )}
              {followUp && <div className="mt-1 whitespace-nowrap text-[10px] font-semibold text-amber-300">{followUp}</div>}
            </div>
          </div>
        </TableCell>
        <TableCell className={SNUG}>
          <Badge variant={statusVariants[order.status]}>{statusLabels[order.status]}</Badge>
          {preorder && (
            <Badge variant="amber" className="ml-1 lg:ml-0 lg:mt-1 lg:flex lg:w-fit xl:ml-1 xl:mt-0 xl:inline-flex">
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
        <TableCell className={cn(SNUG, "whitespace-nowrap text-right font-semibold tabular-nums text-slate-200")}>
          {brl2(order.totals.totalBRL)}
        </TableCell>
        <TableCell className={cn(SNUG, "whitespace-nowrap text-[11px] text-slate-400 lg:whitespace-normal xl:whitespace-nowrap")}>
          {[order.shipping.company, serviceLabel(order)].filter(Boolean).join(" · ") || "—"}
          {deadline && <PostDeadlineLines deadline={deadline} className="hidden xl:block" stacked />}
        </TableCell>
        <TableCell className={cn(SNUG, "font-mono text-[11px] text-slate-300")}>
          {order.trackingCode ? <TrackingCopy code={order.trackingCode} /> : "—"}
        </TableCell>
        <TableCell className={cn(SNUG, "text-right")}>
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
            {/* G845: a tabela rola de lado; o pedido aberto fica na parte que se vê, de 360 a 1440. */}
            <div className="sticky left-4 w-[calc(100cqw-2rem)]">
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
              <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-3">
                <section className="space-y-2 @3xl:col-span-2">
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
                    {order.status === "pending" && <Stamp label="Expira" value={order.expiresAt} />}
                  </dl>
                </section>

                <section className="space-y-3">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      {/* A partir de 1024, o endereço vira o bloco Melhor Envio, campo a campo (lote 262). O título não repete "Etiqueta", que é o bloco de pacotes logo abaixo. */}
                      <SectionTitle>
                        <span className={cn(label && "lg:hidden")}>Endereço</span>
                        {label && <span className="hidden lg:inline">Melhor Envio</span>}
                      </SectionTitle>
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
                      <p className={cn("whitespace-pre-line text-sm text-slate-200", label && "lg:hidden")}>{addressLabel(order)}</p>
                    )}
                    {label && <LabelList fields={label} />}
                    {quoted && <p className="text-[11px] text-slate-400">{quoted}</p>}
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
                    {/* Com a etiqueta na tela (1024 ou mais), o CPF fica só nela. */}
                    <div className={cn("text-[11px] text-slate-500", label && "lg:hidden")}>CPF {cpfLabel(order.buyer.cpf)}</div>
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
                {/* Acima do campo do rastreio, na mesma tela do botão de postar (G806). Sem trava. */}
                {hold && <p className="basis-full text-sm font-semibold text-amber-300">{hold}</p>}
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
                  <>
                    <Field label="Rastreio">
                      <Input
                        ref={trackingField}
                        value={tracking}
                        onChange={(e) => setDraft({ ...draft, trackingCode: e.target.value })}
                        placeholder="AA123456789BR"
                        className="w-48 font-mono"
                        disabled={busy || !(canShip || shipped)}
                      />
                    </Field>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={busy || !(canShip || shipped)}
                      onClick={() =>
                        ask(shipped ? { trackingCode: cleanTracking(tracking) } : { status: "shipped", trackingCode: cleanTracking(tracking) })
                      }
                    >
                      <Truck className="h-4 w-4" /> {shipped ? "Atualizar rastreio" : "Marcar enviado"}
                    </Button>
                  </>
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
                              {statusLabels[s]}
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
            </div>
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

// O bloco Melhor Envio, só a partir de 1024: um botão por campo, na ordem do site.
// O visto fica 1,5 s só na linha copiada. O aviso para leitor de tela diz o campo, nunca
// o valor (o CPF não sai da linha dele).
function LabelList({ fields }: { fields: LabelField[] }) {
  const { copiedKey, refused, copy } = useCopy();
  const copiedField = fields.find((f) => f.key === copiedKey);
  return (
    <div className="hidden space-y-2 lg:block">
      <p className="text-[11px] text-slate-500">Na ordem do Melhor Envio. Cada botão copia só o valor.</p>
      <dl className="grid grid-cols-[64px_minmax(0,1fr)_32px] items-center gap-x-2 gap-y-1 xl:grid-cols-[72px_minmax(0,1fr)_32px]">
        {fields.map((f) => (
          <Fragment key={f.key}>
            {f.key === "name" && (
              <div className="col-span-3 mt-2 border-t-2 border-black pt-2 text-[10px] font-medium uppercase tracking-wide text-slate-500">
                Destinatário
              </div>
            )}
            <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{f.label}</dt>
            <dd className={cn("break-words text-sm", f.shown ? "text-slate-200" : "text-slate-600")}>
              {f.shown || "vazio"}
              {f.after && <span className="text-slate-500">{f.after}</span>}
              {f.note && <span className="block text-[11px] text-slate-500">{f.note}</span>}
            </dd>
            {f.copy ? (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={`Copiar ${f.name}`}
                title={`Copiar ${f.name}`}
                onClick={() => void copy(f.copy, f.key)}
              >
                {copiedKey === f.key ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              </Button>
            ) : (
              <span />
            )}
          </Fragment>
        ))}
      </dl>
      <p aria-live="polite" className="sr-only">
        {copiedField ? `${copiedField.name} copiado` : ""}
      </p>
      {refused && <CopyByHand text={refused} />}
    </div>
  );
}

// O código do rastreio com um botão que copia só ele. O toque não abre o pedido. Se o
// navegador recusar, o código fica selecionável com um toque (select-all).
function TrackingCopy({ code }: { code: string }) {
  const { copied, refused, copy } = useCopy();
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className="select-all" onClick={refused ? (e) => e.stopPropagation() : undefined}>
        {code}
      </span>
      <Button
        variant="ghost"
        size="icon"
        className="h-7 w-7"
        aria-label="Copiar rastreio"
        title={refused ? "Não copiou: toque no código e copie" : "Copiar rastreio"}
        onClick={(e) => {
          e.stopPropagation();
          void copy(code.trim());
        }}
      >
        {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
      </Button>
      {refused && <span className="font-sans text-[10px] font-semibold text-rose-300">não copiou</span>}
    </span>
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
