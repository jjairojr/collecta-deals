import type { Order, OrderPackage } from "./api";

const kg = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 3 });

/** "envelope 16×4×24 cm, 0,20 kg"; com mais de um igual, "2× caixa 12×16×9 cm, 0,90 kg cada". */
export function packageLabel(p: OrderPackage): string {
  const what = `${p.envelope ? "envelope" : "caixa"} ${p.width}×${p.height}×${p.length} cm, ${kg.format(p.weightKG)} kg`;
  return p.quantity > 1 ? `${p.quantity}× ${what} cada` : what;
}

/** As linhas da etiqueta do pedido aberto, uma por pacote. Vazio: sem transportadora. */
export function packageLines(packages: OrderPackage[] | undefined): string[] {
  return (packages ?? []).map(packageLabel);
}

/** Teto do valor declarado na etiqueta, em centavos: R$ 111,80 (decisão do Jairo, lote 273). */
export const DECLARED_CAP_CENTS = 11180;

/**
 * Quanto declarar na etiqueta, em reais: o que o cliente pagou pelos itens, já sem o
 * desconto e sem o frete, até R$ 111,80. Sem pacote (retirada, juntar, cofre), nada.
 */
export function declaredBRL(o: Pick<Order, "totals" | "packages">): number | undefined {
  if (!o.packages?.length) {
    return undefined;
  }
  const paid = Math.round(o.totals.itemsBRL * 100) - Math.round((o.totals.discountBRL ?? 0) * 100);
  return Math.min(Math.max(paid, 0), DECLARED_CAP_CENTS) / 100;
}

/** "111,80": o que o botão copia, pronto para colar no Melhor Envio. Vazio quando não há etiqueta. */
export function declaredValue(o: Pick<Order, "totals" | "packages">): string {
  const v = declaredBRL(o);
  return v === undefined ? "" : v.toFixed(2).replace(".", ",");
}

/** "declarar R$ 111,80". Vazio quando não há etiqueta. */
export function declaredLabel(o: Pick<Order, "totals" | "packages">): string {
  const v = declaredValue(o);
  return v ? `declarar R$ ${v}` : "";
}
