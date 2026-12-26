import Link from "next/link";
import SingleCard from "@/components/SingleCard";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { ASK_TO_BRING_ORIGIN, askToBringURL } from "@/components/search/MissingSealed";
import { SEARCH_BUTTON, SEARCH_CHIP, SEARCH_GRID, SearchTitle, SectionTitle } from "@/components/search/SearchTitle";
import UnderPrice from "@/components/search/UnderPrice";
import type { Catalog } from "@/lib/catalog";
import { priceCap } from "@/lib/gift-search";
import { guideBySlug, guidePath } from "@/lib/guides";
import { giftParts, isGiftSearch, searchCatalog, type SearchResult } from "@/lib/search";
import { searchPath } from "@/lib/search-path";
import { whatsappURL } from "@/lib/whatsapp";
import type { Sealed } from "@/lib/types";

const EXAMPLES = ["booster", "sleeve", "charizard"];

// Busca só pelo número com o total ("199/165"), G390. Textos do Designer (lote-128.md).
const BY_NUMBER_SHOWN = 8;

/** G1224: as palavras sugeridas numa linha de chips de 44 px, logo abaixo da frase. */
function SearchChips({ words }: { words: string[] }) {
  return (
    <nav aria-label="Sugestões de busca" className="mt-3 flex flex-wrap gap-2">
      {words.map((w) => (
        <Link key={w} href={searchPath(w)} className={SEARCH_CHIP}>
          {w}
        </Link>
      ))}
    </nav>
  );
}

/**
 * A busca não achou: ajuda a escrever de novo, o que tem em estoque, o WhatsApp e por onde
 * continuar. G1225: `children` (Em estoque agora ou a prateleira de presente) vem logo depois
 * da frase e dos chips, antes do WhatsApp e do Ver por tipo, para o 1º produto ficar na 1ª tela.
 */
export default function NoResults({
  term,
  parts,
  catalog,
  byNumber,
  missingCardNumber,
  underPrice,
  collection,
  children,
}: {
  term: string;
  parts: string[];
  catalog: Catalog;
  byNumber?: SearchResult["byNumber"];
  /** "pikachu 025" sem a carta 025: o número digitado, sem o "#" (G1075). */
  missingCardNumber?: string;
  /** "até 50 reais": os selados em estoque até o preço (lote 279). */
  underPrice?: { cap: number; list: Sealed[] };
  /** G1053: "caixa op14", coleção de One Piece sem selado à venda (missingSealedNoResults). */
  collection?: { code: string; hasCards: boolean };
  children?: React.ReactNode;
}) {
  if (byNumber) {
    return (
      <NoResultsByNumber byNumber={byNumber} catalog={catalog}>
        {children}
      </NoResultsByNumber>
    );
  }
  // Busca de presente leva ao guia, sem sugerir carta ou booster (G306). "Até 50 reais" também
  // é de presente (lote 279).
  const gift = isGiftSearch(term) || priceCap(term) !== undefined;
  const giftGuide = gift ? guideBySlug("presente-pokemon") : undefined;
  // Só sugere palavra que acha produto em estoque agora.
  const examples = giftGuide
    ? []
    : EXAMPLES.filter((w) => searchCatalog(catalog, w, { exact: true }).total > 0);
  // Na busca de presente, a linha "Confira a escrita" sai. Só parte com nome de produto vira
  // sugestão, em "Veja o que temos de"; "anos" e "kit" não. Sem nome, a frase do guia é o status (G1083).
  const suggestions = giftGuide ? [] : parts.length > 0 ? parts : examples;
  const named = giftGuide ? giftParts(parts) : [];
  // Número de carta com zero na frente que não achou (G1075). Na busca de presente, o guia vence.
  const number = giftGuide ? undefined : missingCardNumber;
  const onlyNumber = number !== undefined && parts.length === 0 && term.replace(/^#/, "") === number;
  // G1224: com sugestão, a frase termina em ":" e as palavras vão para os chips; sem, em ".".
  const chips = collection || giftGuide ? [] : number && parts.length > 0 ? parts : onlyNumber ? [] : suggestions;
  return (
    <>
      <SearchTitle>{term ? `Não achamos “${term}”` : "Buscar no site"}</SearchTitle>
      {collection ? (
        <MissingCollection code={collection.code} hasCards={collection.hasCards} />
      ) : giftGuide ? null : (
        <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
          {number && parts.length > 0 ? (
            <>Não temos a carta {number}. Confira o número ou veja o que temos de:</>
          ) : onlyNumber ? (
            <>
              Nenhuma carta em estoque com o número {number}. Busque com o nome junto, como charizard {number}, ou
              pergunte no WhatsApp.
            </>
          ) : (
            <>
              {term ? "Confira a escrita" : "Escreva na busca do topo o nome da carta ou do produto"}
              {suggestions.length === 0
                ? "."
                : parts.length > 0
                  ? " ou busque só uma parte:"
                  : term
                    ? " ou busque uma palavra só:"
                    : ", como:"}
            </>
          )}
        </p>
      )}
      {chips.length > 0 && <SearchChips words={chips} />}

      {giftGuide && (
        <>
          {named.length > 0 && (
            <>
              <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
                Veja o que temos de:
              </p>
              <SearchChips words={named} />
            </>
          )}
          {/* G1224+G1225: a frase fica só para o leitor de tela; o botão já diz o que é. Com a
              prateleira "Em estoque até R$" ("até 50 reais"), fica visível como antes (Lead, 21952). */}
          <p
            role={named.length > 0 ? undefined : "status"}
            className={underPrice ? "mt-3 max-w-[680px] text-base leading-relaxed text-white" : "sr-only"}
          >
            Procurando um presente? O guia mostra o que comprar por pessoa e por faixa de preço.
          </p>
          <Link href={guidePath(giftGuide)} className={`${SEARCH_BUTTON} mt-3 bg-brand text-outline`}>
            VER O GUIA DE PRESENTES
          </Link>
        </>
      )}

      {underPrice && <UnderPrice cap={underPrice.cap} list={underPrice.list} />}

      {children}

      {collection ? (
        <AskWhatsApp
          term={term}
          text="Mande a mensagem pronta. A loja responde se consegue trazer."
          href={askToBringURL(collection.code)}
          origin={ASK_TO_BRING_ORIGIN}
        />
      ) : (
        <AskWhatsApp term={term} />
      )}

      <ByKind catalog={catalog} />
    </>
  );
}

// G1053: a busca da coleção está certa; o "Confira a escrita" daria a pista errada.
function MissingCollection({ code, hasCards }: { code: string; hasCards: boolean }) {
  return (
    <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
      {hasCards ? (
        <>
          Não temos selado da {code} agora. As cartas avulsas da {code} estão em{" "}
          <Link href={searchPath(code.toLowerCase())} className="text-brand-soft underline underline-offset-2">
            {code.toLowerCase()}
          </Link>
          .
        </>
      ) : (
        `Não temos selado nem carta avulsa da ${code} agora.`
      )}
    </p>
  );
}

// Só o número: a regra fica (o número sozinho não entra no resultado), mas a tela mostra
// as cartas em estoque com ele e ensina a buscar com o nome.
function NoResultsByNumber({
  byNumber,
  catalog,
  children,
}: {
  byNumber: NonNullable<SearchResult["byNumber"]>;
  catalog: Catalog;
  children?: React.ReactNode;
}) {
  const { number, singles } = byNumber;
  if (singles.length === 0) {
    return (
      <>
        <SearchTitle>{`Não achamos “${number}”`}</SearchTitle>
        <p role="status" className="mt-3 max-w-[680px] text-base leading-8 text-[#c9c9d1]">
          Nenhuma carta em estoque com o número {number}. Busque com o nome junto, como charizard {number}, ou
          pergunte no WhatsApp.
        </p>
        {children}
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
      {/* Com cartas, a grade já vem antes: o Em estoque agora fica no fim, como antes. */}
      {children}
    </>
  );
}

/**
 * "Está procurando algo específico?", com o termo já na mensagem do WhatsApp. A G1053 troca
 * só o texto, a mensagem e a origem; sem elas, fica como sempre.
 */
function AskWhatsApp({
  term,
  text = "Mande o nome do produto. A loja responde se tem.",
  href,
  origin = "busca_sem_resultado",
}: {
  term: string;
  text?: string;
  href?: string;
  origin?: string;
}) {
  return (
    <div className="sticker mt-6 max-w-[760px] rounded-[14px] bg-surface p-5 [--sh:6px]">
      <h2 className="font-display text-[22px] font-bold leading-tight text-white">
        Está procurando algo específico?
      </h2>
      <p className="mb-4 mt-2 text-[15px] leading-relaxed text-[#c9c9d1]">
        {text}
      </p>
      <WhatsAppLink
        href={
          href ??
          whatsappURL(
            term
              ? `Olá! Procurei "${term}" no site e não achei. Vocês têm?`
              : "Olá! Estou procurando um produto. Podem me ajudar?",
          )
        }
        origin={origin}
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
    // G1185: a loja vende Riftbound e o botão faltava.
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
  return (
    <nav aria-label="Ver por tipo" className="mt-8">
      <SectionTitle>Ver por tipo</SectionTitle>
      {/* 13ª volta (Designer): com 5 botões, de 1280 para cima eles cabem numa linha. A 1024, SELADOS POKEMON quebraria. */}
      <div className={`grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4${links.length === 5 ? " xl:grid-cols-5" : ""}`}>
        {links.map((l, i) => (
          <Link
            key={l.href}
            href={l.href}
            // Número ímpar de botões: o último ocupa a linha no celular, como em not-found.tsx.
            className={`${SEARCH_BUTTON} bg-royal text-white${links.length % 2 === 1 && i === links.length - 1 ? " max-sm:col-span-2" : ""}`}
          >
            {l.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
