/** Lote 145 (QA, 21/12): depois de pôr no carrinho, a barra de baixo fica travada este tempo. */
export const BAR_HOLD_MS = 1500;

/**
 * Um toque por vez. Quando o toque dá certo, a trava fica mais `hold` ms: o 2º toque
 * de um toque duplo chega depois da conferência do estoque (0,3 a 0,6 s no ar) e não soma.
 * Quando não dá certo, solta na hora, para a pessoa tentar de novo.
 */
export function tapLock(
  hold: number = BAR_HOLD_MS,
  later: (fn: () => void, ms: number) => unknown = setTimeout,
) {
  let busy = false;
  return async (run: () => Promise<boolean>): Promise<void> => {
    if (busy) {
      return;
    }
    busy = true;
    let done = false;
    try {
      done = await run();
    } finally {
      if (done) {
        later(() => {
          busy = false;
        }, hold);
      } else {
        busy = false;
      }
    }
  };
}
