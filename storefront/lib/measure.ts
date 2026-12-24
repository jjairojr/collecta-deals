// Liga/desliga da medição (GA4 e Meta Pixel) neste navegador.
//
// - Só mede no domínio da loja: prévia da Vercel e localhost não mandam nada.
// - Link interno: abrir qualquer página com ?nao-medir=1 grava neste navegador
//   que ele é da equipe (ou de um agente) e nada mais é medido; ?nao-medir=0
//   volta a medir. Nada disso muda a tela nem a compra.
//
// A decisão sai num <script> no começo do <body>, antes de o GA e o Pixel
// existirem. Se esse script não rodar, a medição segue ligada: na dúvida, não se
// perde evento de cliente.
import { siteURL } from "@/lib/site";

export const OPT_OUT_PARAM = "nao-medir";
export const OPT_OUT_KEY = "collecta.nao-medir";
/** Cookie com a mesma decisão, para o servidor do site saber no pedido (a compra que vai ao GA pelo servidor). */
export const OPT_OUT_COOKIE = "collecta_nao_medir";

declare global {
  interface Window {
    __collectaMedir?: boolean;
  }
}

/** Os endereços da loja: o do site, com e sem "www." */
export function measuredHosts(site: string = siteURL): string[] {
  const host = new URL(site).hostname;
  const bare = host.replace(/^www\./, "");
  return [...new Set([host, bare, `www.${bare}`])];
}

/** O script que decide, antes de tudo, se esta página mede. */
export function measureBootScript(hosts: string[], gaId?: string): string {
  return `(function(w){var m=w.location,off=hostOff(),v=null;function hostOff(){return ${JSON.stringify(hosts)}.indexOf(m.hostname)<0}try{v=new URLSearchParams(m.search).get(${JSON.stringify(OPT_OUT_PARAM)});if(v==="1"){off=true;w.localStorage.setItem(${JSON.stringify(OPT_OUT_KEY)},"1")}else if(v==="0"){w.localStorage.removeItem(${JSON.stringify(OPT_OUT_KEY)})}if(w.localStorage.getItem(${JSON.stringify(OPT_OUT_KEY)})==="1")off=true}catch(e){}w.__collectaMedir=!off;try{w.document.cookie=${JSON.stringify(OPT_OUT_COOKIE)}+(off?"=1;max-age=31536000":"=;max-age=0")+";path=/;samesite=lax"}catch(e){}${
    gaId ? `if(off)w[${JSON.stringify(`ga-disable-${gaId}`)}]=true` : ""
  }})(window);`;
}

/**
 * G1066: o mesmo script, rodado no navegador quando o do layout não rodou. Nas 404 de carta,
 * selado e coleção feitas na hora, o <body> chega vazio e o React desenha o layout no
 * navegador; um <script> posto pelo React não roda. Sem a decisão, o GA e o Pixel mediriam
 * mesmo com ?nao-medir=1. Com a decisão já tomada, não faz nada. Verdadeiro quando rodou.
 */
export function measureFallback(
  w: Window | undefined = typeof window === "undefined" ? undefined : window,
  hosts: string[] = measuredHosts(),
  gaId: string | undefined = process.env.NEXT_PUBLIC_GA_ID,
): boolean {
  if (!w || w.__collectaMedir !== undefined) {
    return false;
  }
  new Function("window", measureBootScript(hosts, gaId))(w);
  return true;
}

/** Falso só quando o script acima desligou a medição. */
export function measuring(): boolean {
  return typeof window !== "undefined" && window.__collectaMedir !== false;
}
