import Link from "next/link";
import SealedCard from "@/components/SealedCard";
import SingleCard from "@/components/SingleCard";
import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import MissingSealed from "@/components/search/MissingSealed";
import SearchSort from "@/components/search/SearchSort";
import { SEARCH_BUTTON, SEARCH_GRID, SearchTitle, SectionTitle } from "@/components/search/SearchTitle";
import SinglesBrowse from "@/components/singles/SinglesBrowse";
import Container from "@/components/ui/Container";
import { GAME_NAMES } from "@/lib/games";
import { LIST_PRIORITY } from "@/lib/list-priority";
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

// G1060: com uma aba aberta, o texto de cima conta só a aba, com o nome do tipo.
const NOUN: Record<SearchKind, [string, string]> = {
  sealed: ["selado", "selados"],
  single: ["carta", "cartas"],
  accessory: ["acessório", "acessórios"],
};

// Quantos de cada tipo aparecem em "Tudo", antes do botão da lista inteira.
const PREVIEW = 4;

export default function Results({
  term,
  result,
  tipo,
  ordem,
  defaultOrder,
  missingSealed,
}: {
  term: string;
  result: SearchResult;
  tipo: string;
  ordem: string;
  /** G1359: "booster barato" abre do menor preço, também no "Tudo". */
  defaultOrder?: string;
  /** G1052: a coleção de One Piece sem selado à venda ("OP14"). */
  missingSealed?: string;
}) {
  const { order, total, corrected } = result;
  const listOf: Record<SearchKind, Product[]> = {
    sealed: result.sealed,
    single: result.singles,
    accessory: result.accessories,
  };
  const open = order.length === 1 ? order[0] : order.find((k) => KINDS[k].tipo === tipo);
  const tab = order.length > 1 ? open : undefined;
  const shown = tab ? listOf[tab].length : total;
  const noun = tab ? NOUN[tab][shown === 1 ? 0 : 1] : shown === 1 ? "produto" : "produtos";
  const preorder = (tab ? [tab] : order).some((k) => listOf[k].some((p) => p.kind !== "single" && p.shipsFrom));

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
        {shown.toLocaleString("pt-BR")} {noun} {preorder ? "à venda" : "em estoque"}
      </p>
      {missingSealed && <MissingSealed code={missingSealed} />}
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
          initialSort={defaultOrder}
        />
      </>
    );
  }

  return (
    <Container className="pb-16 pt-7">
      {head}
      {open ? (
        <div className="mt-6">
          <SearchSort current={ordem} fallback={defaultOrder} />
          <div className="mt-6">
            <Grid list={sortProducts(listOf[open], ordem || defaultOrder || "")} priorityCount={LIST_PRIORITY} />
          </div>
        </div>
      ) : (
        order.map((k, i) => (
          <section key={k} className={i === 0 ? "mt-8" : "mt-11"}>
            <SectionTitle>{KINDS[k].label}</SectionTitle>
            <Grid
              list={(defaultOrder ? sortProducts(listOf[k], defaultOrder) : listOf[k]).slice(0, PREVIEW)}
              priorityCount={i === 0 ? LIST_PRIORITY : 0}
            />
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

function Grid({ list, priorityCount }: { list: Product[]; priorityCount: number }) {
  return (
    <div className={SEARCH_GRID}>
      <TrackViewItemList items={list} listId="busca" listName="Busca do site" />
      {list.map((p, i) =>
        p.kind === "single" ? (
          <SingleCard key={p.slug} item={p} showLanguage priority={i < priorityCount} />
        ) : (
          <SealedCard key={p.slug} item={p} priority={i < priorityCount} />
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
