import Link from "next/link";
import SealedCard from "@/components/SealedCard";
import SingleCard from "@/components/SingleCard";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import SearchSort from "@/components/search/SearchSort";
import { SEARCH_BUTTON, SEARCH_GRID, SearchTitle, SectionTitle } from "@/components/search/SearchTitle";
import SinglesBrowse from "@/components/singles/SinglesBrowse";
import Container from "@/components/ui/Container";
import { FIRST_CARDS, isFirstCard } from "@/lib/first-cards";
import { pixelText } from "@/lib/format";
import { GAME_NAMES } from "@/lib/games";
import type { Product, SearchKind, SearchResult } from "@/lib/search";
import { searchedCollections } from "@/lib/search-collections";
import { searchPath } from "@/lib/search-path";
import { setPath } from "@/lib/sets";
import { collectionNamed } from "@/lib/titles";
import { sortProducts } from "@/lib/sort";
import { packSingles } from "@/lib/singles-pack";
import type { Single } from "@/lib/types";

const KINDS: Record<SearchKind, { tipo: string; label: string; all: (n: number) => string }> = {
  sealed: { tipo: "selados", label: "Selados", all: (n) => `VER OS ${n} SELADOS` },
  single: { tipo: "cartas", label: "Cartas", all: (n) => `VER AS ${n} CARTAS` },
  accessory: { tipo: "acessorios", label: "Acessórios", all: (n) => `VER OS ${n} ACESSORIOS` },
};

// Quantos de cada tipo aparecem em "Tudo", antes do botão da lista inteira.
const PREVIEW = 4;

export default function Results({
  term,
  result,
  tipo,
  ordem,
}: {
  term: string;
  result: SearchResult;
  tipo: string;
  ordem: string;
}) {
  const { order, total, corrected } = result;
  const listOf: Record<SearchKind, Product[]> = {
    sealed: result.sealed,
    single: result.singles,
    accessory: result.accessories,
  };
  const open = order.length === 1 ? order[0] : order.find((k) => KINDS[k].tipo === tipo);
  const preorder = order.some((k) => listOf[k].some((p) => p.kind !== "single" && p.shipsFrom));
  const collections = searchedCollections(corrected ?? term, result.singles);
  // G626: a busca que mistura jogos ("radiance": caixas Riftbound e cartas Pokémon) diz o
  // jogo em cada card. Acessório não tem jogo.
  const mixed = new Set([...result.sealed, ...result.singles].map((p) => p.game)).size > 1;

  const head = (
    <>
      <SearchTitle>“{corrected ?? term}”</SearchTitle>
      {corrected && (
        <p className="mt-2 text-sm text-muted">
          Mostrando resultado para “{corrected}”.{" "}
          <Link
            href={searchPath(term, { exato: "1" })}
            className="inline-block py-2 text-brand-soft underline underline-offset-2"
          >
            Buscar “{term}” mesmo assim
          </Link>
        </p>
      )}
      <p role="status" className="mt-2 text-sm text-muted">
        {total.toLocaleString("pt-BR")} {total === 1 ? "produto" : "produtos"} {preorder ? "à venda" : "em estoque"}
      </p>
      {collections.length > 0 && (
        <div className="flex flex-wrap gap-3">
          {collections.map((c) => (
            <Link
              key={`${c.game}/${c.code}`}
              href={setPath(c.game, c.code)}
              className="arcade-press sticker mt-4 inline-flex min-h-[44px] items-center rounded-[10px] bg-royal px-4 py-2.5 font-pixel text-[9px] text-white [--sh:4px]"
            >
              {pixelText(`Ver coleção ${collectionNamed(c.game, c.code)}`)} · {`${c.count}\u00a0›`}
            </Link>
          ))}
        </div>
      )}
      {order.length > 1 && (
        <nav
          aria-label="Tipo de produto"
          className="-mx-5 mt-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
        >
          <TypeLink href={searchPath(term)} active={!open} label="Tudo" count={total} />
          {(["sealed", "single", "accessory"] as const)
            .filter((k) => listOf[k].length > 0)
            .map((k) => (
              <TypeLink
                key={k}
                href={searchPath(term, { tipo: KINDS[k].tipo })}
                active={open === k}
                label={KINDS[k].label}
                count={listOf[k].length}
              />
            ))}
        </nav>
      )}
    </>
  );

  if (open === "single") {
    const games = gamesOf(result.singles);
    return (
      <>
        <Container className="pt-7">{head}</Container>
        <SinglesBrowse
          key={term}
          catalog={packSingles(result.singles)}
          games={games}
          navGames={games}
          searchTerm={term}
          filtersOnTop
        />
      </>
    );
  }

  return (
    <Container className="pb-16 pt-7">
      {head}
      {open ? (
        <div className="mt-6">
          <SearchSort current={ordem} />
          <div className="mt-6">
            <Grid list={sortProducts(listOf[open], ordem)} first={FIRST_CARDS} showGame={mixed} />
          </div>
        </div>
      ) : (
        order.map((k, i) => (
          <section key={k} className={i === 0 ? "mt-8" : "mt-11"}>
            <SectionTitle>{KINDS[k].label}</SectionTitle>
            {/* Só a 1ª seção está na 1ª tela: as outras carregam como antes. */}
            <Grid list={listOf[k].slice(0, PREVIEW)} first={i === 0 ? FIRST_CARDS : 0} showGame={mixed} />
            {listOf[k].length > PREVIEW && (
              <div className="mt-6 flex justify-center">
                <Link
                  href={searchPath(term, { tipo: KINDS[k].tipo })}
                  className={`${SEARCH_BUTTON} bg-royal text-white`}
                >
                  {KINDS[k].all(listOf[k].length)}
                </Link>
              </div>
            )}
          </section>
        ))
      )}
    </Container>
  );
}

function Grid({ list, first, showGame }: { list: Product[]; first: number; showGame: boolean }) {
  return (
    <div className={SEARCH_GRID}>
      <TrackViewItemList items={list} listId="busca" listName="Busca do site" />
      {list.map((p, i) =>
        p.kind === "single" ? (
          <SingleCard key={p.slug} item={p} showLanguage showGame={showGame} priority={isFirstCard(i, first)} />
        ) : (
          <SealedCard key={p.slug} item={p} showGame={showGame} priority={isFirstCard(i, first)} />
        ),
      )}
    </div>
  );
}

function TypeLink({ href, active, label, count }: { href: string; active: boolean; label: string; count: number }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-11 shrink-0 items-center gap-2 rounded-[8px] border-[3px] border-outline px-3.5 text-sm font-bold transition-colors ${
        active ? "bg-brand-soft text-outline" : "bg-outline text-[#c9c9d1] hover:text-white"
      }`}
    >
      {label} <span className="font-medium">{count.toLocaleString("pt-BR")}</span>
    </Link>
  );
}

function gamesOf(singles: Single[]): { id: string; label: string }[] {
  const out = new Map(singles.map((s) => [s.game, GAME_NAMES[s.game] ?? s.gameLabel]));
  return [...out].map(([id, label]) => ({ id, label }));
}
