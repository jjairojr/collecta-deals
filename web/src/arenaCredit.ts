import type { ArenaCreditEntry, ArenaCreditInput, ArenaEntry, ArenaMember } from "./api";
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
const DAY_MS = 86_400_000;
// O relógio do computador e o do servidor podem divergir um pouco.
const CLOCK_MS = 10 * 60_000;

// O servidor só deixa tentar de novo 30 segundos depois de desistir da Arena, o que leva
// até 8. Antes disso o extrato também pode não mostrar um crédito que entrou atrasado.
export const RETRY_MS = 40_000;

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

// creditLedger guarda o crédito de cada jogador desde o toque até a resposta certa. Fica no
// navegador, e não na tela, para a trava continuar ao trocar de tela, de jogador ou recarregar.
export function creditLedger(store: Store | null, newId: () => string = () => crypto.randomUUID()) {
  let disk = store;
  let memory: string | null = null;
  const listeners = new Set<() => void>();
  const sending = new Set<string>();

  const read = (): CreditAttempt[] => {
    try {
      return JSON.parse(disk?.getItem(KEY) ?? memory ?? "[]") as CreditAttempt[];
    } catch {
      return JSON.parse(memory ?? "[]") as CreditAttempt[];
    }
  };
  let shown = read();
  const refresh = () => {
    shown = read();
    listeners.forEach((l) => l());
  };
  const write = (list: CreditAttempt[]) => {
    memory = JSON.stringify(list);
    try {
      disk?.setItem(KEY, memory);
    } catch {
      // Sem espaço ou bloqueado: a trava vale até fechar a página.
      disk = null;
    }
    refresh();
  };
  const put = (attempt: CreditAttempt) => write([...read().filter((a) => a.player.id !== attempt.player.id), attempt]);
  const drop = (requestId: string) => write(read().filter((a) => a.requestId !== requestId));
  const of = (playerId: string) => read().find((a) => a.player.id === playerId);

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

    // O mesmo lançamento leva sempre o mesmo código; dado novo, ou depois do sucesso, código novo.
    async send(
      player: CreditPlayer,
      data: CreditData,
      post: (input: ArenaCreditInput, attempt: number) => Promise<ArenaCreditEntry>,
    ): Promise<ArenaCreditEntry> {
      const last = of(player.id);
      if (last?.state === "open") {
        throw new Error("O último crédito deste jogador ficou sem resposta. Confira o extrato antes.");
      }
      const again = last && sameData(last.data, data) && Date.now() - last.at < DAY_MS;
      const attempt: CreditAttempt = {
        requestId: again ? last.requestId : newId(),
        attempt: again ? (last.attempt ?? 1) + 1 : 1,
        player,
        data,
        at: Date.now(),
        state: "open",
      };
      sending.add(attempt.requestId);
      put(attempt);
      try {
        const entry = await post({ ...data, userId: player.id, requestId: attempt.requestId }, attempt.attempt);
        drop(attempt.requestId);
        return entry;
      } catch (err: unknown) {
        put(refused(err) ? { ...attempt, state: "free" } : { ...attempt, failedAt: Date.now() });
        throw err;
      } finally {
        sending.delete(attempt.requestId);
        refresh();
      }
    },

    // A pessoa leu o extrato e disse se o crédito está lá.
    entered: (attempt: CreditAttempt) => drop(attempt.requestId),
    missing: (attempt: CreditAttempt) => put({ ...attempt, state: "free" }),
  };
}
