import type { Metadata } from "next";
import InStockNow from "@/components/search/InStockNow";
import NoResults from "@/components/search/NoResults";
import Results from "@/components/search/Results";
import SearchedTerm from "@/components/search/SearchedTerm";
import { SearchTitle } from "@/components/search/SearchTitle";
import SoldOutResults from "@/components/search/SoldOutResults";
import Container from "@/components/ui/Container";
import { loadCatalog } from "@/lib/catalog";
import { priceCap, underPrice } from "@/lib/gift-search";
import { missingGame } from "@/lib/missing-game";
import { searchCatalog } from "@/lib/search";
import { cleanTerm } from "@/lib/search-path";

type Params = Promise<Record<string, string | string[] | undefined>>;

// Fora do índice do Google: cada termo digitado viraria uma página repetida. Os
// links dela continuam sendo seguidos.
export async function generateMetadata({ searchParams }: { searchParams: Params }): Promise<Metadata> {
  const term = cleanTerm((await searchParams).q);
  return {
    title: term ? `Busca: ${term}` : "Buscar no site",
    description: "Busca de cartas, selados e acessórios em estoque na Collecta.",
    robots: { index: false, follow: true },
  };
}

export default async function SearchPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const term = cleanTerm(params.q);
  const catalog = await loadCatalog();
  const result = searchCatalog(catalog, term, { exact: params.exato === "1" });

  if (result.total > 0) {
    return (
      <>
        <SearchedTerm term={term} />
        <Results term={term} result={result} tipo={cleanTerm(params.tipo)} ordem={cleanTerm(params.ordem)} />
      </>
    );
  }
  // G1033: um jogo que a loja não tem. Os sleeves que servem tomam o lugar do "Em
  // estoque agora", que traria booster de Pokémon.
  const missing =
    result.soldOut.length === 0 && !result.byNumber ? missingGame(catalog, term, result.game) : undefined;
  // "até 50 reais" sem resultado: os selados até o preço tomam o lugar do "Em estoque agora",
  // que traria produto mais caro (lote 279). Sem nenhum até o preço, fica o bloco de sempre.
  const cap = priceCap(term);
  const cheap = cap === undefined ? [] : underPrice(catalog.sealed, cap);
  const byPrice =
    !missing && cap !== undefined && cheap.length > 0 && result.soldOut.length === 0 ? { cap, list: cheap } : undefined;
  return (
    <Container className="pb-16 pt-7">
      <SearchedTerm term={term} />
      {result.soldOut.length > 0 ? (
        <>
          <SearchTitle>“{term}”</SearchTitle>
          <SoldOutResults items={result.soldOut} inStock={result.inStock} />
        </>
      ) : (
        <NoResults
          term={term}
          parts={result.parts}
          catalog={catalog}
          byNumber={result.byNumber}
          underPrice={byPrice}
          game={result.game}
          missing={missing}
        />
      )}
      {/* Com o bloco do G1004 já há estoque na tela: sem uma 3ª grade seguida. */}
      {!byPrice && !result.inStock && !missing && <InStockNow sealed={catalog.sealed} game={result.game} />}
    </Container>
  );
}
