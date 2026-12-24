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

// --- B1 (checkout) e B3 (/conta/cofre) ---

const DIA_MS = 24 * 60 * 60 * 1000;
const DATA = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const DIA_MES = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit" });

/** "16/02/2027", no horário da loja. Data inválida ou vazia vira "". */
export function cofreData(d: Date | string | undefined): string {
  if (!d) return "";
  const t = typeof d === "string" ? new Date(d) : d;
  return Number.isNaN(t.getTime()) || t.getUTCFullYear() < 2000 ? "" : DATA.format(t);
}

/** "18/12", para "guardado em". */
export function cofreDiaMes(d: string): string {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) || t.getUTCFullYear() < 2000 ? "" : DIA_MES.format(t);
}

/** A data limite de quem guarda hoje: hoje + keepDays (o servidor conta do pagamento). */
export function cofreAte(keepDays: number, agora: Date = new Date()): string {
  return keepDays > 0 ? cofreData(new Date(agora.getTime() + keepDays * DIA_MS)) : "";
}

/** A linha do cartão do cofre no checkout (Designer, lote 258). */
export function cofreCardLine(keepDays: number, agora: Date = new Date()): string {
  const ate = cofreAte(keepDays, agora);
  if (ate) return `Sem frete agora. A loja guarda até ${ate}.`;
  return keepDays > 0 ? `Sem frete agora. A loja guarda por até ${keepDays} dias.` : "Sem frete agora.";
}

/** Com o cofre escolhido, no lugar do bloco do endereço. */
export const COFRE_SEM_ENDERECO = "Agora não precisa. Você informa o endereço quando enviar o cofre.";

/** A nota do cartão escolhido. `minLabel` vazio (sem frete grátis): sem a última parte. */
export function cofreNota(minLabel: string): { antes: string; forte: string; depois: string } {
  return {
    antes: "Junte esta compra com as próximas e envie tudo de uma vez pela sua conta, em ",
    forte: "Meu cofre",
    depois: minLabel
      ? `. Você paga o frete só quando enviar, um para tudo. Nesse envio, se o cofre somar ${minLabel} ou mais no Pix, o frete mais barato sai grátis.`
      : ". Você paga o frete só quando enviar, um para tudo.",
  };
}

/** Revisão e página do pedido: "Guardar no meu cofre até 16/02/2027". */
export function cofreAteTexto(ate: string): string {
  return ate ? `Guardar no meu cofre até ${ate}` : "Guardar no meu cofre";
}

export interface CofreItem {
  name: string;
  meta?: string;
  kind?: string;
  qty: number;
  unitBRL: number;
  imageURL?: string;
}

export interface CofrePedido {
  id: string;
  number: number;
  lines: CofreItem[];
  pixBRL: number;
  paidAt: string;
  until: string;
  daysKept: number;
  /** O maior dia de aviso já alcançado (um dos warnDays), ou 0. */
  warning: number;
  overdue: boolean;
  itemCount: number;
}

/** O GET /api/cofre inteiro, para o checkout e para /conta/cofre. */
export interface CofreView {
  enabled: boolean;
  keepDays: number;
  warnDays: number[];
  freeShippingMinBRL: number;
  pixBRL: number;
  orders: CofrePedido[];
  missingForFreeBRL: number | null;
  pendingShip: { id: string; number: number } | null;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Lê a resposta do GET /api/cofre. Sem `enabled` ou sem `orders`, null. */
export function cofreView(data: unknown): CofreView | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  if (typeof d.enabled !== "boolean" || !Array.isArray(d.orders)) return null;
  const orders: CofrePedido[] = [];
  for (const raw of d.orders) {
    if (!raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    const lines: CofreItem[] = (Array.isArray(o.lines) ? o.lines : [])
      .filter((l): l is Record<string, unknown> => !!l && typeof l === "object")
      .map((l) => ({
        name: str(l.name),
        meta: str(l.meta) || undefined,
        kind: str(l.kind) || undefined,
        qty: Math.max(0, Math.floor(num(l.qty))),
        unitBRL: num(l.unitBRL),
        imageURL: str(l.imageURL) || undefined,
      }));
    orders.push({
      id: str(o.id),
      number: Math.floor(num(o.number)),
      lines,
      pixBRL: num(o.pixBRL),
      paidAt: str(o.paidAt),
      until: str(o.until),
      daysKept: Math.floor(num(o.daysKept)),
      warning: Math.floor(num(o.warning)),
      overdue: o.overdue === true,
      itemCount: Math.floor(num(o.itemCount)) || lines.reduce((s, l) => s + l.qty, 0),
    });
  }
  const p = d.pendingShip as Record<string, unknown> | undefined;
  return {
    enabled: d.enabled,
    keepDays: Math.max(0, Math.floor(num(d.keepDays))),
    warnDays: (Array.isArray(d.warnDays) ? d.warnDays : []).filter((w): w is number => typeof w === "number" && w > 0),
    freeShippingMinBRL: Math.max(0, num(d.freeShippingMinBRL)),
    pixBRL: num(d.pixBRL),
    orders,
    missingForFreeBRL: typeof d.missingForFreeBRL === "number" ? Math.max(0, d.missingForFreeBRL) : null,
    pendingShip: p && typeof p === "object" && str(p.id) ? { id: str(p.id), number: Math.floor(num(p.number)) } : null,
  };
}

/** O aviso da faixa no topo de /conta/cofre: o pedido mais urgente, ou null. */
export interface CofreAviso {
  tom: "vencido" | "ultimo" | "primeiro";
  texto: string;
}

/**
 * Avisos só na tela (decisão do Jairo). Vencido primeiro; depois o aviso mais alto já
 * alcançado. O último dos warnDays é rosa, os de antes âmbar. Os dias que faltam vêm de
 * keepDays − aviso, nunca de número escrito aqui.
 */
export function cofreAviso(v: CofreView): CofreAviso | null {
  const vencido = v.orders.find((o) => o.overdue);
  if (vencido) {
    return {
      tom: "vencido",
      texto: `O pedido #${vencido.number} passou da data limite (${cofreData(vencido.until)}). Fale com a gente no WhatsApp para combinar o envio.`,
    };
  }
  const avisado = v.orders.filter((o) => o.warning > 0).sort((a, b) => b.warning - a.warning || a.number - b.number)[0];
  if (!avisado) return null;
  const ultimo = Math.max(...v.warnDays, avisado.warning);
  const faltam = Math.max(0, v.keepDays - avisado.warning);
  return {
    tom: avisado.warning >= ultimo ? "ultimo" : "primeiro",
    texto: `${faltam === 1 ? "Falta 1 dia" : `Faltam ${faltam} dias`} para a data limite. Envie até ${cofreData(avisado.until)} o pedido #${avisado.number}.`,
  };
}

/** A data limite mais próxima entre os pedidos guardados. */
export function cofreProxima(v: CofreView): string {
  const datas = v.orders.map((o) => o.until).filter((u) => cofreData(u));
  datas.sort((a, b) => new Date(a).getTime() - new Date(b).getTime());
  return datas.length ? cofreData(datas[0]) : "";
}

/** "4 itens em 2 pedidos". */
export function cofreContagem(v: CofreView): string {
  const itens = v.orders.reduce((s, o) => s + o.itemCount, 0);
  const pedidos = v.orders.length;
  return `${itens} ${itens === 1 ? "item" : "itens"} em ${pedidos} ${pedidos === 1 ? "pedido" : "pedidos"}`;
}

/** Erros do envio do cofre (contrato do PR A). */
export function cofreErro(error: unknown): "mudou" | "login" | "vazio" | null {
  if (error === "cofre_mudou" || error === "shipping_changed") return "mudou";
  if (error === "login_obrigatorio") return "login";
  if (error === "cofre_vazio") return "vazio";
  return null;
}

/** A linha de baixo do item no cartão do pedido: "Japonês · NM" e "2 unidades" quando passa de 1. */
export function cofreItemMeta(item: Pick<CofreItem, "meta" | "qty">): string {
  return [item.meta ?? "", item.qty > 1 ? `${item.qty} unidades` : ""].filter(Boolean).join(" · ");
}

/** A barra do frete grátis no resumo (a mesma do carrinho). Null: sem frete grátis configurado. */
export function cofreBarra(v: Pick<CofreView, "pixBRL" | "freeShippingMinBRL" | "missingForFreeBRL">): {
  liberado: boolean;
  faltaBRL: number;
  pct: number;
} | null {
  if (v.freeShippingMinBRL <= 0 || v.missingForFreeBRL === null) return null;
  const pct = Math.max(0, Math.min(100, Math.round((v.pixBRL / v.freeShippingMinBRL) * 100)));
  return { liberado: v.missingForFreeBRL <= 0, faltaBRL: v.missingForFreeBRL, pct: v.missingForFreeBRL <= 0 ? 100 : pct };
}

/** O botão do envio: frete 0 libera na hora; com frete, o pagamento. */
export function cofreBotao(precoBRL: number | null, metodo: "pix" | "card", enviando: boolean): string {
  if (enviando) return precoBRL ? (metodo === "pix" ? "GERANDO O PIX..." : "ABRINDO PAGAMENTO...") : "ENVIANDO...";
  if (precoBRL === null) return "ENVIAR MEU COFRE";
  if (precoBRL <= 0) return "CONFIRMAR O ENVIO";
  return metodo === "pix" ? "PAGAR O FRETE COM PIX" : "PAGAR O FRETE NO CARTAO";
}
