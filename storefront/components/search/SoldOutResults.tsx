import Link from "next/link";
import { SEARCH_GRID } from "@/components/search/SearchTitle";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import { gameArtHue } from "@/lib/games";
import type { Product } from "@/lib/search";

const SHOWN = 4;
const PATH: Record<Product["kind"], string> = { single: "/carta", sealed: "/selado", accessory: "/acessorio" };

// Produto que o site tem e está sem estoque. Sem preço: o cartão leva à página dele,
// que já tem o "Perguntar no WhatsApp".
export default function SoldOutResults({ items }: { items: Product[] }) {
  return (
    <>
      <p role="status" className="mt-2 text-base text-muted">
        Temos a página, mas está esgotado agora.
      </p>
      <div className={`mt-6 ${SEARCH_GRID}`}>
        {items.slice(0, SHOWN).map((p) => (
          <SoldOutCard key={p.slug} item={p} />
        ))}
      </div>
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
          list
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
