import Link from "next/link";
import SealedGrid from "@/components/SealedGrid";
import SingleCard from "@/components/SingleCard";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { SEARCH_BUTTON, SEARCH_GRID, SearchTitle, SectionTitle } from "@/components/search/SearchTitle";
import UnderPrice from "@/components/search/UnderPrice";
import type { Catalog } from "@/lib/catalog";
import { priceCap } from "@/lib/gift-search";
import { guideBySlug, guidePath } from "@/lib/guides";
import { MISSING_GAME_TITLE, standardSleeves, type MissingGame } from "@/lib/missing-game";
import { isGiftSearch, searchCatalog, type SearchResult } from "@/lib/search";
import { searchPath } from "@/lib/search-path";
import { whatsappURL } from "@/lib/whatsapp";
import type { Sealed } from "@/lib/types";

// Palavras de exemplo pelo jogo da busca (G1006). Pokémon, outro jogo e sem jogo: as de sempre.
const EXAMPLES: Record<string, string[]> = { onepiece: ["luffy", "zoro", "booster one piece"] };
const EXAMPLES_ALL = ["booster", "sleeve", "charizard"];

// Busca só pelo número com o total ("199/165"), G390. Textos do Designer (lote-128.md).
const BY_NUMBER_SHOWN = 8;

// Jogo que a loja não tem (G1033): até 4 sleeves, 2 linhas de 2 no celular.
const SLEEVES_SHOWN = 4;

/** A busca não achou: ajuda a escrever de novo, o WhatsApp e por onde continuar. */
export default function NoResults({
  term,
  parts,
  catalog,
  byNumber,
  underPrice,
  game,
  missing,
}: {
  term: string;
  parts: string[];
  catalog: Catalog;
  byNumber?: SearchResult["byNumber"];
  /** "até 50 reais": os selados em estoque até o preço (lote 279). */
  underPrice?: { cap: number; list: Sealed[] };
  /** O jogo da busca, quando um decide (G1006). */
  game?: string;
  /** O jogo da busca que a loja não tem (G1033). */
  missing?: MissingGame;
}) {
  if (byNumber) {
    return <NoResultsByNumber byNumber={byNumber} catalog={catalog} />;
  }
  if (missing) {
    return <NoResultsMissingGame term={term} missing={missing} catalog={catalog} />;
  }
  // Busca de presente leva ao guia, sem sugerir carta ou booster (G306). "Até 50 reais" também
  // é de presente (lote 279).
  const gift = isGiftSearch(term) || priceCap(term) !== undefined;
  const giftGuide = gift ? guideBySlug("presente-pokemon") : undefined;
  // Só sugere palavra que acha produto em estoque agora.
  const examples = giftGuide
    ? []
    : (EXAMPLES[game ?? ""] ?? EXAMPLES_ALL).filter((w) => searchCatalog(catalog, w, { exact: true }).total > 0);
  const suggestions = parts.length > 0 ? parts : examples;
  return (
    <>
      <SearchTitle>{term ? `Não achamos “${term}”` : "Buscar no site"}</SearchTitle>
      <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
        {term ? "Confira a escrita" : "Escreva na busca do topo o nome da carta ou do produto"}
        {suggestions.length > 0 && (
          <>
            {parts.length > 0 ? " ou busque só uma parte, como " : term ? " ou busque uma palavra só, como " : ", como "}
            {suggestions.map((w, i) => (
              <span key={w}>
                {i > 0 && (i === suggestions.length - 1 ? " ou " : ", ")}
                <Link href={searchPath(w)} className="text-brand-soft underline underline-offset-2">
                  {w}
                </Link>
              </span>
            ))}
          </>
        )}
        .
      </p>

      {giftGuide && (
        <>
          <p className="mt-4 max-w-[680px] text-base leading-relaxed text-white">
            Procurando um presente? O guia mostra o que comprar por pessoa e por faixa de preço.
          </p>
          <Link href={guidePath(giftGuide)} className={`${SEARCH_BUTTON} mt-3 bg-brand text-outline`}>
            VER O GUIA DE PRESENTES
          </Link>
        </>
      )}

      {underPrice && <UnderPrice cap={underPrice.cap} list={underPrice.list} />}

      <AskWhatsApp term={term} />

      <ByKind catalog={catalog} />
    </>
  );
}

// Só o número: a regra fica (o número sozinho não entra no resultado), mas a tela mostra
// as cartas em estoque com ele e ensina a buscar com o nome.
function NoResultsByNumber({
  byNumber,
  catalog,
}: {
  byNumber: NonNullable<SearchResult["byNumber"]>;
  catalog: Catalog;
}) {
  const { number, singles } = byNumber;
  if (singles.length === 0) {
    return (
      <>
        <SearchTitle>{`Não achamos “${number}”`}</SearchTitle>
        {/* Sem exemplo fixo: "charizard 025/165" dava 0 em quase todo número (Designer, "Telas de busca"). */}
        <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
          Nenhuma carta em estoque com o número {number}. Busque com o nome da carta junto, ou pergunte no WhatsApp.
        </p>
        <AskWhatsApp term={number} />
        <ByKind catalog={catalog} />
      </>
    );
  }
  // O exemplo é a 1ª carta da grade, sem o que vem entre parênteses, e acha a carta de
  // fato. Número só de algarismos vai com o total ("charizard ex 199/165"); com letras
  // ("GG30/GG70"), com o número da carta ("pikachu GG30"), que é o que acha.
  const first = singles[0];
  const example = `${first.name.replace(/\s*\([^)]*\)/g, "").toLowerCase()} ${
    /^\d+\/\d+$/.test(number) ? number : first.number
  }`;
  const more = singles.length - BY_NUMBER_SHOWN;
  return (
    <>
      <SearchTitle>{`“${number}”`}</SearchTitle>
      <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
        Cartas com o número {number}. Confira a coleção.
      </p>
      <section aria-label={`Cartas com o número ${number}`} className="mt-6">
        <div className={SEARCH_GRID}>
          {singles.slice(0, BY_NUMBER_SHOWN).map((s) => (
            <SingleCard key={s.slug} item={s} showLanguage />
          ))}
        </div>
      </section>
      <p className="mt-6 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
        {more === 1 && "Mais 1 carta com este número. "}
        {more > 1 && `Mais ${more} cartas com este número. Busque com o nome para achar a sua. `}
        Para ir direto, busque com o nome:{" "}
        <Link href={searchPath(example)} className="text-brand-soft underline underline-offset-2">
          {example}
        </Link>
        .
      </p>
      <AskWhatsApp term={number} />
      <ByKind catalog={catalog} />
    </>
  );
}

// A escrita está certa: a loja é que não tem o jogo. Sem "Confira a escrita" e sem exemplos.
// O sleeve standard da loja serve ou não no jogo: o mapa diz (lib/missing-game.ts).
function NoResultsMissingGame({ term, missing, catalog }: { term: string; missing: MissingGame; catalog: Catalog }) {
  const { name, sleeveFits } = missing;
  const standard = sleeveFits ? standardSleeves(catalog) : [];
  // "sleeve" e o nome do jogo: o resultado de "sleeve", só os standard. Sem nenhum, a tela de baixo.
  if (missing.sleeves && standard.length > 0) {
    return (
      <>
        <SearchTitle>{`Sleeves para ${name}`}</SearchTitle>
        <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
          O tamanho standard serve nas cartas de {name}.
        </p>
        <div className="mt-6">
          <SealedGrid list={standard} listId="busca_sleeves_do_jogo" listName="Busca: sleeves que servem no jogo" />
        </div>
      </>
    );
  }
  const sleeves = standard.slice(0, SLEEVES_SHOWN);
  return (
    <>
      <SearchTitle>{`${MISSING_GAME_TITLE} ${name}`}</SearchTitle>
      <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
        {!sleeveFits
          ? `As cartas de ${name} são menores, e o sleeve standard da loja fica folgado nelas.`
          : sleeves.length > 0
            ? `Mas o sleeve standard da loja serve nas cartas de ${name}.`
            : "Pergunte no WhatsApp se a loja consegue trazer."}
      </p>
      {sleeves.length > 0 && (
        <section className="mt-6">
          <SectionTitle>{`Sleeves que servem em ${name}`}</SectionTitle>
          <SealedGrid list={sleeves} listId="busca_sleeves_do_jogo" listName="Busca: sleeves que servem no jogo" />
          <Link href={searchPath("sleeve")} className={`${SEARCH_BUTTON} bg-brand text-outline mt-4 w-full sm:w-auto`}>
            VER TODOS OS SLEEVES
          </Link>
        </section>
      )}
      <AskWhatsApp term={term} />
      <ByKind catalog={catalog} />
    </>
  );
}

/** "Está procurando algo específico?", com o termo já na mensagem do WhatsApp. */
function AskWhatsApp({ term }: { term: string }) {
  return (
    <div className="sticker mt-6 max-w-[760px] rounded-[14px] bg-surface p-5 [--sh:6px]">
      <h2 className="font-display text-[22px] font-bold leading-tight text-white">
        Está procurando algo específico?
      </h2>
      <p className="mb-4 mt-2 text-[15px] leading-relaxed text-[#c9c9d1]">
        Mande o nome do produto. A loja responde se tem.
      </p>
      <WhatsAppLink
        href={whatsappURL(
          term
            ? `Olá! Procurei "${term}" no site e não achei. Vocês têm?`
            : "Olá! Estou procurando um produto. Podem me ajudar?",
        )}
        origin="busca_sem_resultado"
        className={`${SEARCH_BUTTON} w-full bg-brand-soft text-outline sm:max-w-[340px]`}
      >
        PERGUNTAR NO WHATSAPP
      </WhatsAppLink>
    </div>
  );
}

function ByKind({ catalog }: { catalog: Catalog }) {
  const { singles, sealed, accessories } = catalog;
  const links = [
    { label: "SELADOS POKEMON", href: "/selado/pokemon", show: sealed.some((s) => s.game === "pokemon") },
    { label: "CARTAS POKEMON", href: "/singles/pokemon", show: singles.some((s) => s.game === "pokemon") },
    {
      label: "ONE PIECE",
      href: "/one-piece-card-game",
      show: [...sealed, ...singles].some((s) => s.game === "onepiece"),
    },
    { label: "ACESSORIOS", href: "/acessorios", show: accessories.length > 0 },
  ].filter((l) => l.show);
  if (links.length === 0) {
    return null;
  }
  return (
    <nav aria-label="Ver por tipo" className="mt-8">
      <SectionTitle>Ver por tipo</SectionTitle>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className={`${SEARCH_BUTTON} bg-royal text-white`}>
            {l.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
