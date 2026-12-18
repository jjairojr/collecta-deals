// Lote 258 B: o cofre ("Guardar no meu cofre") no site. A regra de quem pode guardar mora
// só no servidor (internal/cofre, Config.Offer). O site lê dela o que GET /cofre manda
// (enabled, kinds, minOrderBRL, keepDays) e não copia número nenhum.

/** O que o carrinho precisa do GET /api/storefront/cofre. */
export interface CofreRules {
  enabled: boolean;
  keepDays: number;
  kinds: string[];
  minOrderBRL: number;
}

/** Lê a resposta do GET /api/cofre. Resposta sem `enabled` ou sem `kinds` vira null: sem caixa. */
export function cofreRules(data: unknown): CofreRules | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (typeof d.enabled !== "boolean" || !Array.isArray(d.kinds)) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return {
    enabled: d.enabled,
    keepDays: Math.max(0, Math.floor(num(d.keepDays))),
    kinds: d.kinds.filter((k): k is string => typeof k === "string"),
    minOrderBRL: Math.max(0, num(d.minOrderBRL)),
  };
}

/** Linha do carrinho, só o que a regra olha. `price` é o preço no Pix, em centavos. */
export interface CofreLine {
  kind?: string;
  price: number;
  qty: number;
}

/**
 * Base do mínimo, igual à do servidor (resolveLines → pixBRL): soma dos itens a preço de
 * Pix, sem frete, sem cupom e sem o preço no cartão. Em centavos.
 */
export function cofrePixCents(lines: readonly CofreLine[]): number {
  return lines.reduce((s, l) => s + Math.round(l.price) * l.qty, 0);
}

/**
 * B2: a caixa "GUARDE NO SEU COFRE" aparece só quando o cofre está ligado, todo item tem o
 * tipo em `kinds` (carta avulsa é "single"; o kit já vem com o tipo do produto base; linha
 * sem tipo conta como avulsa, como no servidor) e o valor no Pix chega ao `minOrderBRL`.
 * Assim o carrinho não mostra a caixa onde a cotação do checkout não oferece o cofre.
 */
export function cofreBoxShows(rules: CofreRules | null, lines: readonly CofreLine[]): boolean {
  if (!rules || !rules.enabled || lines.length === 0) return false;
  if (!lines.every((l) => rules.kinds.includes(l.kind || "single"))) return false;
  return rules.minOrderBRL <= 0 || cofrePixCents(lines) >= Math.round(rules.minOrderBRL * 100);
}

/** O texto da caixa, do Designer (lote 258). Sem o prazo do servidor, fica sem o "até N dias". */
export function cofreBoxText(keepDays: number): { lead: string; choice: string; rest: string } {
  return {
    lead: "Vai comprar mais depois? Escolha ",
    choice: "Guardar no meu cofre",
    rest:
      keepDays > 0
        ? ` na entrega: a loja guarda até ${keepDays} dias e você envia tudo junto, com um frete só.`
        : " na entrega: a loja guarda e você envia tudo junto, com um frete só.",
  };
}
