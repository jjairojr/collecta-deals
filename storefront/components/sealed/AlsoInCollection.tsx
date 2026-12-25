import TrackViewItemList from "@/components/analytics/TrackViewItemList";
import SelectSealedLink from "@/components/sealed/SelectSealedLink";
import ArtPlaceholder from "@/components/ui/ArtPlaceholder";
import { brl, pixelText } from "@/lib/format";
import { preorderCard } from "@/lib/preorder";
import { languageOf } from "@/lib/sealed-guide";
import type { Sealed } from "@/lib/types";

// Cartões baixos no alto da página da coleção, para a lista dela continuar perto do
// começo. No celular é uma fila que rola de lado, e o segundo cartão aparece cortado
// para mostrar isso; a partir de 640px, duas colunas; de 1024px, quatro.
export default function AlsoInCollection({
  title,
  text,
  items,
  listId,
}: {
  title: string;
  text: string;
  items: Sealed[];
  listId: string;
}) {
  return (
    <section className="mt-6 max-sm:mt-0">
      <TrackViewItemList items={items} listId={listId} listName={title} />
      <h2 className="font-display text-2xl font-bold leading-[1.1] text-white">{title}</h2>
      <p className="mt-1.5 text-sm leading-[1.4] text-muted">{text}</p>
      <div className="-mr-5 mt-3 flex snap-x gap-3 overflow-x-auto pb-2 pr-5 [scrollbar-width:none] sm:mr-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:overflow-visible sm:pr-0 lg:grid-cols-4 lg:gap-5 [&::-webkit-scrollbar]:hidden">
        {items.map((s) => {
          const language = languageOf(s);
          return (
            <SelectSealedLink
              key={s.slug}
              item={s}
              listName={title}
              className="sticker flex min-h-[92px] w-[296px] shrink-0 snap-start overflow-hidden rounded-[14px] bg-brand-soft [--sh:4px] sm:w-auto"
            >
              <span className="relative block w-[76px] shrink-0 border-r-4 border-outline bg-white">
                <span className="absolute inset-0 block p-1.5">
                  <ArtPlaceholder label="FOTO" imageURL={s.imageURL} fit="contain" sizes="76px" />
                </span>
              </span>
              <span className="flex min-w-0 flex-1 flex-col items-start gap-[5px] px-3 py-2.5">
                {language && (
                  <span className="bg-brand px-1.5 py-1 font-pixel text-[8px] leading-none text-outline">
                    {pixelText(language)}
                  </span>
                )}
                <span className="font-display text-[15px] font-bold leading-[1.2] text-outline">
                  {s.name.replace(/^\(CHN\)\s*/i, "")}
                </span>
                {s.shipsFrom && (
                  <span className="text-xs font-bold text-royal">{preorderCard({ ...s, shipsFrom: s.shipsFrom })}</span>
                )}
                <span className="mt-auto font-pixel text-[11px] leading-normal text-royal">
                  {brl(s.price)} <span className="text-[8px]">NO PIX</span>
                </span>
              </span>
            </SelectSealedLink>
          );
        })}
      </div>
    </section>
  );
}
