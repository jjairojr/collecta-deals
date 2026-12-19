// Lote 256 (G789): no checkout do celular, na Entrega e antes de escolher o frete, o
// "Frete grátis liberado" aparecia duas vezes: na caixa do topo e na nota da barra fixa
// ("no Pix · frete grátis liberado"). Mesmo padrão do G788 no carrinho: enquanto a frase da
// caixa do topo está à vista, acima da barra, a nota da barra fica só com "no Pix".
// Quando a caixa sai da tela, a nota volta a dizer "liberado". A conta e o texto não mudam.
//
// QA G788: começar "fora de vista" e esperar o IntersectionObserver pisca no 1º quadro quando
// a frase já está à vista ao abrir, e no checkout a caixa do topo sempre está. Agora a conta é
// feita na hora, antes da pintura, e de novo a cada rolagem, antes do quadro.

/** De onde veio a conta: na hora de começar, numa rolagem (ou tela redimensionada) ou do observer. */
export type TopSource = "inicio" | "rolagem" | "observer";

type Box = { top: number; bottom: number; height: number };
type Measurable = { getBoundingClientRect(): Box };
type Listening = {
  addEventListener(type: string, fn: () => void, opts?: AddEventListenerOptions): void;
  removeEventListener(type: string, fn: () => void, opts?: EventListenerOptions): void;
};

/**
 * Mede agora: a frase está na área da tela acima da barra? Mesma regra do IntersectionObserver
 * com threshold 0 (basta um pedaço dela entre o alto da tela e o alto da barra). O alto da barra
 * sai da medida na hora, então vale com a barra em 2 andares e com ela subida pelo teclado.
 * Barra sem altura (computador, lg:hidden): fora de vista, a nota fica como hoje.
 */
export function topPhraseInView(phrase: Measurable, bar: Measurable): boolean {
  const b = bar.getBoundingClientRect();
  if (b.height <= 0) {
    return false;
  }
  const p = phrase.getBoundingClientRect();
  return p.height > 0 && p.bottom > 0 && p.top < b.top;
}

/**
 * Olha a frase da caixa do topo e avisa se ela está à vista acima da barra fixa.
 * Avisa uma vez na hora ("inicio"), para quem chama de um useLayoutEffect já pintar certo, e
 * depois a cada rolagem ou mudança de tamanho da tela ("rolagem", antes do próximo quadro) e
 * quando o observer vê a frase cruzar o alto da barra ("observer", para mudanças sem rolagem).
 * Toda resposta sai da medida na hora, nunca do isIntersecting.
 * Sem IntersectionObserver, sem a frase ou sem a barra, avisa "fora de vista": a nota da barra
 * fica como hoje. Devolve a função que para de olhar.
 */
export function watchTopPhrase(
  phrase: Element | null,
  bar: HTMLElement | null,
  onChange: (inView: boolean, source: TopSource) => void,
  IO: typeof IntersectionObserver | undefined = globalThis.IntersectionObserver,
  win: Listening | undefined = typeof window === "undefined" ? undefined : window,
): () => void {
  if (!phrase || !bar || typeof IO !== "function") {
    onChange(false, "inicio");
    return () => {};
  }
  const measure = (source: TopSource) => onChange(topPhraseInView(phrase, bar), source);
  measure("inicio");
  const onScroll = () => measure("rolagem");
  win?.addEventListener("scroll", onScroll, { passive: true });
  win?.addEventListener("resize", onScroll, { passive: true });
  const io = new IO(() => measure("observer"), {
    root: null,
    threshold: 0,
    rootMargin: `0px 0px -${bar.offsetHeight}px 0px`,
  });
  io.observe(phrase);
  return () => {
    io.disconnect();
    win?.removeEventListener("scroll", onScroll);
    win?.removeEventListener("resize", onScroll);
  };
}
