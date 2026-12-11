import type { ArenaCreditEntry, ArenaCreditInput, ArenaEntry, ArenaMember, ArenaStatement } from "./api";
import { ApiError } from "./errors";

export type CreditPlayer = Pick<ArenaMember, "id" | "username" | "displayName" | "arenaMinor" | "pointsBalance">;

export type CreditData =
  | { kind: "PURCHASE"; cents: number; reason: string }
  | { kind: "ADJUST"; amount: number; reason: string };

export interface CreditAttempt {
  requestId: string;
  player: CreditPlayer;
  data: CreditData;
  // Sobe a cada envio do mesmo código. O servidor só manda à Arena número maior que o último:
  // o navegador repete sozinho quando a conexão cai, e a repetição leva o mesmo número.
  attempt: number;
  at: number;
  failedAt?: number;
  // open: enviado e ainda sem resposta certa, ninguém lança de novo para esse jogador.
  // free: o servidor recusou, ou a pessoa viu no extrato que não entrou. Pode tentar.
  state: "open" | "free";
}

type Store = Pick<Storage, "getItem" | "setItem">;

const KEY = "collecta.arenaCredits";
const ENTERED_KEY = "collecta.arenaCreditsEntered";
const DAY_MS = 86_400_000;
// O relógio do computador e o do servidor podem divergir um pouco.
const CLOCK_MS = 10 * 60_000;

// O servidor só deixa tentar de novo 30 segundos depois de desistir da Arena, o que leva
// até 8. Antes disso o extrato também pode não mostrar um crédito que entrou atrasado.
export const RETRY_MS = 40_000;

export const ENTERED_ELSEWHERE = "Este crédito já entrou pela outra aba. Confira o extrato.";

export function retryAt(attempt: CreditAttempt): number {
  return (attempt.failedAt ?? attempt.at) + RETRY_MS;
}

// O servidor disse não: nada entrou. Conexão caída, 5xx e resposta ilegível não dizem nada.
export function refused(err: unknown): boolean {
  return err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 408;
}

const sameData = (a: CreditData, b: CreditData) =>
  a.reason === b.reason &&
  (a.kind === "PURCHASE" ? b.kind === "PURCHASE" && a.cents === b.cents : b.kind === "ADJUST" && a.amount === b.amount);

// O formulário ainda descreve este crédito: mesmo jogador, tipo, valor e motivo.
export function sameCredit(attempt: CreditAttempt | null, player: CreditPlayer | null, data: CreditData): boolean {
  return attempt !== null && attempt.player.id === player?.id && sameData(attempt.data, data);
}

// O lançamento do extrato que pode ser este envio: mesmo tipo, valor e motivo, dali em diante.
// Na compra, a Arena escreve o valor em reais depois do motivo.
export function looksLike(entry: ArenaEntry, attempt: CreditAttempt, amount: number): boolean {
  return (
    entry.kind === attempt.data.kind &&
    entry.amount === amount &&
    (entry.reason ?? "").startsWith(attempt.data.reason) &&
    Date.parse(entry.createdAt) >= attempt.at - CLOCK_MS
  );
}

// O que a parte lida do extrato diz deste envio.
export type CreditTrace =
  // found: há um igual dali em diante. before: só há um igual de pouco antes, que pode ser
  // outro crédito, ou este com o relógio do computador adiantado; ou um que já é de outro envio.
  | { kind: "found" | "before"; entry: ArenaEntry }
  | { kind: "none" }
  // A página lida não chega até a hora do envio.
  | { kind: "unread" };

// others: lançamentos que já responderam a outros envios deste navegador, então não são este.
export function traceCredit(page: ArenaStatement, attempt: CreditAttempt, amount: number, others: string[] = []): CreditTrace {
  // O extrato vem do mais novo para o mais velho: o mais perto do envio é o último.
  const same = page.entries.filter((e) => looksLike(e, attempt, amount));
  const after = same.filter((e) => Date.parse(e.createdAt) >= attempt.at && !others.includes(e.id));
  if (after.length > 0) {
    return { kind: "found", entry: after[after.length - 1] };
  }
  if (same.length > 0) {
    return { kind: "before", entry: same[0] };
  }
  const oldest = page.entries[page.entries.length - 1];
  const reaches = !page.nextCursor || (oldest && Date.parse(oldest.createdAt) < attempt.at - CLOCK_MS);
  return { kind: reaches ? "none" : "unread" };
}

// creditLedger guarda o crédito de cada jogador desde o toque até a resposta certa. Fica no
// navegador, e não na tela, para a trava continuar ao trocar de tela, de jogador ou recarregar.
export function creditLedger(store: Store | null, newId: () => string = () => crypto.randomUUID()) {
  const listeners = new Set<() => void>();
  const sending = new Set<string>();

  const shelf = <T>(key: string) => {
    let disk = store;
    let memory: string | null = null;
    return {
      read: (): T[] => {
        try {
          return JSON.parse(disk?.getItem(key) ?? memory ?? "[]") as T[];
        } catch {
          return JSON.parse(memory ?? "[]") as T[];
        }
      },
      write: (list: T[]) => {
        memory = JSON.stringify(list);
        try {
          disk?.setItem(key, memory);
        } catch {
          // Sem espaço ou bloqueado: a trava vale até fechar a página.
          disk = null;
        }
      },
    };
  };
  const pending = shelf<CreditAttempt>(KEY);
  const done = shelf<{ requestId: string; at: number; entry?: string }>(ENTERED_KEY);

  let shown = pending.read();
  const refresh = () => {
    shown = pending.read();
    listeners.forEach((l) => l());
  };
  const hasEntered = (requestId: string) => done.read().some((d) => d.requestId === requestId);
  const of = (playerId: string) => pending.read().find((a) => a.player.id === playerId);
  // O que outra aba gravou depois vale mais: crédito que entrou, ou tentativa mais nova do mesmo código.
  const put = (attempt: CreditAttempt) => {
    const last = of(attempt.player.id);
    const older = last?.requestId === attempt.requestId && last.attempt > attempt.attempt;
    if (!older && !hasEntered(attempt.requestId)) {
      pending.write([...pending.read().filter((a) => a.player.id !== attempt.player.id), attempt]);
    }
    refresh();
  };
  // Guarda por um dia que o código entrou: outra aba pode estar com o mesmo crédito na tela.
  const enter = (requestId: string, entry?: string) => {
    const now = Date.now();
    done.write([...done.read().filter((d) => d.requestId !== requestId && now - d.at < DAY_MS), { requestId, at: now, entry }]);
    pending.write(pending.read().filter((a) => a.requestId !== requestId));
    refresh();
  };

  return {
    list: () => shown,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    refresh,
    isSending: (requestId: string) => sending.has(requestId),
    hasEntered,
    // Os lançamentos do extrato que já responderam a um envio daqui.
    entries: () => done.read().flatMap((d) => d.entry ?? []),

    // O mesmo lançamento leva sempre o mesmo código; dado novo, ou depois do sucesso, código novo.
    // form.bound é o crédito que preencheu o formulário: enquanto os dados forem os dele, vale o
    // código dele, mesmo que outra aba já tenha mexido no registro.
    async send(
      player: CreditPlayer,
      data: CreditData,
      post: (input: ArenaCreditInput, attempt: number) => Promise<ArenaCreditEntry>,
      form?: { bound: CreditAttempt | null; bind: (attempt: CreditAttempt) => void },
    ): Promise<ArenaCreditEntry> {
      const tied = form?.bound && sameCredit(form.bound, player, data) ? form.bound : undefined;
      if (tied && hasEntered(tied.requestId)) {
        throw new Error(ENTERED_ELSEWHERE);
      }
      const last = of(player.id);
      if (last?.state === "open") {
        throw new Error("O último crédito deste jogador ficou sem resposta. Confira o extrato antes.");
      }
      const again = tied ?? (last && sameData(last.data, data) && Date.now() - last.at < DAY_MS ? last : undefined);
      const tries = again && Math.max(again.attempt ?? 1, last?.requestId === again.requestId ? (last.attempt ?? 1) : 1);
      const attempt: CreditAttempt = {
        requestId: again ? again.requestId : newId(),
        attempt: tries ? tries + 1 : 1,
        player,
        data,
        at: Date.now(),
        state: "open",
      };
      sending.add(attempt.requestId);
      put(attempt);
      try {
        const entry = await post({ ...data, userId: player.id, requestId: attempt.requestId }, attempt.attempt);
        enter(attempt.requestId, entry.id);
        return entry;
      } catch (err: unknown) {
        put(refused(err) ? { ...attempt, state: "free" } : { ...attempt, failedAt: Date.now() });
        form?.bind(attempt);
        throw err;
      } finally {
        sending.delete(attempt.requestId);
        refresh();
      }
    },

    // A pessoa leu o extrato e disse se o crédito está lá.
    entered: (attempt: CreditAttempt) => enter(attempt.requestId),
    missing: (attempt: CreditAttempt) => {
      const last = of(attempt.player.id);
      // Outra aba já está com outro crédito deste jogador: o aviso daqui ficou velho.
      if (last && last.requestId !== attempt.requestId) {
        refresh();
      } else {
        put({ ...attempt, state: "free" });
      }
    },
  };
}
