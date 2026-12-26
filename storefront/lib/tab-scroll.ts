/** G948 V3: largura das sombras da barra de abas no celular (w-10 à esquerda, w-14 à direita). */
export const TAB_FADE_LEFT = 40;
export const TAB_FADE_RIGHT = 56;

interface Box {
  left: number;
  right: number;
}

/**
 * G948 V3: para onde a barra de abas rola na horizontal para deixar a aba atual inteira e fora das
 * sombras. undefined quando a aba já está assim. Rola o mínimo, então as abas antes dela seguem
 * aparecendo. Nunca menos que 0.
 */
export function tabScroll(row: Box & { scrollLeft: number }, tab: Box): number | undefined {
  const leftEdge = row.left + (row.scrollLeft > 4 ? TAB_FADE_LEFT : 0);
  const rightEdge = row.right - TAB_FADE_RIGHT;
  if (tab.right > rightEdge) {
    return Math.max(0, Math.round(row.scrollLeft + tab.right - rightEdge));
  }
  if (tab.left < leftEdge) {
    return Math.max(0, Math.round(row.scrollLeft + tab.left - row.left - TAB_FADE_LEFT));
  }
  return undefined;
}

/**
 * G948 V3 (item 5 do ACEITE da #440): na carga da página, só a aba de jogo atual faz a barra
 * rolar. Em /acessorios, /torneios e /loja a aba deles também tem aria-current, mas a barra abre
 * no começo, como antes.
 */
export const CURRENT_GAME_TAB = '[data-tab-jogo][aria-current="page"]';

/** G948 V3 (2º ACEITE da #440): as outras abas da barra (HOME, ACESSORIOS, TORNEIOS, A LOJA). */
export const CURRENT_OTHER_TAB = '[data-tab][aria-current="page"]';

type Scroller = Pick<
  HTMLElement,
  "scrollWidth" | "clientWidth" | "scrollLeft" | "getBoundingClientRect" | "querySelector" | "scrollTo"
>;

/**
 * G948 V3: rola a barra de abas (só ela, sem animação) para a aba da página atual ficar inteira e
 * fora das sombras. Nada muda quando a barra não rola de lado (640 ou mais).
 * - Aba de jogo (nos hubs): rola até ela, na carga e a cada troca de página.
 * - Outra aba (2º ACEITE da #440): só depois de uma troca de página sem recarregar, e só se ela
 *   estiver visível em parte (pedaço na barra, cortada ou sob a sombra). Rola o mínimo, como o
 *   inline "nearest". Fora da barra ou já inteira, a barra fica parada. Na carga, fica parada.
 */
export function scrollToCurrentTab(el: Scroller | null, afterNav: boolean): void {
  if (!el || el.scrollWidth <= el.clientWidth) {
    return;
  }
  const game = el.querySelector<HTMLElement>(CURRENT_GAME_TAB);
  const tab = game ?? (afterNav ? el.querySelector<HTMLElement>(CURRENT_OTHER_TAB) : null);
  if (!tab) {
    return;
  }
  const r = el.getBoundingClientRect();
  const box = tab.getBoundingClientRect();
  if (!game && (box.right <= r.left || box.left >= r.right)) {
    return;
  }
  const left = tabScroll({ left: r.left, right: r.right, scrollLeft: el.scrollLeft }, box);
  if (left !== undefined) {
    el.scrollTo({ left, behavior: "instant" });
  }
}
