// G788 (lote 256): no carrinho do celular, a linha do frete grátis da barra fixa (G529) some
// enquanto a frase do Resumo ("Faltam R$ X…" ou "Frete grátis liberado…") está na tela, acima da
// barra. Carrinho curto: fica só a caixa do Resumo. Carrinho longo ou rolado: fica a linha.
//
// QA G788 (d61612a): começar "fora de vista" e esperar o IntersectionObserver fazia a linha
// aparecer junto com a frase no 1º quadro ao abrir com o Resumo à vista (recarregar, voltar).
// Agora a conta é feita na hora, antes da pintura, e de novo a cada rolagem, antes do quadro.

/** Altura da linha na barra: 18px da linha e 8px de folga, o mesmo --barra-fixa-linha do globals.css. */
export const BAR_LINE_PX = 26;

/** De onde veio a conta: na hora de começar, numa rolagem (ou tela redimensionada) ou do observer. */
export type SummarySource = "inicio" | "rolagem" | "observer";

type Box = { top: number; bottom: number; height: number };
type Measurable = { getBoundingClientRect(): Box };
type Listening = {
  addEventListener(type: string, fn: () => void, opts?: AddEventListenerOptions): void;
  removeEventListener(type: string, fn: () => void, opts?: EventListenerOptions): void;
};

/**
 * A frase está na área da tela acima da barra? Mesma regra do IntersectionObserver com
 * threshold 0: basta um pedaço dela entre o alto da tela e o alto da barra.
 */
export function phraseAboveBar(phrase: Box, barTop: number): boolean {
  return phrase.height > 0 && phrase.bottom > 0 && phrase.top < barTop;
}

/**
 * Mede agora. O alto da barra é o dela com a linha à vista: escondida, a barra fica 26px mais
 * baixa, e a conta desconta isso para a frase atrás da barra contar como fora (e não piscar).
 * Barra sem altura (computador, lg:hidden): fora de vista, a linha fica como antes.
 */
export function summaryInView(phrase: Measurable, bar: Measurable, line: { hidden: boolean }): boolean {
  const b = bar.getBoundingClientRect();
  if (b.height <= 0) {
    return false;
  }
  return phraseAboveBar(phrase.getBoundingClientRect(), b.top - (line.hidden ? BAR_LINE_PX : 0));
}

/**
 * Olha a frase do Resumo e avisa se ela está na área da tela acima da barra fixa.
 * Avisa uma vez na hora ("inicio"), para quem chama de um useLayoutEffect já pintar certo, e
 * depois a cada rolagem ou mudança de tamanho da tela ("rolagem", antes do próximo quadro) e
 * quando o observer vê a frase cruzar o alto da barra ("observer", para mudanças sem rolagem).
 * Toda resposta sai da medida na hora, nunca do isIntersecting.
 * Sem IntersectionObserver, sem a frase, a barra ou a linha: avisa "fora" (linha à vista, como
 * antes do G788) e não olha nada. Devolve a função que para.
 */
export function watchSummaryPhrase(
  phrase: Element | null,
  bar: HTMLElement | null,
  line: HTMLElement | null,
  onChange: (inView: boolean, source: SummarySource) => void,
  IO: typeof IntersectionObserver | undefined = globalThis.IntersectionObserver,
  win: Listening | undefined = typeof window === "undefined" ? undefined : window,
): () => void {
  if (!phrase || !bar || !line || typeof IO !== "function") {
    onChange(false, "inicio");
    return () => {};
  }
  const measure = (source: SummarySource) => onChange(summaryInView(phrase, bar, line), source);
  measure("inicio");
  const onScroll = () => measure("rolagem");
  win?.addEventListener("scroll", onScroll, { passive: true });
  win?.addEventListener("resize", onScroll, { passive: true });
  const tall = bar.offsetHeight + (line.hidden ? BAR_LINE_PX : 0);
  const io = new IO(() => measure("observer"), { root: null, threshold: 0, rootMargin: `0px 0px -${tall}px 0px` });
  io.observe(phrase);
  return () => {
    io.disconnect();
    win?.removeEventListener("scroll", onScroll);
    win?.removeEventListener("resize", onScroll);
  };
}
