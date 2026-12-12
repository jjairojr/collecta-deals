import type { Metadata } from "next";
import SinglesBrowse from "@/components/singles/SinglesBrowse";
import { packSingles } from "@/lib/singles-pack";
import ListPageJsonLd from "@/components/seo/ListPageJsonLd";
import { loadCatalog } from "@/lib/catalog";
import { singlesDescription } from "@/lib/stock-words";

export const revalidate = 60;

export async function generateMetadata(): Promise<Metadata> {
  const { singles, live } = await loadCatalog();
  return {
    title: "Cartas avulsas (singles) de TCG",
    description: singlesDescription(singles),
    alternates: { canonical: "/singles" },
    robots: live ? undefined : { index: false },
  };
}

export default async function SinglesPage() {
  const { singles, games, navGames } = await loadCatalog();
  const gameOpts = games.map((g) => ({ id: g.id, label: g.name }));
  const navOpts = navGames.map((g) => ({ id: g.id, label: g.name }));
  return (
    <>
      <ListPageJsonLd
        name="Cartas avulsas de TCG"
        crumbs={[{ name: "Collecta", path: "/" }, { name: "Singles" }]}
        slugs={singles.map((s) => s.slug)}
      />
      <SinglesBrowse
        catalog={packSingles(singles)}
        games={gameOpts}
        navGames={navOpts}
        basePath="/singles"
      />
    </>
  );
}
