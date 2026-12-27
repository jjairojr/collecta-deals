import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  Baby,
  Ban,
  CalendarCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Coins,
  Copy,
  Download,
  Flag,
  Flame,
  Gavel,
  Maximize2,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Swords,
  Trophy,
  Undo2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import {
  annulArenaDuel,
  approveArenaMember,
  createArenaEvent,
  creditArena,
  endArenaEvent,
  getArenaEvent,
  getArenaOverview,
  getArenaStatement,
  listArenaDuels,
  listArenaEvents,
  listArenaGames,
  listArenaMembers,
  listArenaPending,
  rejectArenaMember,
  removeArenaMember,
  resolveArenaDuel,
  reverseArenaEntry,
  setArenaCheckin,
  setArenaMinor,
  type ArenaCreditEntry,
  type ArenaDuel,
  type ArenaDuelFilter,
  type ArenaDuelStatus,
  type ArenaEntry,
  type ArenaEvent,
  type ArenaEventBase,
  type ArenaEventDetail,
  type ArenaMember,
  type ArenaOutcome,
  type ArenaOverview,
  type ArenaPending,
  type ArenaPlayer,
  type ArenaPodiumEntry,
  type ArenaPointKind,
  type ArenaReport,
  type ArenaStatement,
} from "../api";
import {
  creditLedger,
  ENTERED_ELSEWHERE,
  looksLike,
  retryAt,
  sameCredit,
  traceCredit,
  type CreditAttempt,
  type CreditData,
  type CreditTrace,
  type CreditPlayer,
} from "../arenaCredit";
import { decidedText, payoutText } from "../arenaDuel";
import { reverseOnce, type ReversalCalls } from "../arenaReversal";
import { actorLabel, newestFirst } from "../arenaView";
import { brl2, fullStamp, spClock } from "../format";
import { creditKey, isHigh, tapCredit, type Asked } from "../highCredit";
import { cn } from "../lib/utils";
import { readMoney } from "../money";
import { oneWrite } from "../oneWrite";
import { SOLD_MS } from "../soldNote";
import { holdWhile, StaleContext, useListReader, useStale } from "../staleList";
import DoneNotice from "./DoneNotice";
import EmptyState from "./EmptyState";
import LoadError from "./LoadError";
import StaleNotice, { StaleRow } from "./StaleNotice";
import { Badge, type BadgeProps } from "./ui/badge";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { CardActions, CardCell, CardDetail, CardItem, CardRow, CardTable, type CardColumn } from "./ui/card-table";
import { Checkbox } from "./ui/checkbox";
import { EnterForm, Missing } from "./ui/enter-form";
import { Input } from "./ui/input";
import { MoneyInput, moneyRow } from "./ui/money-input";
import { Kpi } from "./ui/kpi";
import { Select } from "./ui/select";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import { ToggleGroup } from "./ui/toggle-group";

type Section = "geral" | "pedidos" | "membros" | "torneios" | "lancar" | "x1" | "artes";

const SECTIONS: Section[] = ["geral", "pedidos", "membros", "torneios", "lancar", "x1", "artes"];

const sectionLabels: Record<Section, string> = {
  geral: "Visão geral",
  pedidos: "Pedidos",
  membros: "Membros",
  torneios: "Torneios",
  lancar: "Lançar Collectas",
  x1: "X1",
  artes: "Artes",
};

const kindLabels: Record<ArenaPointKind, string> = {
  WELCOME: "Boas-vindas",
  ATTENDANCE: "Presença no torneio",
  PURCHASE: "Compra",
  ADJUST: "Ajuste",
  ENTRY_REDEEM: "Inscrição paga com Collectas",
  DUEL_STAKE: "Valor do X1",
  DUEL_PAYOUT: "Vitória no X1",
  DUEL_REFUND: "X1 devolvido",
  REVERSAL: "Estorno",
};

const duelStatusLabels: Record<ArenaDuelStatus, string> = {
  INVITED: "Convite enviado",
  DECLINED: "Recusado",
  EXPIRED: "Convite expirou",
  NEGOTIATING: "Definindo valores",
  LOCKED: "Valendo",
  DISPUTED: "Em disputa",
  SETTLED: "Encerrado",
  DRAWN: "Empate",
  CANCELLED: "Cancelado",
  ANNULLED: "Anulado",
};

const duelStatusVariants: Record<ArenaDuelStatus, BadgeProps["variant"]> = {
  INVITED: "sky",
  DECLINED: "default",
  EXPIRED: "default",
  NEGOTIATING: "sky",
  LOCKED: "amber",
  DISPUTED: "rose",
  SETTLED: "emerald",
  DRAWN: "emerald",
  CANCELLED: "default",
  ANNULLED: "default",
};

const reportLabels: Record<ArenaReport, string> = {
  WIN: "ganhei",
  LOSS: "perdi",
  DRAW: "empate",
};

const DUEL_FILTERS: ArenaDuelFilter[] = ["OPEN", "DISPUTED", "ALL"];

const duelFilterLabels: Record<ArenaDuelFilter, string> = {
  OPEN: "Abertos",
  DISPUTED: "Em disputa",
  ALL: "Todos",
};

const OPEN_DUEL: ArenaDuelStatus[] = ["INVITED", "NEGOTIATING", "LOCKED", "DISPUTED"];

const DECIDABLE_DUEL: ArenaDuelStatus[] = ["LOCKED", "DISPUTED"];

const REVERSIBLE: ArenaPointKind[] = ["PURCHASE", "ADJUST"];

const OUTCOMES: ArenaOutcome[] = ["CHALLENGER", "OPPONENT", "DRAW"];

type CreditKind = "PURCHASE" | "ADJUST";

const POINTS_PER_REAL = 30;
const MIN_PURCHASE_CENTS = 100;
const MAX_PURCHASE_CENTS = 10_000_000;
const MAX_ADJUST = 1_000_000;
const SEARCH_DELAY_MS = 300;
const COUNTER_REASON = "compra no balcão";

function isSection(value: string): value is Section {
  return SECTIONS.some((s) => s === value);
}

function isDuelFilter(value: string): value is ArenaDuelFilter {
  return DUEL_FILTERS.some((f) => f === value);
}

function isOutcome(value: string): value is ArenaOutcome {
  return OUTCOMES.some((o) => o === value);
}

function isCreditKind(value: string): value is CreditKind {
  return value === "PURCHASE" || value === "ADJUST";
}

function points(n: number): string {
  return n.toLocaleString("pt-BR");
}

function collectas(n: number): string {
  return `${points(n)} Collectas`;
}

function signedCollectas(n: number): string {
  return `${n > 0 ? "+" : ""}${collectas(n)}`;
}

const right = "text-right";

const PENDING_COLUMNS: CardColumn[] = [
  { label: "Jogador" },
  { label: "Pediu em" },
  { label: "Conta criada" },
  { label: "Saldo", className: right },
  { label: "Idade" },
  { label: "" },
];

const MEMBER_COLUMNS: CardColumn[] = [
  { label: "Jogador" },
  { label: "Status" },
  { label: "Saldo", className: right },
  { label: "Check-ins", className: right },
  { label: "Membro desde" },
  { label: "Idade" },
  { label: "" },
];

const STATEMENT_COLUMNS: CardColumn[] = [
  { label: "Quando" },
  { label: "Tipo" },
  { label: "Valor", className: right },
  { label: "Motivo" },
  { label: "Torneio" },
  { label: "Por" },
  { label: "" },
];

const EVENT_COLUMNS: CardColumn[] = [
  { label: "Torneio" },
  { label: "Jogo" },
  { label: "Data" },
  { label: "Código" },
  { label: "Check-ins", className: right },
  { label: "X1", className: right },
  { label: "Check-in" },
  { label: "", className: "w-10" },
];

const CHECKIN_COLUMNS: CardColumn[] = [{ label: "Jogador" }, { label: "Check-in" }, { label: "Inscrição" }, { label: "Pódio" }];

const DUEL_COLUMNS: CardColumn[] = [
  { label: "Jogadores" },
  { label: "Torneio" },
  { label: "Valores", className: right },
  { label: "Status" },
  { label: "Relatos" },
  { label: "Criado" },
  { label: "" },
];

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function playerLabel(p: ArenaPlayer): string {
  return p.displayName || p.username;
}

function dateLabel(iso: string | null): string {
  if (!iso) {
    return "—";
  }
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("pt-BR");
}

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function validReason(reason: string): boolean {
  const t = reason.trim();
  return t.length >= 3 && t.length <= 200;
}

function purchasePoints(cents: number): number {
  return Math.floor((cents * POINTS_PER_REAL) / 100);
}

function adjustAmount(text: string): number {
  const t = text.trim();
  return /^[-+]?\d+$/.test(t) ? Number(t) : 0;
}

function missingAmount(kind: CreditKind, cents: number, amount: number): string {
  if (kind === "PURCHASE") {
    return cents > MAX_PURCHASE_CENTS ? `valor até ${brl2(MAX_PURCHASE_CENTS / 100)}` : "valor (mínimo R$ 1,00)";
  }
  return Math.abs(amount) > MAX_ADJUST ? `ajuste até ${collectas(MAX_ADJUST)}` : "ajuste, em número inteiro";
}

function outcomeLabel(duel: ArenaDuel, outcome: ArenaOutcome): string {
  if (outcome === "DRAW") {
    return "Empate";
  }
  return `Venceu ${playerLabel(outcome === "CHALLENGER" ? duel.challenger : duel.opponent)}`;
}

function useDebounced(value: string, ms: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return debounced;
}

// arenaReader lê do servidor do app Collecta com a mensagem de erro da Arena.
export function arenaReader<T>(fetcher: () => Promise<T>, fallback: string): () => Promise<T> {
  return async () => {
    try {
      return await fetcher();
    } catch (err: unknown) {
      throw new Error(errorText(err, fallback));
    }
  };
}

// useLoad lê uma lista da Arena e relê quando o filtro muda. Depois de gravar, saved(at)
// relê; se a releitura falhar, stale marca a lista como velha no item gravado e os botões
// que gravam ficam desligados até atualizar. Sem isso a linha mostrava o estado antigo e
// dava para aprovar, estornar ou decidir de novo. Se falha uma leitura diferente (outro
// filtro, outra busca), o dado some, porque seria de outra coisa.
function useLoad<T>(fetcher: () => Promise<T>, fallback: string) {
  const [data, setData] = useState<T | null>(null);
  const latest = useRef(fetcher);
  latest.current = fetcher;
  const shown = useRef<(() => Promise<T>) | null>(null);
  const [read] = useState(() =>
    arenaReader(async () => {
      const from = latest.current;
      try {
        return { from, value: await from() };
      } catch (err: unknown) {
        if (from === latest.current && from !== shown.current) {
          setData(null);
        }
        throw err;
      }
    }, fallback),
  );
  const { error, stale, rereading, load, saved } = useListReader(
    read,
    ({ from, value }) => {
      shown.current = from;
      setData(value);
    },
    fallback,
  );
  useEffect(() => {
    load();
  }, [fetcher, load]);
  return { data, error, stale, rereading, load, saved };
}

// work inclui reler a lista: os botões só voltam com ela na tela.
function useRunner() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run] = useState(() =>
    oneWrite(
      (key) => {
        setBusy(key);
        if (key !== null) {
          setError(null);
        }
      },
      (err) => setError(errorText(err, "falha ao salvar")),
    ),
  );
  const [clearError] = useState(() => () => setError(null));
  return { busy, error, clearError, run };
}

export default function ArenaPage() {
  const [section, setSection] = useState<Section>("geral");
  const [version, setVersion] = useState(0);
  const [overview, setOverview] = useState<ArenaOverview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await getArenaOverview());
      setOverviewError(null);
    } catch (err: unknown) {
      setOverviewError(errorText(err, "falha ao carregar a Arena"));
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const refresh = () => {
    setVersion((v) => v + 1);
    loadOverview();
  };

  const tabLabel = (s: Section): string => {
    const count = s === "pedidos" ? overview?.pending : s === "x1" ? overview?.disputes : undefined;
    return count ? `${sectionLabels[s]} · ${count}` : sectionLabels[s];
  };

  const key = `${section}-${version}`;

  return (
    <div className="space-y-6">
      <p className="max-w-3xl text-sm text-slate-400">
        Arena Collecta: o programa de pontos da loja. Aqui você aprova quem pediu para entrar, cria os torneios com
        check-in, lança Collectas por compra ou ajuste, estorna lançamentos errados e decide os X1 em disputa. Os dados
        vêm do servidor do app Collecta.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={section}
          onValueChange={(v) => {
            if (isSection(v)) {
              setSection(v);
            }
          }}
        >
          <TabsList className="flex-wrap">
            {SECTIONS.map((s) => (
              <TabsTrigger key={s} value={s}>
                {tabLabel(s)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Button variant="outline" size="sm" onClick={refresh}>
          <RefreshCw /> Atualizar
        </Button>
      </div>

      {overviewError && <ErrorBox>{overviewError}</ErrorBox>}

      {section === "geral" ? (
        <OverviewSection overview={overview} failed={overviewError !== null} />
      ) : section === "pedidos" ? (
        <PendingSection key={key} onChanged={loadOverview} />
      ) : section === "membros" ? (
        <MembersSection key={key} onChanged={loadOverview} />
      ) : section === "torneios" ? (
        <EventsSection key={key} onChanged={loadOverview} />
      ) : section === "lancar" ? (
        <CreditSection key={key} onChanged={loadOverview} />
      ) : section === "artes" ? (
        <ArtsSection />
      ) : (
        <DuelsSection key={key} onChanged={loadOverview} />
      )}
    </div>
  );
}

function OverviewSection({ overview, failed }: { overview: ArenaOverview | null; failed: boolean }) {
  if (!overview) {
    return <EmptyState>{failed ? "Não deu para carregar a Arena agora." : "Carregando a Arena…"}</EmptyState>;
  }
  return (
    <div className="grid grid-cols-2 gap-3 max-[259px]:grid-cols-1 lg:grid-cols-4">
      <Kpi icon={<Users className="h-5 w-5" />} label="Membros" value={points(overview.members)} sub="aprovados na Arena" />
      <Kpi
        icon={<UserPlus className="h-5 w-5" />}
        label="Pedidos pendentes"
        value={points(overview.pending)}
        sub="esperando aprovação"
      />
      <Kpi icon={<Baby className="h-5 w-5" />} label="Menores" value={points(overview.minors)} sub="membros menores de idade" />
      <Kpi
        icon={<Coins className="h-5 w-5" />}
        label="Collectas em circulação"
        value={points(overview.circulating)}
        sub="somando todos os saldos"
      />
      <Kpi
        icon={<Flame className="h-5 w-5" />}
        label="Collectas queimados"
        value={points(overview.burned)}
        sub="taxa retida nos X1"
      />
      <Kpi
        icon={<Swords className="h-5 w-5" />}
        label="X1 na semana"
        value={points(overview.duelsWeek)}
        sub="encerrados nos últimos 7 dias"
      />
      <Kpi
        icon={<ShieldAlert className="h-5 w-5" />}
        label="Disputas abertas"
        value={points(overview.disputes)}
        sub="X1 esperando sua decisão"
      />
      <Kpi
        icon={<CalendarCheck className="h-5 w-5" />}
        label="Check-in aberto"
        value={points(overview.openEvents)}
        sub="torneios recebendo check-in"
      />
    </div>
  );
}

function PendingSection({ onChanged }: { onChanged: () => void }) {
  const { data: pending, error: loadError, stale, rereading, saved } = useLoad(listArenaPending, "falha ao carregar os pedidos");
  const { busy, error, run } = useRunner();

  const act = async (id: string, work: () => Promise<unknown>) => {
    const ok = await run(id, async () => {
      await work();
      await saved(id);
    });
    if (ok) {
      onChanged();
    }
  };

  const reject = (p: ArenaPending) => {
    if (window.confirm(`Recusar o pedido de ${playerLabel(p)} para entrar na Arena?`)) {
      act(p.id, () => rejectArenaMember(p.id));
    }
  };

  if (!pending) {
    return loadError ? <ErrorBox>{loadError}</ErrorBox> : <EmptyState>Carregando pedidos…</EmptyState>;
  }

  return (
    <StaleContext.Provider value={holdWhile(stale, rereading || busy !== null)}>
    <div className="space-y-4">
      {(error || loadError) && <ErrorBox>{error ?? loadError}</ErrorBox>}
      {pending.length === 0 ? (
        <EmptyState>Nenhum pedido para entrar na Arena agora.</EmptyState>
      ) : (
        <>
          <p className="text-xs text-slate-400">
            Confira a idade antes de aprovar: o app não pergunta. Quem a loja marca como menor não pode começar X1.
          </p>
          <CardTable columns={PENDING_COLUMNS} className="md:min-w-[900px]">
            {pending.map((p) => (
              <CardItem key={p.id}>
                <PendingRow
                  player={p}
                  busy={busy === p.id}
                  onApprove={(minor) => act(p.id, () => approveArenaMember(p.id, minor))}
                  onReject={() => reject(p)}
                />
              </CardItem>
            ))}
          </CardTable>
        </>
      )}
    </div>
    </StaleContext.Provider>
  );
}

export function PendingRow({
  player,
  busy,
  onApprove,
  onReject,
}: {
  player: ArenaPending;
  busy: boolean;
  onApprove: (minor: boolean) => void;
  onReject: () => void;
}) {
  const [minor, setMinor] = useState(player.arenaMinor);
  return (
    <>
    <CardRow>
      <CardCell wide>
        <PlayerName player={player} />
      </CardCell>
      <CardCell label="Pediu em" className="whitespace-nowrap text-[11px] text-slate-400">
        {player.arenaRequestedAt ? fullStamp(player.arenaRequestedAt) : "—"}
      </CardCell>
      <CardCell label="Conta criada" className="whitespace-nowrap text-[11px] text-slate-400">
        {dateLabel(player.createdAt)}
      </CardCell>
      <CardCell label="Saldo" className="whitespace-nowrap tabular-nums md:text-right text-slate-200">
        {collectas(player.pointsBalance)}
      </CardCell>
      <CardCell wide>
        <label className="flex items-center gap-2 max-md:min-h-11 whitespace-nowrap text-xs text-slate-300">
          <Checkbox checked={minor} disabled={busy} onChange={(e) => setMinor(e.target.checked)} />
          menor de idade (não pode começar X1)
        </label>
      </CardCell>
      <CardCell wide className="text-right">
        <CardActions>
          <Button variant="primary" size="sm" disabled={busy} onClick={() => onApprove(minor)}>
            <Check /> Aprovar
          </Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onReject}>
            <Ban /> Recusar
          </Button>
        </CardActions>
      </CardCell>
    </CardRow>
    <StaleRow at={player.id} colSpan={6} />
    </>
  );
}

function MembersSection({ onChanged }: { onChanged: () => void }) {
  const [q, setQ] = useState("");
  const query = useDebounced(q, SEARCH_DELAY_MS);
  const fetcher = useCallback(() => listArenaMembers(query), [query]);
  const { data: members, error: loadError, stale, rereading, saved } = useLoad(fetcher, "falha ao carregar os membros");
  const { busy, error, run } = useRunner();
  const [open, setOpen] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const changed = useCallback(
    async (id: string) => {
      await saved(id);
      onChanged();
    },
    [saved, onChanged],
  );

  const act = async (id: string, work: () => Promise<unknown>) => {
    await run(id, async () => {
      await work();
      setRemoving(null);
      await changed(id);
    });
  };

  return (
    <StaleContext.Provider value={holdWhile(stale, rereading || busy !== null)}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Buscar jogador">
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="nome ou @usuário" className="w-72 max-w-full" />
        </Field>
      </div>
      {(error || loadError) && <ErrorBox>{error ?? loadError}</ErrorBox>}
      {!members ? (
        !loadError && <EmptyState>Carregando membros…</EmptyState>
      ) : members.length === 0 ? (
        <EmptyState>{query.trim() ? `Ninguém encontrado para “${query.trim()}”.` : "Nenhum membro na Arena ainda."}</EmptyState>
      ) : (
        <CardTable columns={MEMBER_COLUMNS} className="md:min-w-[900px]">
          {members.map((m) => (
            <CardItem key={m.id}>
              <MemberRow
                member={m}
                busy={busy === m.id}
                open={open === m.id}
                removing={removing === m.id}
                onToggle={() => setOpen((k) => (k === m.id ? null : m.id))}
                onMinor={(minor) => act(m.id, () => setArenaMinor(m.id, minor))}
                onAskRemove={() => setRemoving((k) => (k === m.id ? null : m.id))}
                onRemove={(reason) => act(m.id, () => removeArenaMember(m.id, reason))}
                onCancelRemove={() => setRemoving(null)}
                onChanged={() => changed(m.id)}
              />
            </CardItem>
          ))}
        </CardTable>
      )}
    </div>
    </StaleContext.Provider>
  );
}

export function MemberRow({
  member,
  busy,
  open,
  removing,
  onToggle,
  onMinor,
  onAskRemove,
  onRemove,
  onCancelRemove,
  onChanged,
}: {
  member: ArenaMember;
  busy: boolean;
  open: boolean;
  removing: boolean;
  onToggle: () => void;
  onMinor: (minor: boolean) => void;
  onAskRemove: () => void;
  onRemove: (reason: string) => void;
  onCancelRemove: () => void;
  onChanged: () => Promise<void>;
}) {
  const removed = member.arenaStatus === "REMOVED";
  const stale = useStale();
  return (
    <>
      <CardRow className={removed ? "opacity-60" : undefined}>
        <CardCell wide>
          <PlayerName player={member} />
        </CardCell>
        <CardCell label="Status">
          <Badge variant={removed ? "default" : "emerald"}>{removed ? "Removido" : "Membro"}</Badge>
        </CardCell>
        <CardCell label="Saldo" className="whitespace-nowrap font-semibold md:text-right tabular-nums text-slate-100">
          {collectas(member.pointsBalance)}
        </CardCell>
        <CardCell label="Check-ins" className="tabular-nums md:text-right text-slate-200">
          {points(member.checkins)}
        </CardCell>
        <CardCell label="Membro desde" className="whitespace-nowrap text-[11px] text-slate-400">
          {dateLabel(member.arenaApprovedAt)}
        </CardCell>
        <CardCell wide>
          <label className="flex w-fit items-center gap-2 max-md:min-h-11 whitespace-nowrap text-xs text-slate-300">
            <Checkbox checked={member.arenaMinor} disabled={busy || stale} onChange={(e) => onMinor(e.target.checked)} />
            menor de idade
          </label>
        </CardCell>
        <CardCell wide className="text-right">
          <CardActions>
            <Button variant="outline" size="sm" onClick={onToggle} whileStale>
              {open ? <ChevronDown /> : <ChevronRight />} Extrato
            </Button>
            {!removed && (
              <Button variant="ghost" size="sm" disabled={busy} onClick={onAskRemove}>
                <Ban /> Remover
              </Button>
            )}
          </CardActions>
        </CardCell>
      </CardRow>
      <StaleRow at={member.id} colSpan={7} />
      {removing && (
        <CardDetail colSpan={7}>
          <p className="mb-2 text-[11px] text-amber-300">
            Remover tira {playerLabel(member)} da Arena e anula os X1 abertos dele, devolvendo os Collectas apostados.
          </p>
          <ReasonForm label="Motivo da remoção" confirm="Remover da Arena" busy={busy} onSubmit={onRemove} onCancel={onCancelRemove} />
        </CardDetail>
      )}
      {open && (
        <CardDetail colSpan={7}>
          <StatementPanel member={member} onChanged={onChanged} />
        </CardDetail>
      )}
    </>
  );
}

const reversalCalls: ReversalCalls = {
  reverse: reverseArenaEntry,
  statement: getArenaStatement,
  balance: async (player) => (await listArenaMembers(player.username)).find((m) => m.id === player.id)?.pointsBalance,
};

function StatementPanel({ member, onChanged }: { member: ArenaMember; onChanged: () => Promise<void> }) {
  const [entries, setEntries] = useState<ArenaEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [more, setMore] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null });
  const [reversing, setReversing] = useState<string | null>(null);
  const { busy, error, run } = useRunner();
  // Membros com lista velha também desligam o estorno aqui dentro.
  const outer = useContext(StaleContext);

  const [read] = useState(() => arenaReader(() => getArenaStatement(member.id), "falha ao carregar o extrato"));
  const {
    error: loadError,
    loading,
    stale,
    rereading,
    load,
    saved,
  } = useListReader(
    read,
    (page) => {
      setEntries(page.entries);
      setCursor(page.nextCursor);
    },
    "falha ao carregar o extrato",
  );

  useEffect(() => {
    load();
  }, [load]);

  const loadMore = async (after: string) => {
    setMore({ busy: true, error: null });
    try {
      const page = await getArenaStatement(member.id, after);
      setEntries((prev) => [...prev, ...page.entries]);
      setCursor(page.nextCursor);
      setMore({ busy: false, error: null });
    } catch (err: unknown) {
      setMore({ busy: false, error: errorText(err, "falha ao carregar o extrato") });
    }
  };

  const reverse = async (entry: ArenaEntry, reason: string) => {
    await run(entry.id, async () => {
      await reverseOnce(reversalCalls, member, entry.id, reason);
      setReversing(null);
      await Promise.all([saved(entry.id), onChanged()]);
    });
  };

  const reversed = new Set(entries.flatMap((e) => (e.reversedEntryId ? [e.reversedEntryId] : [])));

  return (
    <StaleContext.Provider value={holdWhile(stale, rereading || busy !== null) ?? outer}>
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-pixel text-[8px] uppercase text-brand-label">Extrato de {playerLabel(member)}</h3>
        <span className="text-xs text-slate-400">
          Saldo atual <span className="font-semibold tabular-nums text-slate-100">{collectas(member.pointsBalance)}</span>
        </span>
      </div>
      {(error || loadError || more.error) && <ErrorBox>{error ?? loadError ?? more.error}</ErrorBox>}
      {entries.length === 0 ? (
        <p className="text-sm text-slate-500">{loading ? "Carregando extrato…" : "Nenhum lançamento ainda."}</p>
      ) : (
        <CardTable columns={STATEMENT_COLUMNS} className="md:min-w-[820px]">
          {entries.map((e) => {
            const canReverse = REVERSIBLE.includes(e.kind) && !reversed.has(e.id);
            return (
              <CardItem key={e.id}>
                <StatementRow
                  entry={e}
                  reversed={reversed.has(e.id)}
                  canReverse={canReverse}
                  reversing={reversing === e.id}
                  busy={busy === e.id}
                  onAskReverse={() => setReversing((k) => (k === e.id ? null : e.id))}
                  onReverse={(reason) => reverse(e, reason)}
                  onCancel={() => setReversing(null)}
                />
              </CardItem>
            );
          })}
        </CardTable>
      )}
      {cursor && (
        <Button variant="outline" size="sm" disabled={more.busy} onClick={() => loadMore(cursor)}>
          {more.busy ? "Carregando…" : "Carregar mais"}
        </Button>
      )}
    </div>
    </StaleContext.Provider>
  );
}

export function StatementRow({
  entry,
  reversed,
  canReverse,
  reversing,
  busy,
  onAskReverse,
  onReverse,
  onCancel,
}: {
  entry: ArenaEntry;
  reversed: boolean;
  canReverse: boolean;
  reversing: boolean;
  busy: boolean;
  onAskReverse: () => void;
  onReverse: (reason: string) => void;
  onCancel: () => void;
}) {
  const where = [entry.event?.name, entry.game?.name].filter(Boolean).join(" · ");
  return (
    <>
      <CardRow className={reversed ? "opacity-60" : undefined}>
        <CardCell label="Quando" className="whitespace-nowrap text-[11px] text-slate-400">
          {fullStamp(entry.createdAt)}
        </CardCell>
        <CardCell label="Tipo" className="text-xs text-slate-200 md:whitespace-nowrap">
          {kindLabels[entry.kind]}
          {reversed && (
            <Badge variant="default" className="ml-2">
              Estornado
            </Badge>
          )}
        </CardCell>
        <CardCell
          label="Valor"
          className={`whitespace-nowrap md:text-right font-semibold tabular-nums ${
            entry.amount >= 0 ? "text-emerald-300" : "text-rose-300"
          }`}
        >
          {signedCollectas(entry.amount)}
        </CardCell>
        <CardCell label="Motivo" className="text-[11px] text-slate-400">{entry.reason || "—"}</CardCell>
        <CardCell label="Torneio" className="text-[11px] text-slate-400">{where || "—"}</CardCell>
        <CardCell label="Por" className="text-[11px] text-slate-500 md:whitespace-nowrap">
          {entry.actor ? actorLabel(entry.actor) : "—"}
        </CardCell>
        <CardCell wide className="text-right max-md:empty:hidden">
          {canReverse && (
            <CardActions>
              <Button variant="ghost" size="sm" disabled={busy} onClick={onAskReverse}>
                <Undo2 /> Estornar
              </Button>
            </CardActions>
          )}
        </CardCell>
      </CardRow>
      <StaleRow at={entry.id} colSpan={7} />
      {reversing && (
        <CardDetail colSpan={7}>
          <ReasonForm
            label={`Motivo do estorno de ${signedCollectas(entry.amount)}`}
            confirm="Estornar"
            busy={busy}
            onSubmit={onReverse}
            onCancel={onCancel}
          />
        </CardDetail>
      )}
    </>
  );
}

function EventsSection({ onChanged }: { onChanged: () => void }) {
  const { data: events, error: loadError, stale, rereading, saved } = useLoad(listArenaEvents, "falha ao carregar os torneios");
  const { busy, error, run } = useRunner();
  const [open, setOpen] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<ArenaEventBase | null>(null);

  const changed = async (at: string) => {
    setCreated((ev) => (ev?.id === at ? null : ev));
    await saved(at);
    onChanged();
  };

  const toggleCheckin = async (id: string, next: boolean) => {
    await run(id, async () => {
      await setArenaCheckin(id, next);
      await changed(id);
    });
  };

  return (
    <StaleContext.Provider value={holdWhile(stale, rereading || busy !== null)}>
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        {(error || loadError) && <p className="text-[11px] text-rose-300">{error ?? loadError}</p>}
        <div className="ml-auto">
          {!creating && (
            <Button
              variant="primary"
              onClick={() => {
                setCreated(null);
                setCreating(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Novo torneio
            </Button>
          )}
        </div>
      </div>

      {creating && (
        <EventForm
          onCancel={() => setCreating(false)}
          onCreated={async (ev) => {
            setCreating(false);
            setCreated(ev);
            setOpen(ev.id);
            await changed("novo-torneio");
          }}
        />
      )}
      {created && (
        <DoneNotice
          detail={created.checkinOpen ? undefined : "Check-in fechado: o código não funciona até você abrir o check-in."}
          action={<ShowCode name={created.name} code={created.checkinCode} />}
        >
          Torneio criado: {created.name}. Código {created.checkinCode}.
        </DoneNotice>
      )}
      <StaleNotice at="novo-torneio" />

      {!events ? (
        !loadError && <EmptyState>Carregando torneios…</EmptyState>
      ) : events.length === 0 ? (
        <EmptyState hint="clique em Novo torneio">Nenhum torneio criado ainda.</EmptyState>
      ) : (
        <CardTable columns={EVENT_COLUMNS} className="md:min-w-[860px]">
          {newestFirst(events).map((ev) => (
            <CardItem key={ev.id}>
              <EventRow
                event={ev}
                open={open === ev.id}
                busy={busy === ev.id}
                onToggle={() => setOpen((k) => (k === ev.id ? null : ev.id))}
                onCheckin={() => toggleCheckin(ev.id, !ev.checkinOpen)}
                onChanged={() => changed(ev.id)}
              />
            </CardItem>
          ))}
        </CardTable>
      )}
    </div>
    </StaleContext.Provider>
  );
}

export function EventRow({
  event,
  open,
  busy,
  onToggle,
  onCheckin,
  onChanged,
}: {
  event: ArenaEvent;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onCheckin: () => void;
  onChanged: () => Promise<void>;
}) {
  return (
    <>
      <CardRow className="cursor-pointer" onClick={onToggle}>
        <CardCell wide className="max-md:pr-7">
          <div className="font-medium text-slate-100">{event.name}</div>
          {event.podium.length > 0 && <div className="truncate text-[10px] text-slate-500">{podiumLine(event.podium)}</div>}
        </CardCell>
        <CardCell label="Jogo" className="text-xs md:whitespace-nowrap text-slate-300">{event.game.name}</CardCell>
        <CardCell label="Data" className="whitespace-nowrap text-[11px] text-slate-400">
          {dateLabel(event.playedAt)}
        </CardCell>
        <CardCell
          label="Código"
          className="text-brand-label max-md:font-display max-md:text-2xl max-md:font-bold max-md:leading-none max-md:tracking-[0.15em] max-md:text-fg max-md:before:mb-1 max-md:before:font-body max-md:before:leading-normal md:font-pixel md:text-xs md:tracking-[0.2em]"
        >
          {event.checkinCode}
        </CardCell>
        <CardCell label="Check-ins" className="tabular-nums text-slate-200 max-md:order-1 md:text-right">
          {points(event.checkins)}
        </CardCell>
        <CardCell label="X1" className="tabular-nums text-slate-200 max-md:order-1 md:text-right">
          {points(event.duels)}
        </CardCell>
        <CardCell className="max-md:self-end">
          {event.endedAt ? <Badge>Encerrado</Badge> : <OpenToggle open={event.checkinOpen} disabled={busy} onToggle={onCheckin} />}
        </CardCell>
        <CardCell className="text-right max-md:absolute max-md:right-3 max-md:top-3">
          {open ? <ChevronDown className="h-4 w-4 text-slate-500" /> : <ChevronRight className="h-4 w-4 text-slate-500" />}
        </CardCell>
      </CardRow>
      <StaleRow at={event.id} colSpan={8} />
      {open && (
        <CardDetail colSpan={8}>
          <EventDetailPanel eventId={event.id} checkinOpen={event.checkinOpen} onChanged={onChanged} />
        </CardDetail>
      )}
    </>
  );
}

function placeLabel(place: number): string {
  return `${place}º`;
}

function podiumLine(podium: ArenaPodiumEntry[]): string {
  return podium.map((entry) => `${placeLabel(entry.place)} ${playerLabel(entry.user)}`).join(" · ");
}

function OpenToggle({ open, disabled, onToggle }: { open: boolean; disabled: boolean; onToggle: () => void }) {
  const stale = useStale();
  return (
    <button
      type="button"
      disabled={disabled || stale}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      title={open ? "Aberto — clique para fechar o check-in" : "Fechado — clique para abrir o check-in"}
      className={`rounded-[8px] border-2 border-outline px-2 py-1 text-xs font-bold max-md:h-11 max-md:w-full max-md:text-sm disabled:opacity-50 ${
        open ? "bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20" : "bg-panel text-slate-400 hover:text-slate-200"
      }`}
    >
      {open ? "Aberto" : "Fechado"}
    </button>
  );
}

function EventForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (event: ArenaEventBase) => Promise<void> }) {
  const { data: games, error: gamesError } = useLoad(listArenaGames, "falha ao carregar os jogos");
  const [gameId, setGameId] = useState("");
  const [name, setName] = useState("");
  const [date, setDate] = useState(todayISO);
  const [checkinOpen, setCheckinOpen] = useState(true);
  const { busy, error, run } = useRunner();

  const fallback = games?.find((g) => g.slug === "onepiece") ?? games?.[0];
  const selected = gameId || String(fallback?.id ?? "");
  const missing = selected === "" ? "jogo" : name.trim() === "" ? "nome do torneio" : date === "" ? "data" : null;
  const ready = missing === null && name.trim().length <= 60;

  const submit = async () => {
    await run("create", async () => {
      const created = await createArenaEvent({
        gameId: Number(selected),
        name: name.trim(),
        playedAt: new Date(`${date}T12:00:00`).toISOString(),
        checkinOpen,
      });
      await onCreated(created);
    });
  };

  return (
    <Card className="p-4">
      <EnterForm onSubmit={submit} className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Jogo">
          <Select value={selected} onChange={(e) => setGameId(e.target.value)} disabled={!games || busy !== null}>
            {(games ?? []).map((g) => (
              <option key={g.id} value={String(g.id)}>
                {g.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Nome do torneio">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="ex.: Liga de sábado" />
        </Field>
        <Field label="Data">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-300">
          <Checkbox checked={checkinOpen} onChange={(e) => setCheckinOpen(e.target.checked)} />
          Check-in aberto
        </label>
      </div>
      {(error || gamesError) && <p className="text-[11px] text-rose-300">{error ?? gamesError}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={busy !== null}>
          <X className="h-4 w-4" />
          Cancelar
        </Button>
        <Button type="submit" variant="primary" disabled={busy !== null || !ready}>
          {busy ? "Criando…" : "Criar torneio"}
        </Button>
      </div>
      {busy === null && <Missing className="text-right">{missing}</Missing>}
      </EnterForm>
    </Card>
  );
}

// ShowCode abre o código na tela inteira, para o balcão ler de longe.
function ShowCode({ name, code }: { name: string; code: string }) {
  const [big, setBig] = useState(false);
  return (
    <>
      <Button variant="primary" size="sm" onClick={() => setBig(true)} whileStale>
        <Maximize2 /> Mostrar em tela cheia
      </Button>
      {big && (
        <button
          type="button"
          onClick={() => setBig(false)}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 bg-royal text-white"
        >
          <span className="font-pixel text-sm uppercase">Check-in da Arena Collecta</span>
          <span className="font-display text-3xl font-bold">{name}</span>
          <span className="font-display text-[22vw] font-bold leading-none tracking-[0.15em]">{code}</span>
          <span className="text-base">Abra o app Collecta, toque em Fazer check-in e digite o código.</span>
          <span className="text-xs opacity-70">clique para fechar</span>
        </button>
      )}
    </>
  );
}

function CheckinCodeBox({ name, code, open }: { name: string; code: string; open: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border-2 border-outline bg-panel px-4 py-3">
      <div>
        <div className="font-pixel text-[8px] uppercase text-brand-label">Código do check-in</div>
        <div className="mt-1 font-display text-3xl font-bold tracking-[0.3em] text-fg">{code}</div>
        <div className="mt-1 text-[11px] text-slate-400">
          {open
            ? "Mostre ou fale no balcão quando o torneio começar. Só quem digitar o código no app ganha a presença."
            : "Check-in fechado: o código não funciona até você abrir o check-in."}
        </div>
      </div>
      <ShowCode name={name} code={code} />
    </div>
  );
}

function EventDetailPanel({
  eventId,
  checkinOpen,
  onChanged,
}: {
  eventId: string;
  // Vem da lista, que relê quando o botão Aberto/Fechado grava.
  checkinOpen: boolean;
  onChanged: () => Promise<void>;
}) {
  const fetcher = useCallback(() => getArenaEvent(eventId), [eventId]);
  const { data: event, error, stale, rereading, saved } = useLoad(fetcher, "falha ao carregar o torneio");
  const [notice, setNotice] = useState<string | null>(null);
  // Torneios com lista velha também desligam o pódio aqui dentro.
  const outer = useContext(StaleContext);

  if (!event) {
    return error ? <ErrorBox>{error}</ErrorBox> : <p className="text-sm text-slate-500">Carregando check-ins…</p>;
  }
  const paid = event.checkins.filter((c) => c.paidWithPoints).length;
  return (
    <StaleContext.Provider value={holdWhile(stale, rereading) ?? outer}>
    <div className="space-y-3">
      {event.endedAt ? (
        <div className="rounded-[12px] border-2 border-outline bg-panel px-4 py-3 text-sm text-slate-300">
          Torneio encerrado em {fullStamp(event.endedAt)}. Check-in e X1 fechados.
        </div>
      ) : (
        <CheckinCodeBox name={event.name} code={event.checkinCode} open={checkinOpen} />
      )}
      <EndEventBox
        key={event.checkins.map((c) => `${c.user.id}:${c.place ?? ""}`).join(",")}
        event={event}
        notice={notice}
        onEdit={() => setNotice(null)}
        onDone={async (message) => {
          setNotice(message);
          await Promise.all([saved("podio"), onChanged()]);
        }}
      />
      <StaleNotice at="podio" />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-pixel text-[8px] uppercase text-brand-label">Check-ins de {event.name}</h3>
        <span className="text-xs text-slate-400">
          {points(event.checkins.length)} {event.checkins.length === 1 ? "check-in" : "check-ins"} · {points(paid)}{" "}
          {paid === 1 ? "pago" : "pagos"} com Collectas
        </span>
      </div>
      {event.checkins.length === 0 ? (
        <p className="text-sm text-slate-500">Ninguém fez check-in ainda.</p>
      ) : (
        <CardTable columns={CHECKIN_COLUMNS} className="md:min-w-[560px]">
          {event.checkins.map((c) => (
            <CardItem key={c.user.id}>
              <CardRow>
                <CardCell wide>
                  <PlayerName player={c.user} minor={c.user.arenaMinor} />
                </CardCell>
                <CardCell label="Check-in" className="whitespace-nowrap text-[11px] text-slate-400">
                  {fullStamp(c.createdAt)}
                </CardCell>
                <CardCell label="Inscrição">
                  {c.paidWithPoints ? <Badge variant="amber">Pago com Collectas</Badge> : "—"}
                </CardCell>
                <CardCell label="Pódio">
                  {c.place ? <Badge variant="emerald">{placeLabel(c.place)} lugar</Badge> : "—"}
                </CardCell>
              </CardRow>
            </CardItem>
          ))}
        </CardTable>
      )}
    </div>
    </StaleContext.Provider>
  );
}

const PODIUM_PLACES = [1, 2, 3];

function placeOf(event: ArenaEventDetail, place: number): string {
  return event.checkins.find((c) => c.place === place)?.user.id ?? "";
}

function EndEventBox({
  event,
  notice,
  onEdit,
  onDone,
}: {
  event: ArenaEventDetail;
  notice: string | null;
  onEdit: () => void;
  onDone: (message: string) => Promise<void>;
}) {
  const [picks, setPicks] = useState<string[]>(() => PODIUM_PLACES.map((place) => placeOf(event, place)));
  const [confirming, setConfirming] = useState(false);
  const { busy, error, run } = useRunner();
  const ended = event.endedAt !== null;
  const chosen = picks.filter((id) => id !== "");
  const repeated = new Set(chosen).size !== chosen.length;
  const changed = PODIUM_PLACES.some((place, index) => placeOf(event, place) !== picks[index]);

  const setPick = (index: number, id: string) => {
    onEdit();
    setPicks((current) => current.map((value, i) => (i === index ? id : value)));
  };

  const submit = async () => {
    await run("end", async () => {
      const { annulled } = await endArenaEvent(event.id, {
        first: picks[0] || null,
        second: picks[1] || null,
        third: picks[2] || null,
      });
      setConfirming(false);
      await onDone(ended ? "Pódio salvo." : annulled > 0 ? `Torneio encerrado. ${points(annulled)} X1 ${annulled === 1 ? "anulado" : "anulados"}, Collectas devolvidos.` : "Torneio encerrado.");
    });
  };

  return (
    <Card className="space-y-3 p-4">
      <div className="flex items-center gap-2">
        <Trophy className="h-4 w-4 text-brand-label" />
        <h3 className="font-pixel text-[8px] uppercase text-brand-label">{ended ? "Pódio" : "Encerrar torneio"}</h3>
      </div>
      <p className="text-[11px] text-slate-400">
        {ended
          ? "Corrija o pódio se precisar. Quem entrar no pódio recebe uma notificação."
          : "Escolha o pódio (opcional) e encerre. O check-in fecha, ninguém mais chama X1 neste torneio e o pódio entra no ranking de Títulos do app. Pódio não dá Collectas."}
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {PODIUM_PLACES.map((place, index) => (
          <Field key={place} label={`${placeLabel(place)} lugar`}>
            <Select value={picks[index]} onChange={(e) => setPick(index, e.target.value)} disabled={busy !== null || event.checkins.length === 0}>
              <option value="">Ninguém</option>
              {event.checkins.map((c) => (
                <option key={c.user.id} value={c.user.id}>
                  {playerLabel(c.user)} (@{c.user.username})
                </option>
              ))}
            </Select>
          </Field>
        ))}
      </div>
      {repeated && <p className="text-[11px] text-rose-300">Cada jogador só pode ter uma colocação.</p>}
      {!ended && event.openDuels > 0 && (
        <p className="text-[11px] text-amber-300">
          {event.openDuels === 1
            ? "1 X1 em andamento neste torneio vai ser anulado e os Collectas voltam para os jogadores."
            : `${points(event.openDuels)} X1 em andamento neste torneio vão ser anulados e os Collectas voltam para os jogadores.`}
          {event.disputedDuels > 0
            ? ` ${points(event.disputedDuels)} ${event.disputedDuels === 1 ? "está" : "estão"} em disputa: decida na aba X1 antes, se quiser que conte.`
            : ""}
        </p>
      )}
      {error && <p className="text-[11px] text-rose-300">{error}</p>}
      {notice && <p className="text-[11px] text-emerald-300">{notice}</p>}
      <div className="flex justify-end gap-2">
        {ended ? (
          <Button variant="primary" onClick={submit} disabled={busy !== null || repeated || !changed}>
            <Trophy /> {busy ? "Salvando…" : "Salvar pódio"}
          </Button>
        ) : confirming ? (
          <>
            <Button variant="ghost" onClick={() => setConfirming(false)} disabled={busy !== null} whileStale>
              <X /> Voltar
            </Button>
            <Button variant="primary" onClick={submit} disabled={busy !== null || repeated}>
              <Flag /> {busy ? "Encerrando…" : "Confirmar encerramento"}
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={() => setConfirming(true)} disabled={repeated}>
            <Flag /> Encerrar torneio
          </Button>
        )}
      </div>
    </Card>
  );
}

function browserStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

// Fora da tela de propósito: a trava de um crédito sem resposta não some ao trocar de tela.
const credits = creditLedger(typeof window === "undefined" ? null : browserStorage());
if (typeof window !== "undefined") {
  window.addEventListener("storage", credits.refresh);
}

function creditPoints(data: CreditData): number {
  return data.kind === "PURCHASE" ? purchasePoints(data.cents) : data.amount;
}

// unansweredTitle diz o que o extrato lido mostrou. Quem decide é sempre a pessoa.
function unansweredTitle(trace: CreditTrace | null, wait: number): string {
  switch (trace?.kind) {
    case "found":
      return `Este crédito aparece no extrato, às ${spClock(trace.entry.createdAt, Date.now())}. Se for ele, toque em Já entrou.`;
    case "before":
      return `Há um crédito igual no extrato, às ${spClock(trace.entry.createdAt, Date.now())}, antes deste envio. Confira se é outro antes de decidir.`;
    case "none":
      return `Não achamos este crédito no extrato. ${wait > 0 ? `Dá para lançar de novo em ${wait} s.` : "Pode lançar de novo."}`;
    default:
      return "Não sabemos se o crédito entrou. Confira o extrato antes de tentar de novo.";
  }
}

// UnansweredCredit segura o crédito que saiu e ficou sem resposta até a pessoa ler o
// extrato do jogador e dizer se ele entrou.
export function UnansweredCredit({
  attempt,
  page,
  others,
  reading,
  wait,
  error,
  onRead,
  onEntered,
  onMissing,
}: {
  attempt: CreditAttempt;
  page: ArenaStatement | null;
  others?: string[];
  reading: boolean;
  // Segundos até poder lançar de novo. 0: já pode, com o extrato lido depois da espera.
  wait: number;
  error: string | null;
  onRead: () => Promise<void>;
  onEntered: () => void;
  onMissing: () => void;
}) {
  const amount = creditPoints(attempt.data);
  const trace = page && !error ? traceCredit(page, attempt, amount, others) : null;
  // O lançamento de que o título fala fica sempre na lista, mesmo com outros depois dele.
  const shown = page?.entries.filter((e, i) => i < 5 || (trace && "entry" in trace && e.id === trace.entry.id)) ?? [];
  return (
    <div role="alert" className="space-y-3 rounded-[14px] border-2 border-amber-900/50 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
      <div>
        <div className="font-semibold">{unansweredTitle(trace, wait)}</div>
        <div className="text-[11px] text-amber-300">
          {signedCollectas(amount)} para {playerLabel(attempt.player)} (@{attempt.player.username}) · {kindLabels[attempt.data.kind]} ·{" "}
          {attempt.data.reason} · {fullStamp(new Date(attempt.at).toISOString())}
        </div>
      </div>
      {error ? (
        <LoadError onRetry={onRead}>{`Não carregou o extrato. ${error}`}</LoadError>
      ) : page === null ? (
        <p>Carregando extrato…</p>
      ) : (
        <>
          <ul className="space-y-1 text-xs text-slate-300">
            {shown.length === 0 && <li>Nenhum lançamento no extrato.</li>}
            {shown.map((e) => (
              <li key={e.id}>
                {fullStamp(e.createdAt)} · {kindLabels[e.kind]} ·{" "}
                <span className="font-semibold tabular-nums text-slate-100">{signedCollectas(e.amount)}</span>
                {e.reason && ` · ${e.reason}`}
                {looksLike(e, attempt, amount) && (
                  <Badge variant="amber" className="ml-2">
                    Igual a este
                  </Badge>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" disabled={reading} onClick={onEntered}>
              Já entrou
            </Button>
            <Button variant="outline" size="sm" disabled={reading || wait > 0} onClick={onMissing}>
              Não entrou, lançar de novo
            </Button>
            <Button variant="ghost" size="sm" disabled={reading} onClick={onRead}>
              <RefreshCw /> {reading ? "Lendo…" : "Ler o extrato de novo"}
            </Button>
          </div>
          {wait > 0 && trace?.kind !== "none" && <p className="text-[11px] text-amber-300">Dá para lançar de novo em {wait} s.</p>}
        </>
      )}
    </div>
  );
}

function UnansweredCheck({
  attempt,
  onReread,
  onEntered,
  onMissing,
}: {
  attempt: CreditAttempt;
  // Relê o jogador junto com o extrato: o saldo ao lado do formulário não pode contradizer.
  onReread: () => void;
  onEntered: () => void;
  onMissing: () => void;
}) {
  const [page, setPage] = useState<ArenaStatement | null>(null);
  const [reading, setReading] = useState(false);
  const [now, setNow] = useState(Date.now);
  const left = Math.max(0, Math.ceil((retryAt(attempt) - now) / 1000));
  const waiting = left > 0;
  useEffect(() => {
    if (waiting) {
      const id = window.setTimeout(() => setNow(Date.now()), 1000);
      return () => window.clearTimeout(id);
    }
  }, [waiting, now]);
  // O extrato lido durante a espera pode não mostrar um crédito que entrou atrasado.
  const started = useRef(0);
  const [readAt, setReadAt] = useState(0);
  const [read] = useState(() => arenaReader(() => getArenaStatement(attempt.player.id), "Tente de novo em instantes."));
  const { error, load } = useListReader(read, (next) => {
    setPage(next);
    setReadAt(started.current);
  }, "Tente de novo em instantes.");
  const reread = useCallback(async () => {
    started.current = Date.now();
    setReading(true);
    onReread();
    await load();
    setReading(false);
  }, [load, onReread]);
  useEffect(() => {
    reread();
  }, [reread, waiting]);
  return (
    <UnansweredCredit
      attempt={attempt}
      page={page}
      others={credits.entries()}
      reading={reading}
      wait={readAt >= retryAt(attempt) ? 0 : Math.max(left, 1)}
      error={error}
      onRead={reread}
      onEntered={onEntered}
      onMissing={onMissing}
    />
  );
}

function CreditSection({ onChanged }: { onChanged: () => void }) {
  const [q, setQ] = useState("");
  const query = useDebounced(q, SEARCH_DELAY_MS);
  const [member, setMember] = useState<CreditPlayer | null>(null);
  // Com o jogador escolhido a busca é por ele, para o saldo ao lado ser o de agora.
  const search = (member?.username ?? query).trim();
  const fetcher = useCallback(async () => {
    const at = Date.now();
    return { search, at, members: search ? await listArenaMembers(search) : [] };
  }, [search]);
  const { data: found, error: searchError, load } = useLoad(fetcher, "falha ao buscar jogadores");
  const [kind, setKind] = useState<CreditKind>("PURCHASE");
  const [value, setValue] = useState("");
  const [adjust, setAdjust] = useState("");
  const [reason, setReason] = useState("");
  const reasonField = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ entry: ArenaCreditEntry; player: CreditPlayer; reversed?: string } | null>(null);
  const [reversing, setReversing] = useState(false);
  const undo = useRunner();
  const { busy, error, clearError, run } = useRunner();
  // O crédito que preencheu o formulário e não teve sucesso: o envio dos mesmos dados leva o código dele.
  const [bound, setBound] = useState<CreditAttempt | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const boundEntered = useSyncExternalStore(credits.subscribe, () => bound !== null && credits.hasEntered(bound.requestId));
  const open = useSyncExternalStore(credits.subscribe, credits.list).filter((a) => a.state === "open");
  const [asked, setAsked] = useState<Asked | null>(null);

  const purchase = readMoney(value);
  const cents = purchase.kind === "ok" ? Math.round(purchase.value * 100) : 0;
  const preview = purchasePoints(cents);
  const amount = adjustAmount(adjust);
  const amountReady =
    kind === "PURCHASE"
      ? cents >= MIN_PURCHASE_CENTS && cents <= MAX_PURCHASE_CENTS
      : amount !== 0 && Math.abs(amount) <= MAX_ADJUST;
  const unanswered = open.find((a) => a.player.id === member?.id);
  // Saldo lido depois do último envio deste jogador. Um mais velho faz parecer que não entrou.
  const fresh =
    busy === null && !searchError && found && found.at >= (unanswered?.at ?? 0)
      ? found.members.find((m) => m.id === member?.id)
      : undefined;
  const balance = (fresh ?? member)?.pointsBalance ?? 0;
  const balanceLabel = fresh ? "saldo agora" : unanswered ? "saldo antes do envio" : "saldo";
  const missingField =
    member === null ? "jogador" : !amountReady ? missingAmount(kind, cents, amount) : validReason(reason) ? null : "motivo, com 3 letras ou mais";
  const ready = missingField === null && !unanswered;
  const candidates = q.trim() ? (found?.members ?? []).filter((m) => m.arenaStatus === "MEMBER") : [];
  const data: CreditData =
    kind === "PURCHASE" ? { kind, cents, reason: reason.trim() } : { kind, amount, reason: reason.trim() };
  const tied = sameCredit(bound, member, data);
  const key = creditKey(member?.id, data);
  const high = amountReady && isHigh(data);
  // Mudou o valor ou o jogador: a conferência era de outro crédito, mesmo que volte ao mesmo.
  if (asked && asked.key !== key) {
    setAsked(null);
  }
  const checking = asked?.key === key;

  const clearFields = () => {
    setValue("");
    setAdjust("");
    setReason("");
  };
  // O atalho some ao ser tocado: o foco vai para o motivo, e o Enter já lança.
  const fillReason = () => {
    setReason(COUNTER_REASON);
    reasonField.current?.focus();
  };
  // O próximo do balcão é outra pessoa: com o jogador ainda escolhido, o crédito dela cairia
  // na conta do anterior.
  const nextPlayer = () => {
    clearFields();
    setMember(null);
    setQ("");
  };

  const enteredElsewhere = () => {
    setBound(null);
    nextPlayer();
    clearError();
    setResult(null);
    setNotice(ENTERED_ELSEWHERE);
    load();
    onChanged();
  };
  // Outra aba disse que o crédito deste formulário entrou. Com dados já mudados é outro
  // lançamento: o formulário fica, com o aviso ao lado do botão.
  useEffect(() => {
    if (!boundEntered || busy !== null) {
      return;
    }
    if (tied) {
      enteredElsewhere();
    } else {
      load();
      onChanged();
    }
    // Só quando a notícia chega: quem está digitando não pode perder o formulário no meio.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boundEntered, busy]);

  const submit = async () => {
    if (!member) {
      return;
    }
    // O toque pode chegar antes do aviso da outra aba: aí ele só mostra o aviso.
    if (bound && credits.hasEntered(bound.requestId) && (tied || !boundEntered)) {
      if (tied) {
        enteredElsewhere();
      }
      credits.refresh();
      return;
    }
    const tap = tapCredit(data, key, asked, Date.now());
    if (tap !== "send") {
      if (tap === "ask") {
        setAsked({ key, at: Date.now() });
      }
      return;
    }
    const player = member;
    setAsked(null);
    setResult(null);
    setReversing(false);
    undo.clearError();
    setNotice(null);
    const ok = await run("credit", async () => {
      const entry = await credits.send(player, data, creditArena, { bound, bind: setBound });
      setBound(null);
      setResult({ entry, player: { ...player, pointsBalance: player.pointsBalance + entry.amount } });
      nextPlayer();
    });
    if (ok) {
      onChanged();
    } else if (credits.list().some((a) => a.state === "open" && a.player.id === player.id)) {
      // O aviso do extrato já diz tudo, e o erro não pode voltar depois que alguém responder.
      clearError();
    }
  };

  const reverse = async ({ entry, player }: { entry: ArenaCreditEntry; player: CreditPlayer }, why: string) => {
    const ok = await undo.run("reverse", async () => {
      await reverseOnce(reversalCalls, player, entry.id, why);
      setReversing(false);
      setResult({ entry, player: { ...player, pointsBalance: player.pointsBalance - entry.amount }, reversed: why });
      await load();
    });
    if (ok) {
      onChanged();
    }
  };

  const entered = (attempt: CreditAttempt) => {
    if (bound?.requestId === attempt.requestId) {
      setBound(null);
    }
    clearError();
    setNotice(null);
    credits.entered(attempt);
    if (member?.id === attempt.player.id) {
      nextPlayer();
    }
    load();
    onChanged();
  };

  const missing = (attempt: CreditAttempt) => {
    setBound(attempt);
    clearError();
    setNotice(null);
    credits.missing(attempt);
    setMember(attempt.player);
    load();
    setQ(attempt.player.username);
    setKind(attempt.data.kind);
    setReason(attempt.data.reason);
    if (attempt.data.kind === "PURCHASE") {
      setValue((attempt.data.cents / 100).toFixed(2).replace(".", ","));
    } else {
      setAdjust(String(attempt.data.amount));
    }
  };

  return (
    <StaleContext.Provider value={holdWhile(null, busy !== null || undo.busy !== null)}>
    <div className="space-y-4">
      {open.map((a) =>
        credits.isSending(a.requestId) ? (
          busy === null && (
            <p key={a.requestId} className="text-sm text-slate-400">
              Lançando {signedCollectas(creditPoints(a.data))} para {playerLabel(a.player)}…
            </p>
          )
        ) : (
          <UnansweredCheck key={a.requestId} attempt={a} onReread={load} onEntered={() => entered(a)} onMissing={() => missing(a)} />
        ),
      )}
      {result && (
        <DoneNotice
          detail={
            result.reversed
              ? `Motivo: ${result.reversed}`
              : `${kindLabels[result.entry.kind]} · ${result.entry.reason || "sem motivo"} · ${fullStamp(result.entry.createdAt)}`
          }
          action={
            <>
              {member === null && (
                <Button variant="ghost" size="sm" className="max-md:h-11" onClick={() => setMember(result.player)}>
                  Lançar outro para {playerLabel(result.player)}
                </Button>
              )}
              {!result.reversed && !reversing && (
                <Button variant="ghost" size="sm" className="max-md:h-11" onClick={() => setReversing(true)}>
                  <Undo2 /> Estornar este lançamento
                </Button>
              )}
              {reversing && (
                <div className="basis-full space-y-2">
                  <ReasonForm
                    label={`Motivo do estorno de ${signedCollectas(result.entry.amount)}`}
                    confirm="Estornar"
                    busy={undo.busy !== null}
                    onSubmit={(why) => reverse(result, why)}
                    onCancel={() => {
                      setReversing(false);
                      undo.clearError();
                    }}
                  />
                  {undo.error && (
                    <p role="alert" className="text-sm text-rose-300">
                      {undo.error}
                    </p>
                  )}
                </div>
              )}
            </>
          }
        >
          {result.reversed ? "Estornado" : "Lançado"} {signedCollectas(result.entry.amount)} {result.reversed ? "de" : "para"}{" "}
          {playerLabel(result.player)}.
        </DoneNotice>
      )}

      <Card className="p-4">
        <EnterForm onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <SectionTitle>Jogador</SectionTitle>
          {member ? (
            <div className="flex flex-wrap items-center gap-3">
              <PlayerName player={member} minor={member.arenaMinor} />
              <span className="text-xs text-slate-400">
                {balanceLabel} <span className="font-semibold tabular-nums text-slate-100">{collectas(balance)}</span>
              </span>
              <Button variant="ghost" size="sm" disabled={busy !== null} onClick={() => setMember(null)}>
                Trocar jogador
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="buscar por nome ou @usuário"
                className="w-80 max-w-full"
                autoFocus
              />
              {searchError && q.trim() && (
                <LoadError onRetry={load}>
                  A Arena não respondeu, então não dá para buscar nem lançar agora. Anote nome, valor e motivo, e lance quando voltar.
                </LoadError>
              )}
              {!searchError && q.trim() && found?.search === q.trim() && candidates.length === 0 && (
                <p className="text-[11px] text-slate-500">Nenhum membro ativo encontrado.</p>
              )}
              {candidates.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {candidates.slice(0, 12).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMember(m)}
                      className="rounded-[8px] border-2 border-outline bg-panel px-3 py-1.5 text-left hover:bg-raised"
                    >
                      <div className="text-sm font-medium text-slate-100">{playerLabel(m)}</div>
                      <div className="text-[10px] text-slate-500">
                        @{m.username} · {collectas(m.pointsBalance)}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <SectionTitle>Lançamento</SectionTitle>
          <ToggleGroup
            value={kind}
            onChange={(v) => {
              if (isCreditKind(v)) {
                setKind(v);
              }
            }}
            options={[
              { value: "PURCHASE", label: "Compra" },
              { value: "ADJUST", label: "Ajuste" },
            ]}
          />
          <div className={`flex flex-wrap gap-3 ${moneyRow}`}>
            {kind === "PURCHASE" ? (
              <>
                <Field label="Valor da compra R$">
                  <MoneyInput
                    value={value}
                    onChange={setValue}
                    placeholder="0,00"
                    className="w-40"
                  />
                </Field>
                <div className="no-label pb-2 text-sm text-slate-500">
                  {POINTS_PER_REAL} Collectas por R$ 1 · mínimo R$ 1,00
                </div>
              </>
            ) : (
              <>
                <Field label="Ajuste (Collectas)">
                  <Input
                    value={adjust}
                    onChange={(e) => setAdjust(e.target.value)}
                    inputMode="numeric"
                    placeholder="ex.: 500 ou -200"
                    className="w-40"
                  />
                </Field>
                <div className="pb-2 text-sm text-slate-500">número inteiro, negativo para debitar</div>
              </>
            )}
          </div>
          <Field label="Motivo">
            <Input
              ref={reasonField}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={200}
              placeholder={kind === "PURCHASE" ? "ex.: compra no balcão, pedido #123" : "ex.: correção de lançamento"}
              className="max-w-xl"
            />
          </Field>
          {kind === "PURCHASE" && reason !== COUNTER_REASON && (
            <Button variant="ghost" size="sm" disabled={busy !== null} onClick={fillReason}>
              <Plus /> {COUNTER_REASON}
            </Button>
          )}
        </div>

        {error && !unanswered && <p className="text-[11px] text-rose-300">{error}</p>}
        {unanswered && busy === null && (
          <p className="text-[11px] text-amber-300">
            O último crédito deste jogador ficou sem resposta. Confira o extrato aqui em cima antes de lançar outro.
          </p>
        )}
        {notice && value + adjust + reason === "" && (
          <p role="status" className="text-[11px] text-amber-300">
            {notice}
          </p>
        )}
        {boundEntered && busy === null && !tied && bound?.player.id === member?.id && (
          <p role="status" className="text-[11px] text-amber-300">
            O crédito anterior deste jogador já entrou. Confira o extrato: se você lançar agora, será mais um.
          </p>
        )}
        {checking && member && (
          <p role="alert" className="text-right text-sm font-semibold text-amber-300">
            Valor alto. Confira: {kind === "PURCHASE" ? `${brl2(cents / 100)} vira ${collectas(preview)}` : signedCollectas(amount)} para{" "}
            {playerLabel(member)}.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2">
          {kind === "PURCHASE" && cents > 0 && (
            <span className="text-sm text-slate-300">
              {brl2(cents / 100)} = <span className="text-xl font-bold tabular-nums text-emerald-300">{collectas(preview)}</span>
            </span>
          )}
          {kind === "ADJUST" && amount !== 0 && (
            <span className={`text-xl font-bold tabular-nums ${amount > 0 ? "text-emerald-300" : "text-rose-300"}`}>
              {signedCollectas(amount)}
            </span>
          )}
          <Button type="submit" variant={checking && high ? "warn" : "primary"} disabled={busy !== null || !ready}>
            <Coins className="h-4 w-4" />
            {busy
              ? "Lançando…"
              : checking && high
                ? `Confirmar ${kind === "PURCHASE" ? collectas(preview) : signedCollectas(amount)}`
                : "Lançar Collectas"}
          </Button>
        </div>
        {busy === null && !unanswered && <Missing className="text-right">{missingField}</Missing>}
        </EnterForm>
      </Card>
    </div>
    </StaleContext.Provider>
  );
}

function DuelsSection({ onChanged }: { onChanged: () => void }) {
  const [filter, setFilter] = useState<ArenaDuelFilter>("OPEN");
  const fetcher = useCallback(() => listArenaDuels(filter), [filter]);
  const { data: duels, error: loadError, stale, rereading, saved } = useLoad(fetcher, "falha ao carregar os X1");
  const { busy, error, run } = useRunner();
  const [action, setAction] = useState<{ id: string; kind: "resolve" | "annul" } | null>(null);
  const [decided, setDecided] = useState<string | null>(null);
  useEffect(() => {
    if (decided) {
      const id = window.setTimeout(() => setDecided(null), SOLD_MS);
      return () => window.clearTimeout(id);
    }
  }, [decided]);

  const act = async (id: string, work: () => Promise<unknown>) => {
    const ok = await run(id, async () => {
      await work();
      setAction(null);
      await saved(id);
    });
    if (ok) {
      onChanged();
    }
  };

  const ask = (id: string, kind: "resolve" | "annul") =>
    setAction((cur) => (cur && cur.id === id && cur.kind === kind ? null : { id, kind }));

  return (
    <StaleContext.Provider value={holdWhile(stale, rereading || busy !== null)}>
    <div className="space-y-4">
      <ToggleGroup
        value={filter}
        onChange={(v) => {
          if (isDuelFilter(v)) {
            setFilter(v);
          }
        }}
        options={DUEL_FILTERS.map((f) => ({ value: f, label: duelFilterLabels[f] }))}
      />
      {decided && (
        <DoneNotice>
          {decided}
          {filter !== "ALL" && ` Está em ${duelFilterLabels.ALL}.`}
        </DoneNotice>
      )}
      {(error || loadError) && <ErrorBox>{error ?? loadError}</ErrorBox>}
      {!duels ? (
        !loadError && <EmptyState>Carregando X1…</EmptyState>
      ) : duels.length === 0 ? (
        <EmptyState>Nenhum X1 em “{duelFilterLabels[filter]}”.</EmptyState>
      ) : (
        <CardTable columns={DUEL_COLUMNS} className="md:min-w-[1000px]">
          {duels.map((d) => (
            <CardItem key={d.id}>
              <DuelRow
                duel={d}
                busy={busy === d.id}
                action={action && action.id === d.id ? action.kind : null}
                onAsk={(kind) => ask(d.id, kind)}
                onCancel={() => setAction(null)}
                onResolve={(outcome, reason) =>
                    act(d.id, async () => {
                      setDecided(null);
                      const { feeBurned } = await resolveArenaDuel(d.id, outcome, reason);
                      setDecided(decidedText(d, outcome, feeBurned));
                    })
                  }
                onAnnul={(reason) => act(d.id, () => annulArenaDuel(d.id, reason))}
              />
            </CardItem>
          ))}
        </CardTable>
      )}
    </div>
    </StaleContext.Provider>
  );
}

export function DuelRow({
  duel,
  busy,
  action,
  onAsk,
  onCancel,
  onResolve,
  onAnnul,
}: {
  duel: ArenaDuel;
  busy: boolean;
  action: "resolve" | "annul" | null;
  onAsk: (kind: "resolve" | "annul") => void;
  onCancel: () => void;
  onResolve: (outcome: ArenaOutcome, reason: string) => void;
  onAnnul: (reason: string) => void;
}) {
  const [outcome, setOutcome] = useState("");
  const decidable = DECIDABLE_DUEL.includes(duel.status);
  const open = OPEN_DUEL.includes(duel.status);
  return (
    <>
      <CardRow>
        <CardCell wide>
          <div className="font-medium md:whitespace-nowrap text-slate-100">
            {playerLabel(duel.challenger)} <span className="text-slate-500">x</span> {playerLabel(duel.opponent)}
          </div>
          <div className="text-[10px] text-slate-500">
            @{duel.challenger.username} desafiou @{duel.opponent.username}
          </div>
        </CardCell>
        <CardCell label="Torneio">
          <div className="text-xs text-slate-200">{duel.event.name}</div>
          <div className="text-[10px] text-slate-500">{duel.event.game.name}</div>
        </CardCell>
        <CardCell label="Valores" className="whitespace-nowrap tabular-nums md:text-right text-slate-200">
          {points(duel.challengerStake)} x {points(duel.opponentStake)}
          {duel.feeBurned > 0 && <div className="text-[10px] text-slate-500">{collectas(duel.feeBurned)} queimados</div>}
        </CardCell>
        <CardCell label="Status">
          <Badge variant={duelStatusVariants[duel.status]}>{duelStatusLabels[duel.status]}</Badge>
          {duel.outcome && <div className="mt-1 text-[11px] text-slate-300">{outcomeLabel(duel, duel.outcome)}</div>}
          {duel.resolvedBy && (
            <div className="mt-1 max-w-56 text-[10px] text-slate-500">
              decidido por {actorLabel(duel.resolvedBy)}
              {duel.resolveReason ? `: ${duel.resolveReason}` : ""}
            </div>
          )}
        </CardCell>
        <CardCell label="Relatos" className="text-[11px] text-slate-400">
          <div className="md:whitespace-nowrap">
            {playerLabel(duel.challenger)}: {duel.challengerReport ? reportLabels[duel.challengerReport] : "—"}
          </div>
          <div className="md:whitespace-nowrap">
            {playerLabel(duel.opponent)}: {duel.opponentReport ? reportLabels[duel.opponentReport] : "—"}
          </div>
        </CardCell>
        <CardCell label="Criado" wide className="whitespace-nowrap text-[11px] text-slate-400">
          {fullStamp(duel.createdAt)}
        </CardCell>
        <CardCell wide className="text-right max-md:empty:hidden">
          {open && (
            <CardActions>
              {decidable && (
                <Button
                  variant={duel.status === "DISPUTED" ? "primary" : "outline"}
                  size="sm"
                  disabled={busy}
                  onClick={() => onAsk("resolve")}
                >
                  <Gavel /> Decidir
                </Button>
              )}
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => onAsk("annul")}>
                <Ban /> Anular
              </Button>
            </CardActions>
          )}
        </CardCell>
      </CardRow>
      <StaleRow at={duel.id} colSpan={7} />
      {action && (
        <CardDetail colSpan={7}>
          {action === "resolve" ? (
            <ReasonForm
              label="Motivo da decisão"
              confirm="Decidir X1"
              busy={busy}
              disabled={!isOutcome(outcome)}
              onSubmit={(reason) => {
                if (isOutcome(outcome)) {
                  onResolve(outcome, reason);
                }
              }}
              onCancel={onCancel}
            >
              <Field label="Resultado" className="max-md:w-full">
                <div className="md:w-64">
                  <Select value={outcome} onChange={(e) => setOutcome(e.target.value)} disabled={busy}>
                    <option value="">Escolha o resultado</option>
                    {OUTCOMES.map((o) => (
                      <option key={o} value={o}>
                        {outcomeLabel(duel, o)}
                      </option>
                    ))}
                  </Select>
                </div>
              </Field>
              {isOutcome(outcome) && (
                <p aria-live="polite" className="basis-full text-xs text-slate-200 md:order-last">
                  {payoutText(duel, outcome)}
                </p>
              )}
            </ReasonForm>
          ) : (
            <>
              <p className="mb-2 text-[11px] text-amber-300">
                Anular cancela o X1 e devolve os Collectas apostados para os dois jogadores.
              </p>
              <ReasonForm label="Motivo da anulação" confirm="Anular X1" busy={busy} onSubmit={onAnnul} onCancel={onCancel} />
            </>
          )}
        </CardDetail>
      )}
    </>
  );
}

function ReasonForm({
  label,
  confirm,
  busy,
  disabled,
  onSubmit,
  onCancel,
  children,
}: {
  label: string;
  confirm: string;
  busy: boolean;
  disabled?: boolean;
  onSubmit: (reason: string) => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const [reason, setReason] = useState("");
  const ready = validReason(reason) && !disabled && !busy;
  return (
    <div className="flex flex-wrap items-end gap-2">
      {children}
      <Field label={label} className="max-md:w-full">
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && ready) {
              onSubmit(reason.trim());
            }
          }}
          maxLength={200}
          placeholder="de 3 a 200 letras"
          className="md:w-80"
          autoFocus
        />
      </Field>
      <Button variant="primary" size="sm" className="max-md:h-11 max-md:flex-1" disabled={!ready} onClick={() => onSubmit(reason.trim())}>
        {busy ? "Salvando…" : confirm}
      </Button>
      <Button variant="ghost" size="sm" className="max-md:h-11 max-md:flex-1" disabled={busy} onClick={onCancel} whileStale>
        <X /> Cancelar
      </Button>
    </div>
  );
}

function PlayerName({ player, minor }: { player: ArenaPlayer; minor?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 truncate font-medium text-slate-100">
        {playerLabel(player)}
        {minor && <Badge variant="sky">Menor</Badge>}
      </div>
      <div className="truncate text-[10px] text-slate-500">@{player.username}</div>
    </div>
  );
}

function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-[14px] border-2 border-rose-900/50 bg-rose-950/30 px-4 py-3 text-sm text-rose-200">{children}</div>
  );
}

const COLLECTA_PUBLIC = "https://api-production-93074.up.railway.app";

const GROUP_TEXT = `Chegou a Arena Collecta: o programa de pontos dos torneios da loja.

Como entrar:
1. Baixe o Collecta e crie sua conta: ${COLLECTA_PUBLIC}/baixar
2. Na tela inicial, toque em Arena Collecta e depois em Entrar na Arena. A loja aprova e você recebe um aviso.
3. No torneio, escaneie o QR do balcão e digite o código que a loja mostra: 1.000 Collectas por presença e mais 5.000 no seu primeiro torneio.
4. Chame alguém pro X1 e coloque seus Collectas em jogo.

Com 35.000 Collectas você paga a inscrição de um torneio.`;

interface ArenaArt {
  src: string;
  filename: string;
  title: string;
  hint: string;
  text: string;
}

const ARTS: ArenaArt[] = [
  {
    src: "/arena/como-entrar.png",
    filename: "arena-collecta-como-entrar.png",
    title: "Passo a passo para os grupos",
    hint: "Formato story (1080×1920). Mande nos grupos junto com o texto.",
    text: GROUP_TEXT,
  },
  {
    src: "/arena/qr-balcao.png",
    filename: "arena-collecta-qr-balcao.png",
    title: "QR do balcão",
    hint: "Folha A4 para imprimir. O QR abre o check-in no app e, para quem não tem o app, leva pra App Store e Google Play.",
    text: `Check-in da Arena Collecta: ${COLLECTA_PUBLIC}/a/checkin`,
  },
];

function ArtsSection() {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {ARTS.map((art) => (
        <ArtCard key={art.src} art={art} />
      ))}
    </div>
  );
}

function ArtCard({ art }: { art: ArenaArt }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const flash = (message: string) => {
    setNote(message);
    window.setTimeout(() => setNote(null), 2500);
  };

  const copyText = async () => {
    try {
      await navigator.clipboard.writeText(art.text);
      flash("Texto copiado.");
    } catch {
      flash("Não deu para copiar o texto.");
    }
  };

  const share = async () => {
    setBusy(true);
    try {
      const blob = await (await fetch(art.src)).blob();
      const file = new File([blob], art.filename, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: art.text });
        return;
      }
      if (typeof ClipboardItem !== "undefined") {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
        flash("Imagem copiada. Cole no WhatsApp e depois copie o texto.");
        return;
      }
      flash("Este navegador não compartilha imagens. Use Baixar.");
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        flash("Não deu para compartilhar. Use Baixar.");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col gap-4 p-4">
      <div>
        <h3 className="font-display text-sm font-bold text-fg">{art.title}</h3>
        <p className="mt-0.5 text-xs text-slate-400">{art.hint}</p>
      </div>
      <a href={art.src} target="_blank" rel="noopener" className="block self-center">
        <img src={art.src} alt={art.title} className="max-h-[520px] rounded-[10px] border-2 border-outline" />
      </a>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-[10px] border-2 border-outline bg-panel p-3 font-sans text-xs text-slate-300">
        {art.text}
      </pre>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary" size="sm" onClick={share} disabled={busy}>
          <Send /> {busy ? "Preparando…" : "Compartilhar"}
        </Button>
        <Button variant="outline" size="sm" onClick={() => saveArt(art)}>
          <Download /> Baixar
        </Button>
        <Button variant="outline" size="sm" onClick={copyText}>
          <Copy /> Copiar texto
        </Button>
        {note && <span className="text-xs text-emerald-300">{note}</span>}
      </div>
    </Card>
  );
}

function saveArt(art: ArenaArt) {
  const link = document.createElement("a");
  link.href = art.src;
  link.download = art.filename;
  link.click();
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="font-pixel text-[8px] uppercase text-brand-label">{children}</h3>;
}

function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={cn("flex flex-col gap-1", className)}>
      <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
      {children}
    </label>
  );
}
