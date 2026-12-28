import { notFound, permanentRedirect, redirect } from "next/navigation";
import type { Metadata } from "next";
import JsonLd from "@/components/seo/JsonLd";
import { SetIntro, SetLinks } from "@/components/singles/CategoryExtras";
import SetSwitch from "@/components/singles/SetSwitch";
import SinglesBrowse from "@/components/singles/SinglesBrowse";
import { packSingles } from "@/lib/singles-pack";
import { loadCatalog, scopeToGame } from "@/lib/catalog";
import { GAME_NAMES } from "@/lib/games";
import { SINGLES_PAGE_SIZE } from "@/lib/paging";
import { breadcrumbJsonLd, collectionPageJsonLd, itemListJsonLd } from "@/lib/seo";
import { findSet, setAliasPath, setsOf, soldOutSetTarget } from "@/lib/sets";
import { cardsListPath } from "@/lib/sold-out-next";
import { collectionDescription, collectionNamed, collectionTitle } from "@/lib/titles";
import { byCardNumber } from "@/lib/sort";
import { sealedForSet } from "@/lib/sealed-links";
import SealedLinkLine from "@/components/sealed/SealedLinkLine";

export const revalidate = 60;

export async function generateStaticParams() {
  const { singles, games } = await loadCatalog();
  return games.flatMap((g) => setsOf(singles, g.id).map((s) => ({ jogo: g.id, set: s.slug })));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ jogo: string; set: string }>;
}): Promise<Metadata> {
  const { jogo, set } = await params;
  const name = GAME_NAMES[jogo];
  // G1181: coleção que não existe tem o título da 404, não o da home.
  if (!name) {
    return { title: "Página não encontrada" };
  }
  const { singles, live } = await loadCatalog();
  const found = findSet(singles, jogo, set);
  if (!found) {
    return { title: "Página não encontrada" };
  }
  return {
    title: collectionTitle(jogo, found.code, name),
    description: collectionDescription(jogo, found.code, name, found.count),
    alternates: { canonical: `/singles/${jogo}/colecao/${found.slug}` },
    robots: live ? undefined : { index: false },
  };
}

export default async function SetPage({ params }: { params: Promise<{ jogo: string; set: string }> }) {
  const { jogo, set } = await params;
  const name = GAME_NAMES[jogo];
  if (!name) {
    notFound();
  }
  // G1226: "151" e "sv3pt5" são a coleção MEW. Vai antes da conta das esgotadas, que levava
  // o "151" (set de uma carta esgotada antiga) para a lista geral com 307.
  const alias = setAliasPath(jogo, set);
  if (alias) {
    permanentRedirect(alias);
  }
  const catalog = await loadCatalog();
  const scope = scopeToGame(catalog, jogo);
  const found = findSet(scope.singles, jogo, set);
  if (!found) {
    // G1020: a lista de destino precisa ter carta. Jogo sem carta à venda vai a todos os
    // jogos; sem carta nenhuma, 404 como antes.
    const target = soldOutSetTarget(catalog.soldOut.singles, jogo, set) && cardsListPath(jogo, catalog.singles);
    if (target) {
      redirect(target);
    }
    notFound();
  }
  const sealedHere = sealedForSet(jogo, found.code, catalog.sealed);
  // Na ordem da lista da página: pelo número.
  const inSet = scope.singles.filter((s) => s.set === found.code).sort(byCardNumber);
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Collecta", path: "/" },
          { name, path: `/singles/${jogo}` },
          { name: collectionNamed(jogo, found.code) },
        ])}
      />
      <JsonLd
        data={collectionPageJsonLd(
          `Cartas ${collectionNamed(jogo, found.code)} de ${name}`,
          `/singles/${jogo}/colecao/${found.slug}`,
          collectionDescription(jogo, found.code, name, found.count),
        )}
      />
      <JsonLd
        data={itemListJsonLd(
          `Cartas ${collectionNamed(jogo, found.code)} de ${name}`,
          inSet.slice(0, SINGLES_PAGE_SIZE).map((s) => `/carta/${s.slug}`),
        )}
      />
      <SinglesBrowse
        catalog={packSingles(scope.singles)}
        games={scope.games}
        navGames={scope.navGames}
        setLabels={scope.setLabels}
        initialGame={jogo}
        initialSet={found.code}
        basePath={`/singles/${jogo}/colecao/${found.slug}`}
        setSwitch={<SetSwitch game={jogo} current={found.code} sets={scope.sets} />}
        intro={<SetIntro game={jogo} name={name} set={found} />}
        filteredIntro={<SetIntro game={jogo} name={name} set={found} withCount={false} />}
        footer={
          <>
            <SealedLinkLine lead="Também na loja, lacrado:" items={sealedHere} />
            <SetLinks game={jogo} name={name} sets={scope.sets} current={found.code} />
          </>
        }
      />
    </>
  );
}
