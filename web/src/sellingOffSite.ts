import type { TradeView } from "./api";
import { offSite, priceHidden } from "./listingCheck";
import { plain } from "./search";

// G1211: item em estoque que o cliente não acha no site (oculto, sem Pix ou com o Pix
// abaixo da metade do cartão), mas que vendeu na Liga ou no balcão há pouco tempo. Só lê
// o que a tela do Estoque já tem. Não grava nada e não muda a regra do site.

export const SELLING_DAYS = 30;

const CHANNELS = new Set(["liga", "balcao"]);

export interface SellingOffSite {
  item: TradeView;
  liga: number;
  balcao: number;
  // Unidades de venda sem lastro que só se ligam ao item pelo nome.
  byName: number;
  lastSale: string;
}

// Data de hoje no relógio de quem usa o painel, como a data da venda é gravada.
export function today(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

function daysBefore(day: string, days: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

// Palavras que todo selado tem: sozinhas não dizem qual produto é.
const GENERIC = new Set([
  "caixa", "booster", "box", "display", "pacote", "pack", "de", "da", "do", "e", "the", "of",
]);

// O mesmo produto com outro nome. A Liga usa o nome em inglês e o estoque, o japonês:
// 波動 (hadou) é "aura" (Aura Seeker = Hadou Seeker, M7). Nome novo entra aqui.
const SAME_WORD: Record<string, string> = { aura: "hadou" };

const LANGUAGES: Record<string, string> = {
  jp: "jp", jap: "jp", japones: "jp", japonesa: "jp",
  "pt-br": "pt", ptbr: "pt", pt: "pt", br: "pt",
  en: "en", eng: "en", ing: "en", ingles: "en",
};

// O idioma vem entre parênteses no nome: "(JP)", "(JAP)", "(PT-BR)".
function language(name: string): string {
  for (const m of plain(name).matchAll(/\(([^)]*)\)/g)) {
    const lang = LANGUAGES[m[1].trim()];
    if (lang) return lang;
  }
  return "";
}

function words(name: string): Set<string> {
  return new Set(
    plain(name)
      .replace(/\([^)]*\)/g, " ")
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 1 && !GENERIC.has(w))
      .map((w) => SAME_WORD[w] ?? w),
  );
}

// A venda sem lastro é deste selado? Mesmo idioma, quando os dois dizem, e todas as
// palavras do nome da venda no nome do item.
export function sameByName(saleName: string, item: Pick<TradeView, "name">): boolean {
  const sold = words(saleName);
  if (sold.size === 0) return false;
  const a = language(saleName);
  const b = language(item.name);
  if (a && b && a !== b) return false;
  const have = words(item.name);
  return [...sold].every((w) => have.has(w));
}

export function sellingOffSite(trades: TradeView[], day = today(), days = SELLING_DAYS): SellingOffSite[] {
  const from = daysBefore(day, days);
  const items = offSite(trades).filter((t) => t.qty > 0);
  const found = new Map<string, SellingOffSite>(items.map((t) => [t.id, { item: t, liga: 0, balcao: 0, byName: 0, lastSale: "" }]));
  const sealed = items.filter((t) => t.kind === "sealed");

  for (const s of trades) {
    const date = s.sellDate ?? "";
    if (!s.realized || s.writeOff || !CHANNELS.has(s.channel ?? "") || date < from || date > day) continue;
    let hit = s.splitFrom ? found.get(s.splitFrom) : undefined;
    let byName = false;
    if (!hit && s.semLastro) {
      // Só liga pelo nome quando um item só combina: com dois, não dá para saber qual.
      const same = sealed.filter((t) => sameByName(s.name, t));
      if (same.length === 1) {
        hit = found.get(same[0].id);
        byName = true;
      }
    }
    if (!hit) continue;
    const qty = Math.max(s.qty, 1);
    if (s.channel === "liga") hit.liga += qty;
    else hit.balcao += qty;
    if (byName) hit.byName += qty;
    if (date > hit.lastSale) hit.lastSale = date;
  }

  return [...found.values()]
    .filter((f) => f.liga + f.balcao > 0)
    .sort((a, b) => b.liga + b.balcao - (a.liga + a.balcao) || b.lastSale.localeCompare(a.lastSale));
}

// Por que o cliente não acha o item, pelo que está gravado.
export function whyOffSite(t: Pick<TradeView, "listed" | "askBRL" | "cardBRL">): string {
  const ask = t.askBRL ?? 0;
  if (!t.listed) return ask > 0 ? "oculto" : "oculto e sem Pix";
  if (ask <= 0) return "sem Pix";
  if (priceHidden(ask, t.cardBRL ?? 0)) return "Pix abaixo da metade do cartão";
  return "fora do site";
}

const dayMonth = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

export function sellingNote(s: SellingOffSite): string {
  const sold: string[] = [];
  if (s.liga > 0) sold.push(`${s.liga} na Liga`);
  if (s.balcao > 0) sold.push(`${s.balcao} no balcão`);
  const parts = [
    `${s.item.qty} em estoque`,
    whyOffSite(s.item),
    `vendeu ${sold.join(" e ")}`,
    `última em ${dayMonth(s.lastSale)}`,
  ];
  if (s.byName > 0) {
    parts.push(`${s.byName} sem lastro, ${s.byName === 1 ? "ligada" : "ligadas"} pelo nome`);
  }
  return parts.join(" · ");
}

export function sellingTitle(n: number): string {
  return n === 1
    ? `Vendendo fora do site: 1 item vendeu na Liga ou no balcão nos últimos ${SELLING_DAYS} dias e não aparece no site.`
    : `Vendendo fora do site: ${n} itens venderam na Liga ou no balcão nos últimos ${SELLING_DAYS} dias e não aparecem no site.`;
}
