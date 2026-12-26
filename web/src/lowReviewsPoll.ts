// G832: o contador de avaliações só relê com a aba à vista. Escondida, o painel
// aberto o dia todo não chama o servidor; ao voltar para a aba, ou ao focar a
// janela, lê na hora.

export const POLL_MS = 60_000;
// Voltar para a aba dispara visibilitychange e focus juntos: uma leitura basta.
export const GAP_MS = 5_000;

type Target = {
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
};
type Doc = Target & { readonly visibilityState: string };
type Win = Target & {
  setInterval(fn: () => void, ms: number): number;
  clearInterval(id: number): void;
};

// watchLowReviews chama read agora (se a aba está à vista), a cada POLL_MS com a
// aba à vista, e quando a aba volta. Devolve a função que desliga tudo.
export function watchLowReviews(read: () => void, doc: Doc, win: Win, now: () => number = Date.now): () => void {
  let last = Number.NEGATIVE_INFINITY;
  const visible = () => doc.visibilityState === "visible";
  const maybe = () => {
    if (!visible() || now() - last < GAP_MS) {
      return;
    }
    last = now();
    read();
  };
  maybe();
  const id = win.setInterval(maybe, POLL_MS);
  doc.addEventListener("visibilitychange", maybe);
  win.addEventListener("focus", maybe);
  return () => {
    win.clearInterval(id);
    doc.removeEventListener("visibilitychange", maybe);
    win.removeEventListener("focus", maybe);
  };
}
