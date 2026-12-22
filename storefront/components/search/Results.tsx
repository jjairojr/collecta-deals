import Link from "next/link";
import type { ReactNode } from "react";
import SealedCard from "@/components/SealedCard";
import SingleCard from "@/components/SingleCard";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import SearchSort from "@/components/search/SearchSort";
import { SEARCH_BUTTON, SEARCH_GRID, SearchNotice, SearchTitle, SectionTitle } from "@/components/search/SearchTitle";
import SinglesBrowse from "@/components/singles/SinglesBrowse";
import Container from "@/components/ui/Container";
import { GAME_NAMES } from "@/lib/games";
import type { Product, SearchKind, SearchResult } from "@/lib/search";
import { searchPath } from "@/lib/search-path";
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
  title,
  note,
  startSort,
}: {
  term: string;
  /** G937: "Pikachu para presente", no lugar do termo entre aspas. */
  title?: string;
  result: SearchResult;
  tipo: string;
  ordem: string;
  /** Logo abaixo do título: a linha do guia de presentes (G937) ou o aviso do teto de preço. */
  note?: ReactNode;
  /** #435: a ordem de partida das cartas quando a página manda a lista por preço. */
  startSort?: string;
}) {
  const { order, total, corrected, missingNumber } = result;
  const listOf: Record<SearchKind, Product[]> = {
    sealed: result.sealed,
    single: result.singles,
    accessory: result.accessories,
  };
  const open = order.length === 1 ? order[0] : order.find((k) => KINDS[k].tipo === tipo);
  const preorder = order.some((k) => listOf[k].some((p) => p.kind !== "single" && p.shipsFrom));

  const head = (
    <>
      <SearchTitle>{title ?? `“${missingNumber?.shown ?? corrected ?? term}”`}</SearchTitle>
      {note}
      {missingNumber && (
        <SearchNotice>
          Não achamos o número {missingNumber.number}. Mostrando “{missingNumber.shown}” em estoque.
        </SearchNotice>
      )}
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
          startSort={startSort}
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
            <Grid list={sortProducts(listOf[open], ordem)} />
          </div>
        </div>
      ) : (
        order.map((k, i) => (
          <section key={k} className={i === 0 ? "mt-8" : "mt-11"}>
            <SectionTitle>{KINDS[k].label}</SectionTitle>
            <Grid list={listOf[k].slice(0, PREVIEW)} />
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

function Grid({ list }: { list: Product[] }) {
  return (
    <div className={SEARCH_GRID}>
      <TrackViewItemList items={list} listId="busca" listName="Busca do site" />
      {list.map((p) =>
        p.kind === "single" ? <SingleCard key={p.slug} item={p} showLanguage /> : <SealedCard key={p.slug} item={p} />,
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
