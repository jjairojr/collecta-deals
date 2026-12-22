import { brl } from "@/lib/format";

/** G948 V2: abaixo disso, o hub mostra também as cartas avulsas mais caras do jogo. */
export const HUB_SINGLES_BELOW = 6;
/** G948 V2: quantas cartas avulsas entram na seção. */
export const HUB_SINGLES_COUNT = 6;

/**
 * G948 V2: com menos de 6 selados, quem chega pela busca via só caixa cara. A seção "Cartas
 * avulsas {jogo} em estoque" mostra 6 cartas, do mais caro ao mais barato. Com 6 ou mais
 * selados, nada muda.
 */
export function hubSingles<T extends { price: number }>(cards: T[], sealedCount: number): T[] {
  if (sealedCount >= HUB_SINGLES_BELOW) {
    return [];
  }
  return [...cards].sort((a, b) => b.price - a.price).slice(0, HUB_SINGLES_COUNT);
}

/**
 * A frase de estoque do hub. Na descrição (meta e og) vai sem preço: o trecho do Google fica velho
 * quando o preço muda (G550). `sealedWord` é "produtos selados" no texto do computador e "selados"
 * na frase curta do celular (G948 V1).
 */
export function stockLine(
  all: { price: number; shipsFrom?: string }[],
  cards: { price: number }[],
  prices = true,
  sealedWord = "produtos selados",
): string {
  const boxes = all.filter((s) => !s.shipsFrom); // a pre-order item is not in stock
  const from = (list: { price: number }[]) => (prices ? ` a partir de ${brl(Math.min(...list.map((s) => s.price)))}` : "");
  const parts = [
    boxes.length > 0 ? `${boxes.length} ${sealedWord}${from(boxes)}` : "",
    cards.length > 0 ? `${cards.length} cartas avulsas${from(cards)}` : "",
  ].filter(Boolean);
  return parts.length > 0 ? `Em estoque hoje: ${parts.join(" e ")}.` : "";
}
