import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import SetSwitch from "@/components/singles/SetSwitch";
import SinglesBrowse from "@/components/singles/SinglesBrowse";
import { packSingles } from "@/lib/singles-pack";
import ListPageJsonLd from "@/components/seo/ListPageJsonLd";
import { loadCatalog, scopeToGame } from "@/lib/catalog";
import { GAME_NAMES } from "@/lib/games";
import { pageCount, pagePath, parsePage } from "@/lib/paging";
import { byCardNumber } from "@/lib/sort";
import { findSet, setAliasPath, setsOf } from "@/lib/sets";
import { collectionNamed } from "@/lib/titles";

export const revalidate = 60;

export async function generateStaticParams() {
  const { singles, games } = await loadCatalog();
  return games.flatMap((g) =>
    setsOf(singles, g.id).flatMap((s) =>
      Array.from({ length: pageCount(s.count) - 1 }, (_, i) => ({ jogo: g.id, set: s.slug, n: String(i + 2) })),
    ),
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ jogo: string; set: string; n: string }>;
}): Promise<Metadata> {
  const { jogo, set, n } = await params;
  const name = GAME_NAMES[jogo];
  const page = parsePage(n)?.page ?? null;
  if (!name || page === null) {
    return {};
  }
  const { singles, live } = await loadCatalog();
  const found = findSet(singles, jogo, set);
  if (!found) {
    return {};
  }
  return {
    title: `Cartas ${collectionNamed(jogo, found.code)} de ${name} (singles) — página ${page}`,
    description: `Página ${page} das ${found.count} cartas da coleção ${collectionNamed(jogo, found.code)} de ${name} em estoque na Collecta. Conferidas uma a uma, envio para todo o Brasil.`,
    alternates: { canonical: `/singles/${jogo}/colecao/${found.slug}/pagina/${page}` },
    robots: live ? undefined : { index: false },
  };
}

export default async function SetPagePage({
  params,
}: {
  params: Promise<{ jogo: string; set: string; n: string }>;
}) {
  const { jogo, set, n } = await params;
  const parsed = parsePage(n);
  if (!GAME_NAMES[jogo] || parsed === null) {
    notFound();
  }
  // G1226: apelido da coleção ("151") leva à mesma página da coleção certa.
  const alias = setAliasPath(jogo, set);
  if (alias) {
    permanentRedirect(pagePath(alias, parsed.page));
  }
  if (parsed.redirect) {
    permanentRedirect(pagePath(`/singles/${jogo}/colecao/${set}`, parsed.page));
  }
  const { page } = parsed;
  const scope = scopeToGame(await loadCatalog(), jogo);
  const found = findSet(scope.singles, jogo, set);
  if (!found || page > pageCount(found.count)) {
    notFound();
  }
  return (
    <>
      <ListPageJsonLd
        name={`Cartas ${collectionNamed(jogo, found.code)} de ${GAME_NAMES[jogo]}`}
        crumbs={[
          { name: "Collecta", path: "/" },
          { name: `Cartas ${GAME_NAMES[jogo]}`, path: `/singles/${jogo}` },
          { name: collectionNamed(jogo, found.code), path: `/singles/${jogo}/colecao/${found.slug}` },
          { name: `Página ${page}` },
        ]}
        slugs={scope.singles.filter((s) => s.set === found.code).sort(byCardNumber).map((s) => s.slug)}
        page={page}
      />
    <SinglesBrowse
      catalog={packSingles(scope.singles)}
      games={scope.games}
      navGames={scope.navGames}
      setLabels={scope.setLabels}
      initialGame={jogo}
      initialSet={found.code}
      initialPage={page}
      basePath={`/singles/${jogo}/colecao/${found.slug}`}
      setSwitch={<SetSwitch game={jogo} current={found.code} sets={scope.sets} />}
    />
    </>
  );
}
