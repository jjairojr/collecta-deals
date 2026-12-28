import type { CardForm } from "@/lib/card-in-site";
import { savedCartOrder } from "@/lib/cart-order";
import type { SitePix } from "@/lib/pix-in-site";
import type { CartLine, ProductKind } from "@/lib/types";

export type OrderStatus =
  | "pending"
  | "paid"
  | "failed"
  | "expired"
  | "cancelled"
  | "oversold"
  | "shipped"
  | "delivered"
  | "refunded"
  // Lote 258: pago e guardado no cofre da conta, até vaultUntil.
  | "vault";

export const PICKUP_SERVICE_ID = -1;
export const JOIN_SERVICE_ID = -2;
/** Lote 258: "Guardar no meu cofre". Só vem na cotação com o cofre ligado e conta logada. */
export const VAULT_SERVICE_ID = -3;

// O nome da retirada no GA. Não é texto de tela: trocar parte o histórico em dois.
export const PICKUP_TIER = "Retirada em mãos";

// G903: o nome do "juntar" no GA, fixo. O número do pedido fica só na tela.
export const JOIN_TIER = "Junto com outro pedido";

/**
 * O `shipping_tier` do add_shipping_info. Retirada e "juntar" vão com nome fixo:
 * o número do pedido que vai junto nunca sai para o GA. Frete e cofre levam o texto da tela.
 */
export function measuredTier(mode: string, label: string): string {
  if (mode === "pickup") {
    return PICKUP_TIER;
  }
  if (mode === "join") {
    return JOIN_TIER;
  }
  return label;
}

export function isPickup(serviceID: number): boolean {
  return serviceID === PICKUP_SERVICE_ID;
}

export function isJoin(serviceID: number): boolean {
  return serviceID === JOIN_SERVICE_ID;
}

export function isVault(serviceID: number): boolean {
  return serviceID === VAULT_SERVICE_ID;
}

export interface ShippingOption {
  serviceID: number;
  name: string;
  company: string;
  priceBRL: number;
  deliveryDays: number;
  /** What the carrier charges when the store pays the freight. */
  quotedBRL?: number;
}

export interface Buyer {
  name: string;
  email: string;
  phone: string;
  cpf: string;
}

export interface Address {
  cep: string;
  street: string;
  number: string;
  complement: string;
  district: string;
  city: string;
  state: string;
}

export interface OrderLineInput {
  sku: string;
  qty: number;
  unitCents: number;
  cardCents: number;
}

export interface PublicOrderLine {
  /** Só vem quando dá para comprar de novo (lote 242). Ausente no servidor antigo. */
  sku?: string;
  /** G1434: o slug do produto na hora da compra (o servidor grava ao criar o pedido). Pedido antigo vem sem. */
  slug?: string;
  name: string;
  meta?: string;
  kind: ProductKind;
  qty: number;
  unitBRL: number;
  imageURL?: string;
  shipsFrom?: string;
}

export interface PublicOrder {
  id: string;
  number: number;
  status: OrderStatus;
  lines: PublicOrderLine[];
  totals: { itemsBRL: number; shippingBRL: number; discountBRL: number; totalBRL: number };
  // promo: o código promocional, que pode ir ao GA (G1445). O da carteira vem sem a marca.
  coupons?: { code: string; valueBRL: number; promo?: boolean }[];
  shipping: {
    serviceID: number;
    serviceName: string;
    company: string;
    priceBRL: number;
    deliveryDays: number;
  };
  trackingCode?: string;
  initPoint?: string;
  /** Um envio do cartão ainda pode cobrar. Ausente no servidor antigo. */
  cardOpen?: boolean;
  /** O Mercado Pago respondeu que está analisando esse envio. */
  cardReview?: boolean;
  /** Recusado, e os itens continuam reservados até o prazo do pedido. */
  held?: boolean;
  /** A última recusa foi do cartão no site, que soltou a reserva: tentar de novo só pelo
   *  cartão do site, que confere o estoque antes de cobrar (lote 121). */
  siteRefusal?: boolean;
  /** O cartão do site para tentar de novo nesta página; sem ele, a página manda ao carrinho. */
  cardForm?: CardForm;
  /** Cancelado porque o pedido anterior do mesmo comprador, com este número, foi pago. */
  replacedBy?: number;
  /** Cancelado porque o mesmo comprador fez depois o pedido com este número (lote 172).
   *  Só o número: a resposta não traz link nem dado do pedido novo. Ausente ou 0 = não trocado. */
  supersededBy?: number;
  expiresAt: string;
  firstName: string;
  /** Só o primeiro nome de quem recebe, quando é outra pessoa: a página abre só com o link. */
  recipientFirstName?: string;
  createdAt: string;
  paymentMethod?: "pix" | "card";
  pix?: SitePix;
  /** Lote 258: guardado no cofre, com a data limite. Ausente fora do cofre. */
  vaultUntil?: string;
  /** Lote 258: já saiu do cofre, no envio do pedido com este número. */
  vaultShipOrder?: number;
  /** Lote 258: este pedido é só o frete do "Enviar meu cofre", com os pedidos que ele leva. */
  vaultShip?: number[];
  /** Lote 257: o link para avaliar ("/avaliar/<token>"), só quando o pedido já pode ser avaliado. */
  reviewPath?: string;
  /** Lote 257: o cliente já avaliou este pedido. */
  reviewed?: boolean;
}

export interface LineProblem {
  sku: string;
  unitCents?: number;
  cardCents?: number;
  available: number;
}

export interface CheckoutError {
  error: string;
  message?: string;
  lines?: LineProblem[];
  services?: ShippingOption[];
  /** A transportadora não respondeu (lote 37): os fretes vêm sem ela, só com retirada e juntar. */
  carriersFailed?: boolean;
  /** Lote 177 (promo_changed): os SKUs do carrinho que ainda são novidade, pela hora do servidor. */
  eligibleSkus?: unknown;
  /** G1086 (previous_order_active): o número do pedido anterior que acabou de ser pago. */
  previousOrder?: unknown;
}

export const UFS = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG",
  "PA", "PB", "PR", "PE", "PI", "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
];

export function digits(s: string): string {
  return s.replace(/\D/g, "");
}

export function maskCPF(s: string): string {
  const d = digits(s).slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

/**
 * G1312: o celular da Revisão quebra, se precisar, só depois do DDD: "(11)" e "99999-9999",
 * cada um inteiro. Sem DDD no começo, uma parte só.
 */
export function phoneParts(phone: string): string[] {
  const m = phone.match(/^(\S*\(\d{2}\)) (.+)$/);
  return m ? [m[1], m[2]] : [phone];
}

/** O CPF para conferir na Revisão sem o número inteiro na tela: só os 2 últimos blocos (G1161). */
export function hiddenCPF(s: string): string {
  const d = digits(s);
  return d.length === 11 ? `***.***.${d.slice(6, 9)}-${d.slice(9)}` : "";
}

export function maskCEP(s: string): string {
  const d = digits(s).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

function nationalPhone(d: string): string {
  if (d.length <= 2) {
    return d;
  }
  if (d.length <= 6) {
    return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  }
  if (d.length <= 10) {
    return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  }
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** `next` é `prev` com um número a mais: a pessoa digitou, não colou. */
function oneMoreDigit(prev: string, next: string): boolean {
  if (next.length !== prev.length + 1) {
    return false;
  }
  let i = 0;
  while (i < prev.length && prev[i] === next[i]) {
    i++;
  }
  return next.slice(i + 1) === prev.slice(i);
}

/**
 * O celular com DDD, sem o 55 do país. `prev` é o que estava no campo.
 *
 * O 55 também é DDD (Santa Maria, RS). Colado ou vindo da conta, 12 ou 13 números
 * começando por 55 são país + DDD + número. Digitado, um a um, "(55) 99345-6789" com um
 * número a mais parece o fixo de outro DDD: aí o campo mostra o número a mais e espera,
 * sem trocar o que a pessoa escreveu. Com "+" não há dúvida, e o +55 fica à vista até
 * o número terminar.
 */
export function maskPhone(s: string, prev = ""): string {
  const all = digits(s);
  const plus = s.trim().startsWith("+") && "55".startsWith(all.slice(0, 2));
  if (!plus && !all.startsWith("55")) {
    return nationalPhone(all.slice(0, 11));
  }
  const d = all.slice(0, 13);
  const rest = d.slice(2);
  const landline = /^..[2-5]/.test(rest);
  const typed = oneMoreDigit(digits(prev), d);
  if (d.length === 13 || (d.length === 12 && (!typed || (landline && (plus || d[2] !== "9"))))) {
    return nationalPhone(rest);
  }
  if (plus) {
    return `+${d.slice(0, 2)}${rest ? ` ${nationalPhone(rest)}` : ""}`;
  }
  return nationalPhone(d);
}

export function validCPF(s: string): boolean {
  const d = digits(s);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) {
    return false;
  }
  const check = (n: number) => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += Number(d[i]) * (n + 1 - i);
    }
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return check(9) === Number(d[9]) && check(10) === Number(d[10]);
}

export function validEmail(s: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim());
}

export function validateBuyer(b: Buyer): Partial<Record<keyof Buyer, string>> {
  const errors: Partial<Record<keyof Buyer, string>> = {};
  if (b.name.trim().split(/\s+/).filter(Boolean).length < 2) {
    errors.name = "Digite nome e sobrenome";
  }
  if (!validEmail(b.email)) {
    errors.email = "E-mail incompleto";
  }
  const phone = digits(b.phone);
  if (phone.length < 10) {
    errors.phone = "Celular com DDD";
  } else if (phone.length > 11 || (phone.length === 11 && phone[2] !== "9")) {
    // Com 11 números é celular, e o primeiro depois do DDD é 9. Pega o número que já
    // ficou cortado no preenchimento automático do navegador: "(55) 62999-9988".
    errors.phone = "Confira o celular";
  }
  if (!validCPF(b.cpf)) {
    errors.cpf = "CPF não confere";
  }
  return errors;
}

/** Quem recebe, quando é outra pessoa; "" quando o campo está vazio ou repete o nome de quem compra. */
export function otherRecipient(recipient: string, buyerName: string): string {
  const clean = (s: string) => s.trim().replace(/\s+/g, " ");
  const name = clean(recipient);
  return name.toLocaleLowerCase("pt-BR") === clean(buyerName).toLocaleLowerCase("pt-BR") ? "" : name;
}

export function validateAddress(a: Address): Partial<Record<keyof Address, string>> {
  const errors: Partial<Record<keyof Address, string>> = {};
  if (digits(a.cep).length !== 8) {
    errors.cep = "Digite o CEP, com 8 números";
  }
  if (!a.street.trim()) {
    errors.street = "Falta a rua";
  }
  if (!a.number.trim()) {
    errors.number = "Falta o número";
  }
  if (!a.district.trim()) {
    errors.district = "Falta o bairro";
  }
  if (!a.city.trim()) {
    errors.city = "Falta a cidade";
  }
  if (!UFS.includes(a.state)) {
    errors.state = "Escolha o estado";
  }
  return errors;
}

export interface CEPResult {
  street: string;
  district: string;
  city: string;
  state: string;
}

interface ViaCEP {
  erro?: boolean;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
}

export async function lookupCEP(cep: string): Promise<CEPResult | null> {
  const d = digits(cep);
  if (d.length !== 8) {
    return null;
  }
  try {
    const res = await fetch(`https://viacep.com.br/ws/${d}/json/`);
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as ViaCEP;
    if (data.erro) {
      return null;
    }
    return {
      street: data.logradouro ?? "",
      district: data.bairro ?? "",
      city: data.localidade ?? "",
      state: data.uf ?? "",
    };
  } catch {
    return null;
  }
}

export function orderLines(lines: CartLine[]): OrderLineInput[] {
  return lines.map((l) => ({ sku: l.sku, qty: l.qty, unitCents: l.price, cardCents: l.cardPrice ?? l.price }));
}

export function cents(brl: number): number {
  return Math.round(brl * 100);
}

/** Falta estoque de algum item do carrinho (G1443: de todos ou de parte). `stock` é o que o servidor achou de cada um. */
export class OutOfStock extends Error {
  readonly stock: Record<string, number>;

  constructor(lines: LineProblem[]) {
    super("out_of_stock");
    this.stock = stockFromLines(lines);
  }
}

/**
 * A transportadora não respondeu: o servidor devolve 200 só com retirada e juntar e
 * carriersFailed. A tela trata como falha da cotação ("tentar de novo"), não como CEP
 * sem frete, que culparia o cliente.
 */
export class CarriersFailed extends Error {
  constructor() {
    super("carriers_failed");
  }
}

export function isOutOfStock(err: unknown): err is OutOfStock {
  return err instanceof OutOfStock;
}

export function stockFromLines(lines: LineProblem[]): Record<string, number> {
  return Object.fromEntries(lines.map((l) => [l.sku, l.available]));
}

// O que o servidor diz ao recusar o pedido (internal/api/orders.go), em texto de
// tela. O que não está aqui é recado de sistema e não aparece para o cliente.
const ORDER_ERRORS: Record<string, string> = {
  "nome inválido": "Confira o nome em Seus dados.",
  "e-mail inválido": "Confira o e-mail em Seus dados.",
  "telefone inválido": "Confira o celular em Seus dados.",
  "cpf inválido": "Confira o CPF em Seus dados.",
  "cep inválido": "Confira o CEP da entrega.",
  "endereço incompleto": "Complete o endereço de entrega.",
  "uf inválida": "Confira o estado da entrega.",
  "cupom exige login": "Entre na sua conta para usar cupons.",
  "pagamento indisponível no momento": "O pagamento está fora do ar agora. Tente de novo em instantes ou feche pelo WhatsApp.",
  // G1176: os 2 que caíam no texto genérico (coupons.go, 502; orders.go e cofre.go, 400).
  "cupons indisponíveis no momento":
    "Não conseguimos conferir seus cupons agora. Nada foi cobrado. Tente de novo ou siga sem eles: em Pagamento, toque em Alterar e tire os cupons.",
  "forma de pagamento inválida": "Escolha Pix ou cartão de novo e tente outra vez. Nada foi cobrado.",
  // Lote 122: o servidor responde com estes códigos em vez de texto puro. Criar o
  // pedido nunca cobra: "Nada foi cobrado" vale nos dois.
  checkout_indisponivel: "Os pedidos pelo site estão pausados. Nada foi cobrado. Feche pelo WhatsApp ou volte depois.",
  erro_interno: "Não conseguimos criar o pedido. Nada foi cobrado. Tente de novo ou feche pelo WhatsApp.",
  // G1190: recusas do carrinho (orders.go, resolveLines) e dos cupons (coupons.go,
  // normalizeCouponIDs). Textos do Designer (design.md, 13ª volta).
  "carrinho vazio": "Seu carrinho está vazio. Nada foi cobrado. Volte ao carrinho e escolha os itens.",
  "item repetido ou sem sku": "Seu carrinho mudou. Nada foi cobrado. Volte ao carrinho, confira os itens ou feche pelo WhatsApp.",
  "cupom inválido": "Um cupom não veio certo. Nada foi cobrado. Em Pagamento, toque em Alterar, tire os cupons e escolha de novo.",
  "cupons demais": "Dá para usar até 20 cupons. Nada foi cobrado. Em Pagamento, toque em Alterar e tire alguns.",
};

// G1190: o servidor manda "quantidade inválida para <SKU>", com o SKU no fim; não dá para
// achar pela chave exata. Vale para 0 e para acima de 99 (maxLineQty), por isso o texto não
// cita o número.
const BAD_QTY_PREFIX = "quantidade inválida para ";
const BAD_QTY_TEXT = "Um item está com a quantidade errada. Nada foi cobrado. Volte ao carrinho e ajuste a quantidade.";

/**
 * O corpo da resposta da loja, ou vazio quando ele não é JSON (servidor antigo com texto
 * puro, página de erro da Vercel). Só um fetch que falhou de verdade é "sem conexão".
 */
export async function replyBody(res: Response): Promise<object> {
  const body: unknown = await res.json().catch(() => ({}));
  return body !== null && typeof body === "object" ? body : {};
}

// G1086: o servidor responde 409 previous_order_active quando o pedido anterior do mesmo
// comprador acabou de ser pago, com o número dele em previousOrder. Sem número válido, a
// frase sai sem ele.
export const PREVIOUS_ORDER_ACTIVE = "previous_order_active";
export const MY_ORDERS_PATH = "/conta/pedidos";

export function previousOrderPaidText(previousOrder?: unknown): string {
  const n = typeof previousOrder === "number" && Number.isInteger(previousOrder) && previousOrder > 0 ? ` #${previousOrder}` : "";
  return `Seu pedido${n} anterior acabou de ser pago. Veja em Meus pedidos.`;
}

export function orderErrorText(error?: string, previousOrder?: unknown): string {
  if (error === PREVIOUS_ORDER_ACTIVE) {
    return previousOrderPaidText(previousOrder);
  }
  if (error?.startsWith(BAD_QTY_PREFIX)) {
    return BAD_QTY_TEXT;
  }
  return ORDER_ERRORS[error ?? ""] ?? "Não foi possível criar o pedido. Tente de novo em instantes.";
}

export const ORDER_STORAGE_PREFIX = "collecta.purchase.";

/**
 * Cotação do frete pela rota pública do site (sem login): a mesma do checkout.
 * Uma chamada só daqui: quando o servidor reinicia, quem repete é a rota /api/frete
 * (G565, lib/backend.ts, lista REPETE), e a tela segue em CALCULANDO FRETE... até a
 * resposta final. Antes (G397) o navegador repetia; agora não, para não somar
 * tentativas. Valor, regra e opções do frete não mudam.
 *
 * G1431: leva o id do último pedido deste navegador (`ownOrderId`), para a cotação não
 * descontar a reserva do próprio Pix aberto. Sem id guardado, fica undefined e o JSON
 * não leva o campo.
 */
export async function quoteShipping(
  cep: string,
  lines: OrderLineInput[],
  paymentMethod: "pix" | "card",
): Promise<ShippingOption[]> {
  const ownOrderId = savedCartOrder()?.id;
  const res = await fetch("/api/frete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cep, lines, paymentMethod, ownOrderId }),
  });
  const data = (await res.json()) as { services?: ShippingOption[] } & Partial<CheckoutError>;
  if (data.error === "out_of_stock" && data.lines) {
    throw new OutOfStock(data.lines);
  }
  if (!res.ok) {
    throw new Error(data.error ?? "frete indisponível");
  }
  // G1443: desde a G1277 a cotação responde 200 com as faltas em `lines` quando só parte do
  // carrinho acabou, e o frete vem do que sobrou. É o mesmo corte do 409: o carrinho diminui,
  // o aviso aparece e a cotação roda de novo com o carrinho certo.
  if (data.lines && data.lines.length > 0) {
    throw new OutOfStock(data.lines);
  }
  if (data.carriersFailed === true) {
    throw new CarriersFailed();
  }
  return data.services ?? [];
}

/** Transportadora e serviço, sempre juntos: só ".Package" não diz que é a Jadlog. */
export function serviceLabel(company: string, service: string): string {
  return `${company} ${service}`.trim();
}

/** Só as transportadoras (sem retirada na loja nem "junto com outro pedido"). */
export function carriersOf(services: ShippingOption[]): ShippingOption[] {
  return services.filter((s) => s.serviceID >= 0);
}

/** Do frete mais barato ao mais caro, a ordem em que a tela mostra. */
export function cheapestFirst(carriers: ShippingOption[]): ShippingOption[] {
  return [...carriers].sort((a, b) => a.priceBRL - b.priceBRL);
}

// G649 (lote 200): antes do frete a retirada era o único cartão da tela, com GRÁTIS, e quem não
// é de Goiânia podia marcá-la sem querer. Até a cotação terminar ela é só uma linha de link;
// com entregas, CEP recusado ou erro na cotação, o cartão fecha a lista. Marcada, é sempre cartão.
export function pickupIsCard(picked: boolean, quoteDone: boolean): boolean {
  return picked || quoteDone;
}

/** O que a cotação mostrou, para medir onde a pessoa para no frete. */
export function quoteSummary(carriers: ShippingOption[]): { options: number; cheapestBRL: number; free: boolean } {
  if (carriers.length === 0) {
    return { options: 0, cheapestBRL: 0, free: false };
  }
  const cheapest = Math.min(...carriers.map((c) => c.priceBRL));
  return { options: carriers.length, cheapestBRL: cheapest, free: cheapest === 0 };
}

// CEP digitado no carrinho segue para o checkout (mesma aba).
const CEP_KEY = "collecta.cep";

export function rememberCEP(cep: string): void {
  try {
    sessionStorage.setItem(CEP_KEY, digits(cep));
  } catch {
    // sem armazenamento: o checkout pede o CEP de novo
  }
}

export function rememberedCEP(): string {
  try {
    const d = digits(sessionStorage.getItem(CEP_KEY) ?? "");
    return d.length === 8 ? d : "";
  } catch {
    return "";
  }
}

/** Lote 167 (G534): which quote a payment card reads. The quote follows the method (the card
 * price changes the declared value), so each card keeps its own, for the same CEP and cart. */
export function quoteKey(cep: string, lines: OrderLineInput[]): string {
  return `${cep}|${JSON.stringify(lines)}`;
}

/** The chosen service's price in a quote, in cents; null when that quote has not arrived, or
 * lacks the service: then the card shows the items with "+ frete", never a guessed total. */
export function serviceCents(serviceID: number | null, carriers: ShippingOption[] | undefined): number | null {
  const found = serviceID === null ? undefined : carriers?.find((s) => s.serviceID === serviceID);
  return found ? cents(found.priceBRL) : null;
}

/** Lote 167 (G535): the line under the total in the phone's fixed bar, short enough for 360px
 * next to the back arrow: "no Pix · frete grátis" (21 letters) and "cartão em 6x sem juros" (22). */
export function checkoutBarNote(
  payment: "pix" | "card",
  installments: number,
  interestFree: boolean,
  freeShipping: boolean,
): string {
  if (payment === "pix") {
    return freeShipping ? "no Pix · frete grátis" : "no Pix";
  }
  return interestFree ? `cartão em ${installments}x sem juros` : `cartão em até ${installments}x`;
}

/**
 * Lote 172: o número do pedido novo que trocou este, ou undefined. Só vale para cancelado,
 * e o replacedBy (o anterior foi pago) tem a vez: ali a página diz outra coisa.
 */
export function supersededNumber(order: Pick<PublicOrder, "status" | "replacedBy" | "supersededBy">): number | undefined {
  if (order.status !== "cancelled" || order.replacedBy) {
    return undefined;
  }
  const n = order.supersededBy;
  return typeof n === "number" && Number.isInteger(n) && n > 0 ? n : undefined;
}

/** A frase do pedido trocado (Designer, design.md "Lote 172"). Nunca diz que o #N foi pago. */
export function supersededLine(newer: number): string {
  return `Você fez o pedido #${newer} depois. Pague só o #${newer}.`;
}
