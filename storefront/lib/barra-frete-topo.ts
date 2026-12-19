// Lote 256 (G789): no checkout do celular, na Entrega e antes de escolher o frete, o
// "Frete grátis liberado" aparecia duas vezes: na caixa do topo e na nota da barra fixa
// ("no Pix · frete grátis liberado"). Mesmo padrão do G788 no carrinho: enquanto a frase da
// caixa do topo está à vista, acima da barra, a nota da barra fica só com "no Pix".
// Quando a caixa sai da tela, a nota volta a dizer "liberado". A conta e o texto não mudam.

/**
 * Olha a frase da caixa do topo e avisa se ela está à vista acima da barra fixa. A altura da
 * barra sai da área observada (rootMargin), porque a barra cobre o fim da tela.
 * Sem IntersectionObserver, sem a frase ou sem a barra, avisa "fora de vista": a nota da barra
 * fica como hoje. Devolve a função que para de olhar.
 */
export function watchTopPhrase(
  phrase: Element | null,
  bar: HTMLElement | null,
  onChange: (inView: boolean) => void,
  IO: typeof IntersectionObserver | undefined = globalThis.IntersectionObserver,
): () => void {
  if (!phrase || !bar || typeof IO !== "function") {
    onChange(false);
    return () => {};
  }
  const io = new IO(
    (entries) => {
      const last = entries[entries.length - 1];
      if (last) {
        onChange(last.isIntersecting);
      }
    },
    { root: null, threshold: 0, rootMargin: `0px 0px -${bar.offsetHeight}px 0px` },
  );
  io.observe(phrase);
  return () => io.disconnect();
}
