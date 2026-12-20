import type { OrderPackage } from "./api";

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
