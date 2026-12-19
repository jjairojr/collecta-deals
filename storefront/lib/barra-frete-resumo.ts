// G788 (lote 256): no carrinho do celular, a linha do frete grátis da barra fixa (G529) some
// enquanto a frase do Resumo ("Faltam R$ X…" ou "Frete grátis liberado…") está na tela, acima da
// barra. Carrinho curto: fica só a caixa do Resumo. Carrinho longo ou rolado: fica a linha.

/** Altura da linha na barra: 18px da linha e 8px de folga, o mesmo --barra-fixa-linha do globals.css. */
export const BAR_LINE_PX = 26;

/**
 * Olha a frase do Resumo e avisa se ela está na área da tela acima da barra fixa.
 * A altura da barra é a dela com a linha à vista, então a frase atrás da barra conta como fora,
 * e a linha não pisca quando some. Sem IntersectionObserver, sem a frase, a barra ou a linha,
 * avisa "fora" (linha à vista, como antes do G788) e não olha nada. Devolve a função que para.
 */
export function watchSummaryPhrase(
  phrase: Element | null,
  bar: HTMLElement | null,
  line: HTMLElement | null,
  onChange: (inView: boolean) => void,
  IO: typeof IntersectionObserver | undefined = globalThis.IntersectionObserver,
): () => void {
  if (!phrase || !bar || !line || typeof IO !== "function") {
    onChange(false);
    return () => {};
  }
  const tall = bar.offsetHeight + (line.hidden ? BAR_LINE_PX : 0);
  const io = new IO(
    (entries) => {
      const last = entries[entries.length - 1];
      if (last) onChange(last.isIntersecting);
    },
    { root: null, threshold: 0, rootMargin: `0px 0px -${tall}px 0px` },
  );
  io.observe(phrase);
  return () => io.disconnect();
}
