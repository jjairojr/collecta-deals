import type { ArenaPlayer, ArenaStatement } from "./api";
import { refused } from "./arenaCredit";

export interface ReversalCalls {
  reverse: (entryId: string, reason: string) => Promise<unknown>;
  statement: (playerId: string) => Promise<ArenaStatement>;
  // O saldo do jogador agora. undefined: não achou.
  balance: (player: ArenaPlayer) => Promise<number | undefined>;
}

const orNull = <T>(read: Promise<T>): Promise<T | null> => read.catch(() => null);

// reverseOnce estorna um lançamento. Sem resposta certa, quem diz se entrou é o extrato: com
// o estorno lá, deu certo. Repetir não estorna em dobro: a Arena recusa o segundo estorno do
// mesmo lançamento. Na recusa, o saldo de agora vai junto com o motivo.
export async function reverseOnce(
  calls: ReversalCalls,
  player: ArenaPlayer,
  entryId: string,
  reason: string,
): Promise<void> {
  try {
    await calls.reverse(entryId, reason);
    return;
  } catch (err: unknown) {
    const [page, balance] = await Promise.all([orNull(calls.statement(player.id)), orNull(calls.balance(player))]);
    if (page?.entries.some((e) => e.reversedEntryId === entryId)) {
      return;
    }
    if (refused(err) && err instanceof Error) {
      const why = err.message.replace(/\.$/, "");
      throw new Error(typeof balance === "number" ? `${why}. Saldo agora: ${balance.toLocaleString("pt-BR")} Collectas.` : err.message);
    }
    // O estorno é mais novo que o lançamento: com o lançamento na página lida, ele estaria nela.
    const reached = page && (!page.nextCursor || page.entries.some((e) => e.id === entryId));
    throw new Error(
      reached
        ? "A Arena não respondeu, e o estorno não aparece no extrato. Pode estornar de novo."
        : "Não sabemos se o estorno entrou, e o extrato não carregou. Toque em Estornar de novo: se já entrou, a Arena não estorna outra vez.",
    );
  }
}
