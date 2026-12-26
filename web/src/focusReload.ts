// Intervalo mínimo entre duas releituras por foco. A troca de aba dispara focus e
// visibilitychange quase juntos; sem isso a lista inteira era baixada duas vezes (G1233).
export const FOCUS_GAP_MS = 10_000;

interface Target {
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
}

// onFocusBack chama reload uma vez por volta de foco: escuta focus e visibilitychange,
// lê só com a página visível e pula se a última leitura foi há menos de gapMs. A carga
// da tela conta como leitura: voltar logo depois de abrir não baixa de novo. Devolve a
// função que tira as escutas.
export function onFocusBack(
  reload: () => void,
  {
    win = window as Target,
    doc = document as Target & { visibilityState: string },
    gapMs = FOCUS_GAP_MS,
    now = () => Date.now(),
  }: { win?: Target; doc?: Target & { visibilityState: string }; gapMs?: number; now?: () => number } = {},
): () => void {
  let last = now();
  const back = () => {
    if (doc.visibilityState !== "visible") {
      return;
    }
    const t = now();
    if (t - last < gapMs) {
      return;
    }
    last = t;
    reload();
  };
  win.addEventListener("focus", back);
  doc.addEventListener("visibilitychange", back);
  return () => {
    win.removeEventListener("focus", back);
    doc.removeEventListener("visibilitychange", back);
  };
}
