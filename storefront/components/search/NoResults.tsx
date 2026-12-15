import Link from "next/link";
import SingleCard from "@/components/SingleCard";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { SEARCH_BUTTON, SEARCH_GRID, SearchTitle, SectionTitle } from "@/components/search/SearchTitle";
import type { Catalog } from "@/lib/catalog";
import { guideBySlug, guidePath } from "@/lib/guides";
import { isGiftSearch, searchCatalog, type SearchResult } from "@/lib/search";
import { searchPath } from "@/lib/search-path";
import { whatsappURL } from "@/lib/whatsapp";

// G624: com Riftbound, uma busca de cada jogo.
const EXAMPLES = ["booster", "charizard", "luffy", "riftbound"];

// Busca só pelo número com o total ("199/165"), G390. Textos do Designer (lote-128.md).
const BY_NUMBER_SHOWN = 8;

/** A busca não achou: ajuda a escrever de novo, o WhatsApp e por onde continuar. */
export default function NoResults({
  term,
  parts,
  catalog,
  byNumber,
}: {
  term: string;
  parts: string[];
  catalog: Catalog;
  byNumber?: SearchResult["byNumber"];
}) {
  if (byNumber) {
    return <NoResultsByNumber byNumber={byNumber} catalog={catalog} />;
  }
  // Busca de presente leva ao guia, sem sugerir carta ou booster (G306).
  const giftGuide = isGiftSearch(term) ? guideBySlug("presente-pokemon") : undefined;
  // Só sugere palavra que acha produto em estoque agora.
  const examples = giftGuide
    ? []
    : EXAMPLES.filter((w) => searchCatalog(catalog, w, { exact: true }).total > 0);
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
  const { number, singles, sameTotal } = byNumber;
  if (singles.length === 0) {
    return (
      <>
        <SearchTitle>{`Não achamos “${number}”`}</SearchTitle>
        <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
          Nenhuma carta em estoque com o número {number}. Busque com o nome junto, como charizard {number}, ou
          pergunte no WhatsApp.
        </p>
        <AskWhatsApp term={number} />
        <ByKind catalog={catalog} />
      </>
    );
  }
  // O exemplo é a 1ª carta da coleção pedida (total igual, G616), sem o que vem entre
  // parênteses, e acha a carta de fato. Número só de algarismos vai com o total
  // ("charizard ex 199/165"); com letras ("GG30/GG70"), com o número da carta ("pikachu
  // GG30"), que é o que acha. Sem carta da coleção pedida, só o número, sem nome.
  const first = sameTotal > 0 ? singles[0] : undefined;
  const example =
    first &&
    `${first.name.replace(/\s*\([^)]*\)/g, "").toLowerCase()} ${/^\d+\/\d+$/.test(number) ? number : first.number}`;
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
        {example ? (
          <>
            Para ir direto, busque com o nome:{" "}
            <Link href={searchPath(example)} className="text-brand-soft underline underline-offset-2">
              {example}
            </Link>
            .
          </>
        ) : (
          `Para ir direto, busque com o nome da carta e o número ${number}.`
        )}
      </p>
      <AskWhatsApp term={number} />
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
    {
      label: "RIFTBOUND",
      href: "/riftbound",
      show: [...sealed, ...singles].some((s) => s.game === "riftbound"),
    },
    { label: "ACESSORIOS", href: "/acessorios", show: accessories.length > 0 },
  ].filter((l) => l.show);
  if (links.length === 0) {
    return null;
  }
  // Número ímpar de botões: o último ocupa a linha no celular. Com 5 (G624), cabem numa
  // linha só no computador; no tablet, o 5º fica sozinho na 2ª linha, inteiro.
  const five = links.length === 5;
  const last = five
    ? "col-span-2 sm:col-span-4 lg:col-span-1"
    : links.length % 2 === 1
      ? "col-span-2 sm:col-span-1"
      : "";
  return (
    <nav aria-label="Ver por tipo" className="mt-8">
      <SectionTitle>Ver por tipo</SectionTitle>
      <div className={`grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4 ${five ? "lg:grid-cols-5" : ""}`}>
        {links.map((l, i) => (
          <Link
            key={l.href}
            href={l.href}
            className={`${SEARCH_BUTTON} bg-royal text-white ${i === links.length - 1 ? last : ""}`}
          >
            {l.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
