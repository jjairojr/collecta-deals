import type { Order } from "./api";

/** Uma linha do bloco "Origem da visita" do pedido. */
export interface OriginRow {
  label: string;
  value: string;
}

/** O resumo de uma linha: de onde veio, em palavras. */
export function originSummary(o: Pick<Order, "origin">): string {
  const g = o.origin;
  if (!g) {
    return "Sem registro (pedido de antes deste registro ou navegador sem cookie)";
  }
  if (g.utmSource) {
    return [g.utmSource, g.utmMedium, g.utmCampaign].filter(Boolean).join(" / ");
  }
  if (g.fbclid) {
    return "Clique no Meta (sem utm)";
  }
  if (g.gclid) {
    return "Clique no Google Ads (sem utm)";
  }
  if (g.referrer) {
    return `Veio de ${g.referrer}`;
  }
  return "Direto (sem link de campanha nem site de origem)";
}

/** Os campos gravados, na ordem da tela. Clique do Meta e do Google só dizem se tem. */
export function originRows(o: Pick<Order, "origin">): OriginRow[] {
  const g = o.origin;
  if (!g) {
    return [];
  }
  const rows: [string, string | undefined][] = [
    ["utm_source", g.utmSource],
    ["utm_medium", g.utmMedium],
    ["utm_campaign", g.utmCampaign],
    ["utm_content", g.utmContent],
    ["utm_term", g.utmTerm],
    ["Site de origem", g.referrer],
    ["Clique Meta (fbclid)", g.fbclid ? "sim" : undefined],
    ["Clique Google (gclid)", g.gclid ? "sim" : undefined],
  ];
  return rows.filter((r): r is [string, string] => Boolean(r[1])).map(([label, value]) => ({ label, value }));
}
