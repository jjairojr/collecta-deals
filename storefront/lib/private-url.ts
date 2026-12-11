// Páginas com um código no endereço: /pedido/<código> e /complemento/<código>.
// O GA4 recebe essas páginas só como /pedido e /complemento, sem o código e sem o
// resto do endereço (payment_id da volta do pagamento), em todo evento da página
// e na origem da página seguinte. Fica só o que diz de onde a pessoa veio
// (utm_*, gclid, fbclid…).
//
// Como:
// - um <script> no começo do <body>, antes de o GA ligar, faz gtag("set") com o
//   endereço limpo (opção documentada do GA4: page_location e page_referrer);
// - essas páginas abrem e fecham sempre com a página inteira carregando: numa
//   troca sem recarregar, a visita automática do GA leria o endereço de verdade;
// - o servidor manda Referrer-Policy: strict-origin nelas (next.config.mjs), para
//   a página seguinte receber só o domínio da loja como origem.
//
// A origem que vem de fora (Mercado Pago, WhatsApp, anúncio) não é mexida.
// O Pixel do Meta não muda aqui.

const PRIVATE = /^\/(pedido|complemento)\/[^/?#]+/;
const KEEP = /^(utm_[a-z_]+|gclid|gbraid|wbraid|fbclid|msclkid)$/;

/** Se o caminho é de uma página com código no endereço. */
export function isPrivatePath(pathname: string): boolean {
  return PRIVATE.test(pathname);
}

/**
 * O endereço como o GA deve ver: /pedido ou /complemento, só com os parâmetros
 * de origem. Devolve null quando o endereço não é de uma dessas páginas da loja.
 */
export function cleanPrivateURL(href: string, origin: string): string | null {
  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return null;
  }
  const m = url.origin === origin ? url.pathname.match(PRIVATE) : null;
  if (!m) {
    return null;
  }
  const keep = new URLSearchParams();
  url.searchParams.forEach((v, k) => {
    if (KEEP.test(k)) {
      keep.append(k, v);
    }
  });
  const q = keep.toString();
  return `${url.origin}/${m[1]}${q ? `?${q}` : ""}`;
}

/** O que dizer ao GA numa troca de página sem recarregar (rede de segurança). */
// Depois de um gtag("set") de endereço, o GA usa esse endereço em todo evento
// até outro "set"; por isso, uma vez feito, cada troca põe o endereço da vez.
export function gaPagePatch(
  href: string,
  previousHref: string,
  origin: string,
  alreadySet: boolean,
): Record<string, string> | null {
  const location = cleanPrivateURL(href, origin);
  const referrer = cleanPrivateURL(previousHref, origin);
  if (!location && !referrer && !alreadySet) {
    return null;
  }
  return { page_location: location ?? href, page_referrer: referrer ?? previousHref };
}

/**
 * O <script> do começo do <body>. Roda em toda página:
 * - numa página com código, põe o endereço limpo no GA antes de ele ligar;
 * - vindo de uma dessas páginas sem a regra de origem (navegador antigo), limpa
 *   a origem também;
 * - um clique em link da loja para uma dessas páginas, ou saindo de uma delas,
 *   carrega a página inteira. O clique segue para o React (o registro do clique
 *   roda); o next/link vê o preventDefault e não troca sozinho.
 */
export function privateURLBootScript(): string {
  const clean = `function(u){try{var x=new URL(u,o);if(x.origin!==o)return null;var m=x.pathname.match(${PRIVATE.toString()});if(!m)return null;var q=new URLSearchParams();x.searchParams.forEach(function(v,k){if(${KEEP.toString()}.test(k))q.append(k,v)});q=q.toString();return o+"/"+m[1]+(q?"?"+q:"")}catch(e){return null}}`;
  return `(function(w,d){var o=w.location.origin,c=${clean},here=c(w.location.href),ref=d.referrer?c(d.referrer):null,p={};if(here)p.page_location=here;if(ref)p.page_referrer=ref;if(here||ref){w.__collectaGaPatched=true;w.dataLayer=w.dataLayer||[];(function(){w.dataLayer.push(arguments)})("set",p)}w.addEventListener("click",function(e){if(e.defaultPrevented||e.button!==0||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;var a=e.target&&e.target.closest?e.target.closest("a[href]"):null;if(!a||(a.target&&a.target!=="_self")||a.hasAttribute("download"))return;var x;try{x=new URL(a.href,w.location.href)}catch(_){return}if(x.origin!==o)return;var cur=c(w.location.href);if(!cur&&!c(x.href))return;if(x.pathname===w.location.pathname&&x.search===w.location.search&&x.hash)return;e.preventDefault();var h=x.href;w.setTimeout(function(){w.location.assign(h)},0)},true)})(window,document);`;
}
