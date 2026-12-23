import Link from "next/link";
import { Grid, KINDS } from "@/components/search/Results";
import { SEARCH_BUTTON, SEARCH_GRID, SectionTitle } from "@/components/search/SearchTitle";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import { gameArtHue } from "@/lib/games";
import type { Product, SearchResult } from "@/lib/search";
import { searchPath } from "@/lib/search-path";

const SHOWN = 4;
const PATH: Record<Product["kind"], string> = { single: "/carta", sealed: "/selado", accessory: "/acessorio" };

// Produto que o site tem e está sem estoque. Sem preço: o cartão leva à página dele,
// que já tem o "Perguntar no WhatsApp".
export default function SoldOutResults({ items, inStock }: { items: Product[]; inStock?: SearchResult["inStock"] }) {
  const soldOut = (
    <div className={`mt-6 ${SEARCH_GRID}`}>
      {items.slice(0, SHOWN).map((p) => (
        <SoldOutCard key={p.slug} item={p} />
      ))}
    </div>
  );
  if (!inStock) {
    return (
      <>
        <p role="status" className="mt-2 text-base text-muted">
          Temos a página, mas está esgotado agora.
        </p>
        {soldOut}
      </>
    );
  }
  // G1004 (Designer, "Lote 302"): o que está em estoque com uma parte do termo vem antes.
  const { part, items: stock, kinds } = inStock;
  const n = stock.length;
  return (
    <>
      <p role="status" className="mt-2 text-base text-muted">
        Esgotado agora. Em estoque com “
        <Link href={searchPath(part)} className="text-brand-soft underline underline-offset-2">
          {part}
        </Link>
        ”: {n} {n === 1 ? "produto" : "produtos"}.
      </p>
      <div className="mt-6">
        <Grid list={stock.slice(0, SHOWN)} />
      </div>
      {n > SHOWN && (
        <div className="mt-6 flex justify-center">
          <Link href={searchPath(part)} className={`${SEARCH_BUTTON} bg-royal text-white`}>
            {kinds.length === 1 ? KINDS[kinds[0]].all(n) : `VER OS ${n} PRODUTOS`}
          </Link>
        </div>
      )}
      <section className="mt-11">
        <SectionTitle>Esgotado</SectionTitle>
        <p className="text-base text-muted">Temos a página, mas está esgotado agora.</p>
        {soldOut}
      </section>
    </>
  );
}

function SoldOutCard({ item }: { item: Product }) {
  const single = item.kind === "single";
  const details = single ? [item.set, item.number, item.variant].filter(Boolean).join(" · ") : item.meta;
  return (
    <Link
      href={`${PATH[item.kind]}/${item.slug}`}
      className="arcade-press sticker flex flex-col overflow-hidden rounded-[14px] bg-surface"
    >
      <div className={`relative border-b-4 border-outline ${single ? "aspect-[5/7]" : "h-[196px]"}`}>
        <ArtPlaceholder
          hue={gameArtHue(item.game)}
          label={single ? "FOTO DA CARTA" : "FOTO DO PRODUTO"}
          imageURL={item.imageURL}
          alt={item.name}
        />
        <span className="absolute bottom-2 right-2 bg-outline px-1.5 py-1 font-pixel text-[8px] text-white">
          ESGOTADO
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3.5">
        <h2 className="font-display line-clamp-3 text-[17px] font-bold leading-tight text-white">{item.name}</h2>
        <p className="line-clamp-2 text-xs text-muted">{details}</p>
        <span className="sticker mt-auto flex min-h-11 w-full items-center justify-center rounded-[8px] bg-brand-soft px-2 text-center font-pixel text-[9px] text-outline [--sh:3px]">
          PERGUNTAR
        </span>
      </div>
    </Link>
  );
}
