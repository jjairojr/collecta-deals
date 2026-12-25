import { NextResponse, type NextRequest } from "next/server";
import { GAME_IDS } from "@/lib/games";

// Endereços antigos com o jogo no parâmetro: /singles?jogo=pokemon&cond=NM vai para
// /singles/pokemon?cond=NM. O resto do endereço (cond, utm, gclid) vai junto, sem o
// `jogo`. Fica aqui, e não no next.config, porque o redirect do config sempre repassa
// todos os parâmetros, e o `jogo` ia repetido (G388). Fica fora das páginas para
// /singles e /selado seguirem estáticas. Só roda quando o endereço tem `?jogo=`.
export function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  if (path !== "/singles" && path !== "/selado") {
    return collectionRedirect(req);
  }
  const url = req.nextUrl.clone();
  const jogo = url.searchParams.get("jogo") ?? "";
  if (!GAME_IDS.includes(jogo)) {
    return NextResponse.next();
  }
  url.searchParams.delete("jogo");
  url.pathname = `${url.pathname}/${jogo}`;
  return NextResponse.redirect(url, 308);
}

// G1070: a coleção (ou prateleira) com menos de 2 produtos manda para a lista do jogo.
// A página é estática, então o redirect dela sai sem a query, e o ?nao-medir=1, o utm e o
// gclid se perdiam. Aqui, só quando o endereço traz um deles, um HEAD sem a query pergunta
// à página para onde ela manda. Se ela manda, o redirect leva a query inteira, com o mesmo
// código. Se a página abre, dá 404 ou não responde, segue igual a antes.
async function collectionRedirect(req: NextRequest): Promise<NextResponse> {
  if (req.method !== "GET" && req.method !== "HEAD") {
    return NextResponse.next();
  }
  const page = new URL(req.nextUrl.pathname, req.nextUrl.origin);
  const cookie = req.headers.get("cookie");
  let res: Response;
  try {
    res = await fetch(page, {
      method: "HEAD",
      redirect: "manual",
      cache: "no-store",
      headers: cookie ? { cookie } : {},
      signal: AbortSignal.timeout(2500),
    });
  } catch {
    return NextResponse.next();
  }
  // Na 1ª visita a uma coleção, o Next manda o location 2 vezes, e o fetch junta com vírgula.
  const location = res.headers.get("location")?.split(",")[0].trim();
  if ((res.status !== 307 && res.status !== 308) || !location) {
    return NextResponse.next();
  }
  const to = new URL(location, page);
  if (to.origin !== page.origin || !to.pathname.startsWith("/selado")) {
    return NextResponse.next();
  }
  const own = new Set(to.searchParams.keys());
  for (const [key, value] of req.nextUrl.searchParams) {
    if (!own.has(key)) {
      to.searchParams.append(key, value);
    }
  }
  return NextResponse.redirect(to, res.status);
}

// O config precisa ser literal. As chaves da coleção são a da medição (OPT_OUT_PARAM, em
// lib/measure.ts) e as da origem da visita (ORIGIN_PARAMS, em lib/visit-origin.ts); o teste confere.
export const config = {
  matcher: [
    { source: "/singles", has: [{ type: "query", key: "jogo" }] },
    { source: "/selado", has: [{ type: "query", key: "jogo" }] },
    { source: "/selado/:slug/:colecao", has: [{ type: "query", key: "nao-medir" }] },
    { source: "/selado/:slug/:colecao", has: [{ type: "query", key: "utm_source" }] },
    { source: "/selado/:slug/:colecao", has: [{ type: "query", key: "utm_medium" }] },
    { source: "/selado/:slug/:colecao", has: [{ type: "query", key: "utm_campaign" }] },
    { source: "/selado/:slug/:colecao", has: [{ type: "query", key: "utm_content" }] },
    { source: "/selado/:slug/:colecao", has: [{ type: "query", key: "utm_term" }] },
    { source: "/selado/:slug/:colecao", has: [{ type: "query", key: "fbclid" }] },
    { source: "/selado/:slug/:colecao", has: [{ type: "query", key: "gclid" }] },
  ],
};
