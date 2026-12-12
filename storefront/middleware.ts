import { NextResponse, type NextRequest } from "next/server";
import { GAME_IDS } from "@/lib/games";

// Endereços antigos com o jogo no parâmetro: /singles?jogo=pokemon&cond=NM vai para
// /singles/pokemon?cond=NM. O resto do endereço (cond, utm, gclid) vai junto, sem o
// `jogo`. Fica aqui, e não no next.config, porque o redirect do config sempre repassa
// todos os parâmetros, e o `jogo` ia repetido (G388). Fica fora das páginas para
// /singles e /selado seguirem estáticas. Só roda quando o endereço tem `?jogo=`.
export function middleware(req: NextRequest) {
  const url = req.nextUrl.clone();
  const jogo = url.searchParams.get("jogo") ?? "";
  if (!GAME_IDS.includes(jogo)) {
    return NextResponse.next();
  }
  url.searchParams.delete("jogo");
  url.pathname = `${url.pathname}/${jogo}`;
  return NextResponse.redirect(url, 308);
}

export const config = {
  matcher: [
    { source: "/singles", has: [{ type: "query", key: "jogo" }] },
    { source: "/selado", has: [{ type: "query", key: "jogo" }] },
  ],
};
