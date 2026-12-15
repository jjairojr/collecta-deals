import Link from "next/link";

// The free shipping line under the price of every product page (lote 164): the hero seal in
// a smaller size (Designer, design.md "Lote 164"), with a 3px border and shadow, 15px bold
// and only as wide as its text, so it never looks like the ADICIONAR button. The text comes
// whole from productFreeShippingLine (the server's minimum), which already leaves the line
// out without a minimum (at any price: no ceiling since #226). Tapping it opens /frete.
//
// tone "escuro" is for the single card and slab page (SingleDetailView), where ADICIONAR AO
// CARRINHO is pink too: a pink line there read as a third buy button (Designer P2, review of
// bafe13be). Same text and size, dark fill with a pink border and pink shadow. It skips
// .sticker, whose outline-colored border and shadow would win over the pink ones.
//
// Abaixo de 380 px de largura a letra cai para 13 px (Proposta 2 do #273): a 360 a faixa cabe
// numa linha em vez de duas e devolve 22 px ao COMPRAR AGORA. Mesmo texto. A 390 nada muda.
// Na carta e no slab a caixa do preço é mais estreita, então a escura vai a 12 px e 8 px de
// lado (lote 196, G645), junto com os 16 px de lado da caixa em SingleDetailView.
export default function FreeShippingLine({ text, tone = "rosa" }: { text: string; tone?: "rosa" | "escuro" }) {
  const rest = text.replace(/^Frete grátis\s*/i, "");
  const escuro = tone === "escuro";
  return (
    <Link
      href="/frete"
      data-linha-frete
      data-tom={tone}
      className={
        escuro
          ? "mt-3 inline-flex w-fit max-w-full items-center self-start rounded-[8px] border-[3px] border-brand bg-outline px-3 py-2 font-display text-[15px] font-bold leading-tight max-[379px]:px-2 max-[379px]:text-[12px] text-white shadow-[3px_3px_0_#F6559B] transition-transform duration-75 active:translate-x-[3px] active:translate-y-[3px] active:shadow-none"
          : "arcade-press sticker mt-3 inline-flex w-fit max-w-full items-center self-start rounded-[8px] border-[3px]! bg-brand px-3 py-2 font-display text-[15px] font-bold leading-tight max-[379px]:text-[13px] text-outline"
      }
      style={escuro ? undefined : { ["--sh" as string]: "3px" }}
    >
      <span>
        <span className={escuro ? "font-extrabold uppercase text-brand-soft" : "font-extrabold uppercase"}>Frete grátis</span> {rest}
        <span aria-hidden="true"> ›</span>
      </span>
    </Link>
  );
}
