import type { CreditData } from "./arenaCredit";

// Acima disto o primeiro toque só mostra a conta: "8100" digitado como na maquininha vale
// R$ 8.100,00 aqui, e não R$ 81,00.
export const HIGH_PURCHASE_CENTS = 100_000;
export const HIGH_ADJUST = 10_000;

// Dois toques seguidos no mesmo lugar são um toque só de quem não leu.
export const READ_MS = 600;

export function isHigh(data: CreditData): boolean {
  return data.kind === "PURCHASE" ? data.cents > HIGH_PURCHASE_CENTS : Math.abs(data.amount) > HIGH_ADJUST;
}

// O que a pessoa conferiu: jogador e valor. O motivo pode mudar sem conferir de novo.
export function creditKey(playerId: string | undefined, data: CreditData): string {
  return `${playerId ?? ""} ${data.kind} ${data.kind === "PURCHASE" ? data.cents : data.amount}`;
}

export interface Asked {
  key: string;
  at: number;
}

// tapCredit diz o que um toque em "Lançar" faz: lança, pede para conferir, ou nada.
export function tapCredit(data: CreditData, key: string, asked: Asked | null, now: number): "send" | "ask" | "ignore" {
  if (!isHigh(data)) {
    return "send";
  }
  if (asked?.key !== key) {
    return "ask";
  }
  return now - asked.at < READ_MS ? "ignore" : "send";
}
