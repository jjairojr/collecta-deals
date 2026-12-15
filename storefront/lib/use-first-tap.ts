"use client";

import { useEffect, useState } from "react";
import { hearsTaps, leaveTap, takeTap, waitingTap, type Tap, type TapKind } from "@/lib/first-tap";

/**
 * Atende o toque de COMPRAR AGORA e de ADICIONAR (lib/first-tap.ts): o que veio antes de a
 * página ficar pronta e os de depois. `run` faz a compra e encerra o toque com `endTap`.
 * Devolve o que o onClick dos dois botões chama.
 */
export function useFirstTap(
  run: (tap: Tap) => void,
  button: (kind: TapKind) => Element | null,
): (kind: TapKind) => void {
  // Pronta só no desenho seguinte à montagem: aí o kit do link (?kit=10) já está escolhido e o
  // carrinho guardado já foi lido. Até lá o toque fica guardado.
  const [ready, setReady] = useState(false);
  const go = (kind: TapKind) => {
    const tap = ready || !hearsTaps() ? takeTap(kind, button(kind)) : null;
    if (tap) {
      run(tap);
    }
  };

  useEffect(() => {
    setReady(true);
    return leaveTap;
  }, []);

  useEffect(() => {
    const kind = ready ? waitingTap() : null;
    if (kind) {
      go(kind);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  return go;
}
