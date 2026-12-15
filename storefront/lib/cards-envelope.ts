import { isGradedCondition } from "@/lib/grade";
import type { CartLine } from "@/lib/types";

// As cartas avulsas vão todas num envelope só (internal/shipping/packaging.go,
// singlesBox), com um frete só. O servidor só muda a espessura: 2 cm até 10
// cartas, 4 cm de 11 a 20 e 2 cm de novo acima disso, sem recusar nenhuma. Este
// limite é o da loja, até ela confirmar quantas cabem.
export const MAX_ENVELOPE_CARDS = 20;

// Faltando menos que isto para o frete grátis, vale mais dizer quanto falta.
const NEAR_FREE_CENTS = 20000;

// Sem dizer que o frete "muda pouco": perto de R$ 110 em cartas o Mini Envios sai
// das opções, e o mais barato passa a ser o PAC.
export const ENVELOPE_NOTE = "As cartas vão juntas, com um frete só.";

/** Só cartas avulsas comuns, e poucas: sem selado, sem acessório e sem graduada, que a loja pode embalar de outro jeito. */
export function shipsInOneEnvelope(lines: Pick<CartLine, "kind" | "meta" | "qty">[]): boolean {
  const cards = lines.reduce((sum, l) => sum + l.qty, 0);
  return (
    cards > 0 &&
    cards <= MAX_ENVELOPE_CARDS &&
    lines.every((l) => l.kind === "single" && !l.meta.split(" · ").some(isGradedCondition))
  );
}

/** Se o carrinho troca "Faltam R$ N para o frete grátis" pela frase do envelope. */
export function showsEnvelopeNote(lines: Pick<CartLine, "kind" | "meta" | "qty">[], missingCents: number): boolean {
  return missingCents >= NEAR_FREE_CENTS && shipsInOneEnvelope(lines);
}
