import Link from "next/link";
import WhatsAppLink from "@/components/chrome/WhatsAppLink";
import { SEARCH_BUTTON, SearchTitle, SectionTitle } from "@/components/search/SearchTitle";
import type { Catalog } from "@/lib/catalog";
import { searchCatalog } from "@/lib/search";
import { searchPath } from "@/lib/search-path";
import { whatsappURL } from "@/lib/whatsapp";

const EXAMPLES = ["booster", "sleeve", "charizard"];

/** A busca não achou: ajuda a escrever de novo, o WhatsApp e por onde continuar. */
export default function NoResults({ term, parts, catalog }: { term: string; parts: string[]; catalog: Catalog }) {
  // Só sugere palavra que acha produto em estoque agora.
  const examples = EXAMPLES.filter((w) => searchCatalog(catalog, w, { exact: true }).total > 0);
  const suggestions = parts.length > 0 ? parts : examples;
  return (
    <>
      <SearchTitle>{term ? `Não achamos “${term}”` : "Buscar no site"}</SearchTitle>
      <p role="status" className="mt-3 max-w-[560px] text-base leading-8 text-[#c9c9d1]">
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

      <ByKind catalog={catalog} />
    </>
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
