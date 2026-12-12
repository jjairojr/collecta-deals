import { notFound, permanentRedirect } from "next/navigation";
import type { Metadata } from "next";
import SinglesBrowse from "@/components/singles/SinglesBrowse";
import { packSingles } from "@/lib/singles-pack";
import ListPageJsonLd from "@/components/seo/ListPageJsonLd";
import { loadCatalog } from "@/lib/catalog";
import { pageCount, pagePath, parsePage } from "@/lib/paging";
import { singlesDescription } from "@/lib/stock-words";

export const revalidate = 60;

export async function generateStaticParams() {
  const { singles } = await loadCatalog();
  return Array.from({ length: pageCount(singles.length) - 1 }, (_, i) => ({ n: String(i + 2) }));
}

export async function generateMetadata({ params }: { params: Promise<{ n: string }> }): Promise<Metadata> {
  const { n } = await params;
  const page = parsePage(n)?.page ?? null;
  if (page === null) {
    return {};
  }
  const { singles, live } = await loadCatalog();
  return {
    title: `Cartas avulsas (singles) de TCG — página ${page}`,
    description: singlesDescription(singles, page),
    alternates: { canonical: `/singles/pagina/${page}` },
    robots: live ? undefined : { index: false },
  };
}

export default async function SinglesPagePage({ params }: { params: Promise<{ n: string }> }) {
  const { n } = await params;
  const parsed = parsePage(n);
  if (parsed === null) {
    notFound();
  }
  if (parsed.redirect) {
    permanentRedirect(pagePath("/singles", parsed.page));
  }
  const { page } = parsed;
  const { singles, games, navGames } = await loadCatalog();
  if (page > pageCount(singles.length)) {
    notFound();
  }
  const gameOpts = games.map((g) => ({ id: g.id, label: g.name }));
  const navOpts = navGames.map((g) => ({ id: g.id, label: g.name }));
  return (
    <>
      <ListPageJsonLd
        name="Cartas avulsas de TCG"
        crumbs={[{ name: "Collecta", path: "/" }, { name: "Singles", path: "/singles" }, { name: `Página ${page}` }]}
        slugs={singles.map((s) => s.slug)}
        page={page}
      />
    <SinglesBrowse catalog={packSingles(singles)} games={gameOpts} navGames={navOpts} initialPage={page} basePath="/singles" />
    </>
  );
}
