import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import SinglesBrowse from "@/components/singles/SinglesBrowse";
import { packSingles } from "@/lib/singles-pack";
import ListPageJsonLd from "@/components/seo/ListPageJsonLd";
import { loadCatalog, scopeToGame } from "@/lib/catalog";
import { GAME_NAMES } from "@/lib/games";
import { pageCount, pagePath, parsePage } from "@/lib/paging";

export const revalidate = 60;

// Page 1 lives at /singles/[jogo] — these routes only ever cover 2..N, so the
// first page never has two URLs.
export async function generateStaticParams() {
  const { games } = await loadCatalog();
  return games.flatMap((g) =>
    Array.from({ length: pageCount(g.count) - 1 }, (_, i) => ({
      jogo: g.id,
      n: String(i + 2),
    })),
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ jogo: string; n: string }>;
}): Promise<Metadata> {
  const { jogo, n } = await params;
  const name = GAME_NAMES[jogo];
  const page = parsePage(n)?.page ?? null;
  if (!name || page === null) {
    return {};
  }
  const { games, live } = await loadCatalog();
  const count = games.find((g) => g.id === jogo)?.count ?? 0;
  return {
    title: `Cartas ${name} avulsas (singles) — página ${page}`,
    description: `Página ${page} do catálogo de ${count} cartas ${name} avulsas em estoque na Collecta, conferidas uma a uma. Pix ou cartão e envio para todo o Brasil.`,
    alternates: { canonical: `/singles/${jogo}/pagina/${page}` },
    robots: live ? undefined : { index: false },
  };
}

export default async function SinglesGamePagePage({
  params,
}: {
  params: Promise<{ jogo: string; n: string }>;
}) {
  const { jogo, n } = await params;
  const parsed = parsePage(n);
  if (!GAME_NAMES[jogo] || parsed === null) {
    notFound();
  }
  if (parsed.redirect) {
    permanentRedirect(pagePath(`/singles/${jogo}`, parsed.page));
  }
  const { page } = parsed;
  const scope = scopeToGame(await loadCatalog(), jogo);
  if (page > pageCount(scope.singles.length)) {
    notFound();
  }
  return (
    <>
      <ListPageJsonLd
        name={`Cartas ${GAME_NAMES[jogo]} avulsas`}
        crumbs={[{ name: "Collecta", path: "/" }, { name: `Cartas ${GAME_NAMES[jogo]}`, path: `/singles/${jogo}` }, { name: `Página ${page}` }]}
        slugs={scope.singles.map((s) => s.slug)}
        page={page}
      />
    <SinglesBrowse
      catalog={packSingles(scope.singles)}
      games={scope.games}
      navGames={scope.navGames}
      setLabels={scope.setLabels}
      initialGame={jogo}
      initialPage={page}
      basePath={`/singles/${jogo}`}
    />
    </>
  );
}
