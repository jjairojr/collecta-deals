import { notFound } from "next/navigation";
import type { Metadata } from "next";
import JsonLd from "@/components/seo/JsonLd";
import { SetIntro, SetLinks } from "@/components/singles/CategoryExtras";
import SinglesBrowse from "@/components/singles/SinglesBrowse";
import { packSingles } from "@/lib/singles-pack";
import { loadCatalog, scopeToGame } from "@/lib/catalog";
import { GAME_NAMES } from "@/lib/games";
import { SINGLES_PAGE_SIZE } from "@/lib/paging";
import { breadcrumbJsonLd, collectionPageJsonLd, itemListJsonLd } from "@/lib/seo";
import { findSet, setsOf } from "@/lib/sets";
import { SEM_JUROS } from "@/lib/payment";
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
  if (!name) {
    return {};
  }
  const { singles, live } = await loadCatalog();
  const found = findSet(singles, jogo, set);
  if (!found) {
    return {};
  }
  return {
    title: `Cartas ${found.label} de ${name} — singles e preços`,
    description: setDescription(found, name),
    alternates: { canonical: `/singles/${jogo}/colecao/${found.slug}` },
    robots: live ? undefined : { index: false },
  };
}

// Sem preço (G550): o trecho do Google fica velho quando o preço muda.
function setDescription(found: { count: number; label: string }, name: string): string {
  const cards = found.count === 1 ? "1 carta" : `${found.count} cartas`;
  return `${cards} da coleção ${found.label} de ${name} em estoque na Collecta. Conferidas uma a uma, Pix ou cartão em até 6x${SEM_JUROS} e envio para todo o Brasil.`;
}

export default async function SetPage({ params }: { params: Promise<{ jogo: string; set: string }> }) {
  const { jogo, set } = await params;
  const name = GAME_NAMES[jogo];
  if (!name) {
    notFound();
  }
  const catalog = await loadCatalog();
  const scope = scopeToGame(catalog, jogo);
  const found = findSet(scope.singles, jogo, set);
  if (!found) {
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
          { name: found.label },
        ])}
      />
      <JsonLd
        data={collectionPageJsonLd(
          `Cartas ${found.label} de ${name}`,
          `/singles/${jogo}/colecao/${found.slug}`,
          setDescription(found, name),
        )}
      />
      <JsonLd
        data={itemListJsonLd(
          `Cartas ${found.label} de ${name}`,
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
        intro={<SetIntro name={name} set={found} />}
        filteredIntro={<SetIntro name={name} set={found} withCount={false} />}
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
