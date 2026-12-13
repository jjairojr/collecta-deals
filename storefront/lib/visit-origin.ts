// De onde veio a visita que fez o pedido: utm_*, fbclid, gclid e o site de onde a
// pessoa clicou (só o domínio). Sem isso, uma compra do Pixel não diz se veio do
// anúncio, do Instagram orgânico ou de fora (pedido 126).
//
// Um <script> no começo do <body> grava, na primeira página da visita, um cookie
// da loja com esses dados. A rota do pedido lê o cookie e manda junto do pedido.
// Uma página nova com utm, fbclid, gclid ou vinda de outro site troca a origem
// (como o GA, conta o último clique que não é direto). Página sem nada disso
// mantém a origem gravada; se não há nenhuma, grava "direto" (só a hora).
// O cookie vale 7 dias, a janela de clique do Meta: o Pix pago mais tarde ainda
// leva a origem.
//
// Nada de dado pessoal: só o que está no link e o domínio de onde veio. Valor
// com "@" é jogado fora (e-mail colado num utm). Gravado também com ?nao-medir=1:
// é para o painel, não vai ao GA sem o cookie _ga.
import { cookieValue } from "@/lib/ga-cookie";

export const ORIGIN_COOKIE = "collecta_origem";
export const ORIGIN_MAX_AGE = 7 * 24 * 60 * 60;

/** Parâmetros do link que entram, com o tamanho máximo de cada um. */
export const ORIGIN_PARAMS: Record<string, number> = {
  utm_source: 100,
  utm_medium: 100,
  utm_campaign: 100,
  utm_content: 100,
  utm_term: 100,
  fbclid: 200,
  gclid: 200,
};

/** Domínios que não contam como origem: a volta do pagamento apagaria o anúncio. */
const IGNORED_REFERRER = /(^|\.)(mercadopago|mercadolivre|mercadolibre)\.[a-z.]+$/;

/** O script que grava a origem da visita, antes de o GA e o Pixel mexerem no link. */
export function originBootScript(hosts: string[]): string {
  return `(function(w){try{var d=w.document,l=w.location,q=new URLSearchParams(l.search),p=${JSON.stringify(
    ORIGIN_PARAMS,
  )},o=new URLSearchParams(),hit=false,k,v,r="";for(k in p){v=(q.get(k)||"").trim();if(v&&v.indexOf("@")<0){o.set(k,v.slice(0,p[k]));hit=true}}try{r=d.referrer?new URL(d.referrer).hostname.toLowerCase():""}catch(e){}if(r&&r!==l.hostname&&${JSON.stringify(
    hosts,
  )}.indexOf(r)<0&&!${IGNORED_REFERRER.toString()}.test(r)){o.set("ref",r.slice(0,253));hit=true}if(!hit&&/(?:^|; )${ORIGIN_COOKIE}=/.test(d.cookie))return;o.set("at",String(Math.floor(Date.now()/1000)));d.cookie=${JSON.stringify(
    ORIGIN_COOKIE,
  )}+"="+encodeURIComponent(o.toString())+";max-age=${ORIGIN_MAX_AGE};path=/;samesite=lax"}catch(e){}})(window);`;
}

/** A origem como o servidor recebe no pedido. Campos vazios ficam de fora. */
export interface VisitOrigin {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  gclid?: string;
  referrer?: string;
  landedAt?: string;
}

const FIELDS: [string, keyof VisitOrigin][] = [
  ["utm_source", "utmSource"],
  ["utm_medium", "utmMedium"],
  ["utm_campaign", "utmCampaign"],
  ["utm_content", "utmContent"],
  ["utm_term", "utmTerm"],
  ["fbclid", "fbclid"],
  ["gclid", "gclid"],
  ["ref", "referrer"],
];

/** A origem gravada no cabeçalho Cookie do pedido, ou null sem o cookie. */
export function visitOrigin(header: string): VisitOrigin | null {
  const raw = cookieValue(header, ORIGIN_COOKIE);
  if (!raw) {
    return null;
  }
  const q = new URLSearchParams(raw);
  const out: VisitOrigin = {};
  for (const [param, field] of FIELDS) {
    const v = (q.get(param) ?? "").trim();
    if (v && !v.includes("@")) {
      out[field] = v.slice(0, ORIGIN_PARAMS[param] ?? 253);
    }
  }
  // Só hora plausível (de 2020 a 2100): data inválida faria o pedido falhar.
  const at = Number(q.get("at"));
  if (Number.isInteger(at) && at >= 1577836800 && at < 4102444800) {
    out.landedAt = new Date(at * 1000).toISOString();
  }
  return Object.keys(out).length > 0 ? out : null;
}
