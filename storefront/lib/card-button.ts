// Quanto tempo a pessoa leva até ver o ADICIONAR da página da carta (GA4
// `card_button_view`, uma vez por carta aberta). É só medida: qualquer erro aqui
// é engolido, e o botão funciona igual.

/** `sem_rolar` é o botão inteiro na primeira tela; as outras faixas contam desde que a carta abriu. */
export type ButtonWait = "sem_rolar" | "ate_5s" | "5_a_15s" | "mais_de_15s";

export function buttonWait(scrollY: number, ms: number): ButtonWait {
  if (scrollY < 8) {
    return "sem_rolar";
  }
  if (ms <= 5000) {
    return "ate_5s";
  }
  return ms <= 15000 ? "5_a_15s" : "mais_de_15s";
}

let landingCounted = false;

/** Quem entrou no site por esta carta conta desde o começo da carga; por link interno, desde agora. */
function openedAt(): number {
  const entry = performance.getEntriesByType("navigation")[0];
  const landed = !landingCounted && entry !== undefined && new URL(entry.name).pathname === window.location.pathname;
  landingCounted = true;
  return landed ? 0 : performance.now();
}

/** Avisa uma vez quando `button` fica inteiro na tela. Devolve a função que para de olhar. */
export function watchButton(button: Element | null, onSeen: (wait: ButtonWait) => void): () => void {
  if (!button || typeof IntersectionObserver === "undefined") {
    return () => {};
  }
  try {
    // Aba aberta no fundo: o tempo só corre depois que ela aparece.
    let opened = document.hidden ? null : openedAt();
    const onVisible = () => {
      if (!document.hidden) {
        opened ??= performance.now();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    const io = new IntersectionObserver(
      (entries) => {
        if (document.hidden || !entries.some((e) => e.intersectionRatio >= 0.99)) {
          return;
        }
        stop();
        try {
          onSeen(buttonWait(window.scrollY, performance.now() - (opened ?? performance.now())));
        } catch {
          // medida perdida, a compra segue
        }
      },
      { threshold: 0.99 },
    );
    const stop = () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
    };
    io.observe(button);
    return stop;
  } catch {
    return () => {};
  }
}
