// COMPRAR AGORA, logo abaixo do ADICIONAR na página do selado, do acessório e da carta:
// põe no carrinho como o ADICIONAR e leva direto ao checkout. Some com o esgotado,
// porque fica no mesmo bloco do ADICIONAR.

/** item_list_name do add_to_cart (GA4) e content_category do AddToCart (Pixel). */
export const BUY_NOW_LIST = "comprar_agora";

/**
 * G1131: o COMPRAR AGORA da barra fixa do selado (G1129) com a lista própria, para separar o que
 * a barra vende do que o botão da página vende. Começa com "barra_", como as outras barras.
 */
export const BAR_BUY_NOW_LIST = "barra_comprar_agora";

/** As duas listas do COMPRAR AGORA: põem no carrinho sem somar (ensure) e vão ao checkout. */
export function isBuyNow(list?: string): boolean {
  return list === BUY_NOW_LIST || list === BAR_BUY_NOW_LIST;
}

/** Mesmo tamanho do ADICIONAR (52 px no celular), cor clara para não competir com ele. */
export const BUY_NOW_BUTTON =
  "arcade-press sticker h-[52px] rounded-[10px] bg-brand-soft px-2 font-pixel text-[11px] text-outline lg:h-auto lg:px-6 lg:py-3.5";
