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
 * G948 V3 (item 5 do ACEITE da #440): só a aba de jogo atual faz a barra rolar. Em /acessorios,
 * /torneios e /loja a aba deles também tem aria-current, mas a barra abre no começo, como antes.
 */
export const CURRENT_GAME_TAB = '[data-tab-jogo][aria-current="page"]';

type Scroller = Pick<
  HTMLElement,
  "scrollWidth" | "clientWidth" | "scrollLeft" | "getBoundingClientRect" | "querySelector" | "scrollTo"
>;

/**
 * G948 V3: rola a barra de abas (só ela, sem animação) até a aba do jogo da página atual. Nada
 * muda quando a página não é de jogo ou quando a barra não rola de lado (640 ou mais).
 */
export function scrollToCurrentGameTab(el: Scroller | null): void {
  const tab = el?.querySelector<HTMLElement>(CURRENT_GAME_TAB);
  if (!el || !tab || el.scrollWidth <= el.clientWidth) {
    return;
  }
  const r = el.getBoundingClientRect();
  const left = tabScroll({ left: r.left, right: r.right, scrollLeft: el.scrollLeft }, tab.getBoundingClientRect());
  if (left !== undefined) {
    el.scrollTo({ left, behavior: "instant" });
  }
}
