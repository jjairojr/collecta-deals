import type { Metadata } from "next";
import GiftSearchShelf from "@/components/search/GiftSearchShelf";
import InStockNow from "@/components/search/InStockNow";
import NoResults from "@/components/search/NoResults";
import Results from "@/components/search/Results";
import SearchedTerm from "@/components/search/SearchedTerm";
import { SearchTitle } from "@/components/search/SearchTitle";
import SoldOutResults from "@/components/search/SoldOutResults";
import Container from "@/components/ui/Container";
import { loadCatalog } from "@/lib/catalog";
import { giftShelf, priceCap, underPrice } from "@/lib/gift-search";
import { missingSealed, missingSealedNoResults, searchCatalog } from "@/lib/search";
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
        <Results
          term={term}
          result={result}
          tipo={cleanTerm(params.tipo)}
          ordem={cleanTerm(params.ordem)}
          missingSealed={missingSealed(catalog, term, result)}
        />
      </>
    );
  }
  // "até 50 reais" sem resultado: os selados até o preço tomam o lugar do "Em estoque agora",
  // que traria produto mais caro (lote 279). Sem nenhum até o preço, fica o bloco de sempre.
  const cap = priceCap(term);
  const cheap = cap === undefined ? [] : underPrice(catalog.sealed, cap);
  const byPrice = cap !== undefined && cheap.length > 0 && result.soldOut.length === 0 ? { cap, list: cheap } : undefined;
  // G1068: "presente", "pokemon barato" e "deck pokemon iniciante" sem resultado mostram a prateleira
  // do guia no lugar do "Em estoque agora". Sem produto nela, fica o bloco de sempre.
  const shelf = !byPrice && cap === undefined && result.soldOut.length === 0 ? giftShelf(term, catalog) : undefined;
  const inStock = shelf ? <GiftSearchShelf {...shelf} /> : !byPrice && <InStockNow sealed={catalog.sealed} />;
  return (
    <Container className="pb-16 pt-7">
      <SearchedTerm term={term} />
      {result.soldOut.length > 0 ? (
        <>
          <SearchTitle>“{term}”</SearchTitle>
          <SoldOutResults items={result.soldOut} />
        </>
      ) : (
        <NoResults
          term={term}
          parts={result.parts}
          catalog={catalog}
          byNumber={result.byNumber}
          missingCardNumber={result.missingCardNumber}
          underPrice={byPrice}
          collection={missingSealedNoResults(catalog, term, result)}
        >
          {/* G1225: antes do WhatsApp e do Ver por tipo, para o 1º produto ficar na 1ª tela. */}
          {inStock}
        </NoResults>
      )}
      {result.soldOut.length > 0 && inStock}
    </Container>
  );
}
