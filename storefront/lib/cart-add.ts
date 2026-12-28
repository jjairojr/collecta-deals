import { brl } from "@/lib/format";
import type { CartLine, CartPrice } from "@/lib/types";

// A linha é o item do estoque (sku), como o servidor confere o pedido
// (internal/api/orders.go, resolveLines). O texto da carta não entra: quando a
// loja corrige a coleção, a mesma carta virava duas linhas e travava o checkout.
export function lineKey(l: Pick<CartLine, "sku">): string {
  return l.sku;
}

/**
 * Unidades por linha que o servidor aceita (internal/api/orders.go, maxLineQty).
 * Acima disso a cotação do frete e o pedido são recusados, então o carrinho para aqui.
 */
export const MAX_LINE_QTY = 99;

/** O máximo que uma linha aceita: o estoque, até o teto do servidor. */
export function lineCap(stock?: number): number {
  return Math.min(stock ?? MAX_LINE_QTY, MAX_LINE_QTY);
}

/**
 * Item que esgotou dentro do carrinho. A linha fica guardada com estoque 0 e a
 * quantidade pedida: a tela diz qual é, e ela volta se o estoque voltar. Fora do
 * total, do frete e do pedido.
 */
export function isSoldOut(l: Pick<CartLine, "stock">): boolean {
  return l.stock === 0;
}

const unitsIn = (l: CartLine) => (isSoldOut(l) ? 0 : l.qty);

/** The cart after adding qty of a line, capped by its stock and by MAX_LINE_QTY. */
export function addLine(lines: CartLine[], line: Omit<CartLine, "qty">, qty = 1): CartLine[] {
  const key = lineKey(line);
  const cap = lineCap(line.stock);
  if (cap === 0) {
    return lines.map((l) => (lineKey(l) === key ? { ...line, qty: l.qty } : l));
  }
  if (lines.some((l) => lineKey(l) === key)) {
    return lines.map((l) =>
      lineKey(l) === key ? { ...line, qty: Math.min(unitsIn(l) + qty, cap) } : l,
    );
  }
  return [...lines, { ...line, qty: Math.min(qty, cap) }];
}

/**
 * COMPRAR AGORA (lote 111): a linha fica com a maior entre o que já está no carrinho e
 * qty, dentro do estoque. Não soma e não diminui; os outros itens ficam como estão.
 */
export function atLeastLine(lines: CartLine[], line: Omit<CartLine, "qty">, qty = 1): CartLine[] {
  const key = lineKey(line);
  const cap = lineCap(line.stock);
  if (cap === 0) {
    return lines.map((l) => (lineKey(l) === key ? { ...line, qty: l.qty } : l));
  }
  if (lines.some((l) => lineKey(l) === key)) {
    return lines.map((l) =>
      lineKey(l) === key ? { ...line, qty: Math.min(Math.max(unitsIn(l), qty), cap) } : l,
    );
  }
  return [...lines, { ...line, qty: Math.min(qty, cap) }];
}

/** O carrinho com o estoque conferido agora: quem acabou fica marcado, o resto desce ao que há. */
export function capLines(lines: CartLine[], stock: Record<string, number>): CartLine[] {
  const next = lines.map((l) => {
    const left = stock[l.sku];
    if (left === undefined) {
      return l;
    }
    const qty = left > 0 ? Math.min(l.qty, left) : l.qty;
    return left === l.stock && qty === l.qty ? l : { ...l, stock: left, qty };
  });
  // Nada mudou: o mesmo carrinho, para não cotar o frete de novo.
  return next.some((l, i) => l !== lines[i]) ? next : lines;
}

/**
 * #409 (ACEITE b): esse estoque muda o carrinho? Se não muda, o capLines devolve o mesmo
 * carrinho, a cotação não roda de novo e quem esperava por ela tem que encerrar ali.
 */
export function capChanges(lines: CartLine[], stock: Record<string, number>): boolean {
  return capLines(lines, stock) !== lines;
}

/** O que mudou no carrinho com esse estoque, em uma frase por item. Nulo se nada mudou. */
export function stockNotice(lines: CartLine[], stock: Record<string, number>): string | null {
  const gone = lines.filter((l) => stock[l.sku] === 0);
  const cut = lines.filter((l) => stock[l.sku] > 0 && stock[l.sku] < l.qty);
  const parts = [
    ...(gone.length === 1 ? [`${gone[0].name} esgotou e saiu do total.`] : []),
    ...(gone.length > 1 ? [`${gone.length} itens esgotaram e saíram do total.`] : []),
    ...cut.map((l) => `Só ${stock[l.sku] === 1 ? "restou" : "restaram"} ${stock[l.sku]} de ${l.name}. Ajustamos a quantidade.`),
  ];
  return parts.length > 0 ? parts.join(" ") : null;
}

/**
 * G1230: as linhas cujo preço guardado não é o de hoje, com o preço novo no formato
 * do `reprice`. Linha sem preço na resposta (rota de antes, item que saiu) fica como está.
 */
export function priceChanges(
  lines: CartLine[],
  prices: Record<string, CartPrice>,
): Record<string, { price: number; cardPrice: number }> {
  const changed: Record<string, { price: number; cardPrice: number }> = {};
  for (const l of lines) {
    const now = prices[l.sku];
    if (!now || !Number.isInteger(now.price) || now.price <= 0) {
      continue;
    }
    const card = Number.isInteger(now.cardPrice) && (now.cardPrice as number) > 0 ? (now.cardPrice as number) : now.price;
    if (now.price !== l.price || card !== (l.cardPrice ?? l.price)) {
      changed[l.sku] = { price: now.price, cardPrice: card };
    }
  }
  return changed;
}

/**
 * O aviso do preço novo (texto da Designer, G1230). Só conta quem mudou no Pix, o
 * preço que a tela mostra; o cartão que mudou sozinho troca sem aviso. Nulo se nada.
 */
export function priceNotice(lines: CartLine[], changed: Record<string, { price: number }>): string | null {
  const pix = lines.filter((l) => changed[l.sku] && changed[l.sku].price !== l.price);
  if (pix.length === 1) {
    const l = pix[0];
    return `O preço de ${l.title ?? l.name} mudou desde a sua última visita: agora ${brl(changed[l.sku].price)} no Pix. O total já está atualizado.`;
  }
  if (pix.length > 1) {
    return `${pix.length} preços mudaram desde a sua última visita. O total já está atualizado.`;
  }
  return null;
}

/**
 * How many units adding really puts in the cart: less than qty when the stock
 * cuts part of it, 0 at the cap. A kit counts as one unit of its line.
 */
export function addedUnits(lines: CartLine[], line: Omit<CartLine, "qty">, qty = 1): number {
  return Math.max(0, units(addLine(lines, line, qty)) - units(lines));
}

/** O mesmo para o COMPRAR AGORA (atLeastLine): 0 quando o carrinho já tinha o bastante. */
export function ensuredUnits(lines: CartLine[], line: Omit<CartLine, "qty">, qty = 1): number {
  return Math.max(0, units(atLeastLine(lines, line, qty)) - units(lines));
}

const units = (ls: CartLine[]) => ls.reduce((n, l) => n + unitsIn(l), 0);

const KINDS = ["single", "sealed", "accessory"];

function isSavedLine(l: unknown): l is CartLine {
  if (typeof l !== "object" || l === null) {
    return false;
  }
  const line = l as Record<string, unknown>;
  const text = (v: unknown) => typeof v === "string" && v !== "";
  const whole = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
  const optional = (v: unknown, ok: (v: unknown) => boolean) => v === undefined || ok(v);
  return (
    text(line.sku) &&
    text(line.name) &&
    typeof line.slug === "string" &&
    typeof line.meta === "string" &&
    typeof line.seller === "string" &&
    KINDS.includes(line.kind as string) &&
    whole(line.price) &&
    whole(line.qty) &&
    line.qty !== 0 &&
    optional(line.stock, whole) &&
    optional(line.cardPrice, whole) &&
    optional(line.shipsFrom, (v) => typeof v === "string") &&
    optional(line.imageURL, (v) => typeof v === "string") &&
    optional(line.title, (v) => typeof v === "string")
  );
}

/**
 * O carrinho guardado no navegador. Linha quebrada fica de fora, sem derrubar a
 * página, e o mesmo item em duas linhas vira uma, com os dados da mais nova.
 */
export function savedCart(raw: string | null): CartLine[] {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "[]");
  } catch {
    return [];
  }
  if (!Array.isArray(saved)) {
    return [];
  }
  return saved
    .filter(isSavedLine)
    .reduce<CartLine[]>((lines, { qty, ...line }) => {
      if (isSoldOut(line)) {
        return [...lines.filter((l) => lineKey(l) !== lineKey(line)), { ...line, qty }];
      }
      return addLine(lines, line, qty);
    }, [])
    .filter((l) => l.qty > 0);
}
