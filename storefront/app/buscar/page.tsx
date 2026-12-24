import type { Metadata } from "next";
import { redirect } from "next/navigation";
import GamePicker from "@/components/search/GamePicker";
import GiftGuideNote from "@/components/search/GiftGuideNote";
import InStockNow from "@/components/search/InStockNow";
import NoResults from "@/components/search/NoResults";
import Results from "@/components/search/Results";
import SearchedTerm from "@/components/search/SearchedTerm";
import { SearchNotice, SearchTitle } from "@/components/search/SearchTitle";
import SoldOutResults from "@/components/search/SoldOutResults";
import Container from "@/components/ui/Container";
import { loadCatalog } from "@/lib/catalog";
import { gameCap } from "@/lib/game-cap";
import { capText, priceCap, underPrice } from "@/lib/gift-search";
import { searchCatalog } from "@/lib/search";
import { GAME_HUBS } from "@/lib/game-hubs";
import { GAME_NAMES } from "@/lib/games";
import { giftProducts } from "@/lib/gift-products";
import { OPT_OUT_PARAM } from "@/lib/measure";
import { gameOf, storeOf, storeRedirect, tcgAlone } from "@/lib/search-terms";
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
  // G935: "pokemon tcg" é a vitrine do jogo, não um produto.
  const store = storeOf(term, GAME_HUBS);
  if (store) {
    redirect(storeRedirect(store, params[OPT_OUT_PARAM]));
  }
  const catalog = await loadCatalog();
  // G935: "tcg" sozinho não diz o jogo. Sem "Não achamos": a pessoa escolhe entre os 3.
  if (tcgAlone(term)) {
    return (
      <Container className="pb-16 pt-7">
        <SearchedTerm term={term} />
        <GamePicker />
        <InStockNow sealed={catalog.sealed} />
      </Container>
    );
  }
  const result = searchCatalog(catalog, term, { exact: params.exato === "1" });

  if (result.total > 0) {
    return (
      <>
        <SearchedTerm term={term} />
        <Results term={term} result={result} tipo={cleanTerm(params.tipo)} ordem={cleanTerm(params.ordem)} />
      </>
    );
  }
  // G937: "presente pikachu" é a busca de "pikachu", com o título "Pikachu para presente".
  const gift = result.soldOut.length === 0 && !result.byNumber ? giftProducts(catalog, term) : undefined;
  if (gift) {
    return (
      <>
        <SearchedTerm term={term} />
        <Results
          term={gift.term}
          title={gift.title}
          result={gift.result}
          tipo={cleanTerm(params.tipo)}
          ordem={cleanTerm(params.ordem)}
          note={gift.pokemon ? <GiftGuideNote /> : undefined}
        />
      </>
    );
  }
  // #435, "{jogo} ate N" (regra final 22/12, lib/game-cap.ts): o teto vale para tudo do jogo.
  // Cabe algo: o que cabe, do mais caro, com o título "Em estoque até R$ N". Nada cabe: tudo do
  // jogo, do menor preço, com o aviso no lugar do "Não achamos". Jogo sem estoque: segue abaixo.
  const capped = result.soldOut.length === 0 && !result.byNumber ? gameCap(catalog, term) : undefined;
  if (capped) {
    const name = GAME_NAMES[capped.game] ?? capped.game;
    const sort = capped.fits ? "maior-preco" : "menor-preco";
    return (
      <>
        <SearchedTerm term={term} />
        <Results
          term={term}
          title={capped.fits ? `Em estoque até ${capText(capped.cap)}` : undefined}
          result={capped.result}
          tipo={cleanTerm(params.tipo)}
          ordem={cleanTerm(params.ordem) || sort}
          startSort={sort}
          note={
            capped.fits ? undefined : (
              <SearchNotice>
                Não achamos {name} até {capText(capped.cap)}. Mostrando {name} em estoque, do menor preço.
              </SearchNotice>
            )
          }
        />
      </>
    );
  }
  // "até 50 reais" sem resultado: os selados até o preço tomam o lugar do "Em estoque agora",
  // que traria produto mais caro (lote 279). Sem nenhum até o preço, fica o bloco de sempre.
  const cap = priceCap(term);
  const cheap = cap === undefined ? [] : underPrice(catalog.sealed, cap, gameOf(term));
  const byPrice = cap !== undefined && cheap.length > 0 && result.soldOut.length === 0 ? { cap, list: cheap } : undefined;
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
          underPrice={byPrice}
        />
      )}
      {!byPrice && <InStockNow sealed={catalog.sealed} />}
    </Container>
  );
}
