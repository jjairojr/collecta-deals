import type { ArenaDuel, ArenaOutcome, ArenaPlayer } from "./api";

type Stakes = Pick<ArenaDuel, "challenger" | "opponent" | "challengerStake" | "opponentStake">;

// A taxa do X1 é 10% da aposta de quem perde, arredondada para baixo. A Arena só diz o que
// queimou depois de decidir. Se a taxa mudar lá (packages/shared/src/arena.ts:23 do
// collecta-app), mude aqui também.
const DUEL_FEE_PERCENT = 10;

export function duelFee(loserStake: number): number {
  return Math.floor((loserStake * DUEL_FEE_PERCENT) / 100);
}

const n = (value: number) => value.toLocaleString("pt-BR");
const nameOf = (p: ArenaPlayer) => p.displayName || p.username;

function burnedText(fee: number): string {
  if (fee === 0) {
    return "Nada é queimado.";
  }
  return fee === 1 ? "1 é queimado na taxa." : `${n(fee)} são queimados na taxa.`;
}

// payoutText diz, antes de decidir, quem fica com quanto.
export function payoutText(duel: Stakes, outcome: ArenaOutcome): string {
  if (outcome === "DRAW") {
    return `Cada um recebe de volta o que apostou: ${n(duel.challengerStake)} para ${nameOf(duel.challenger)} e ${n(duel.opponentStake)} para ${nameOf(duel.opponent)}.`;
  }
  const won = outcome === "CHALLENGER";
  const winner = nameOf(won ? duel.challenger : duel.opponent);
  const loser = nameOf(won ? duel.opponent : duel.challenger);
  const own = won ? duel.challengerStake : duel.opponentStake;
  const lost = won ? duel.opponentStake : duel.challengerStake;
  const fee = duelFee(lost);
  return `${winner} recebe ${n(own + lost - fee)} Collectas: ${n(own)} da própria aposta e ${n(lost - fee)} da aposta de ${loser}. ${burnedText(fee)} ${loser} não recebe nada.`;
}

// decidedText é a linha verde. burned vem da resposta da Arena, não da conta daqui.
export function decidedText(duel: Stakes, outcome: ArenaOutcome, burned: number): string {
  if (outcome === "DRAW") {
    return "X1 decidido: empate. Cada um recebeu de volta o que apostou.";
  }
  const winner = nameOf(outcome === "CHALLENGER" ? duel.challenger : duel.opponent);
  const fee = burned === 0 ? "Nada foi queimado." : burned === 1 ? "1 Collecta queimado." : `${n(burned)} Collectas queimados.`;
  return `X1 decidido: venceu ${winner}. ${fee}`;
}
