// Só a leitura mais nova vale. Uma leitura que começou antes de uma gravação traz o pedido
// como era e, se chegar depois, desfaria na tela o que acabou de ser gravado.
export function ordersReader<T>(
  fetch: () => Promise<T>,
  onRead: (value: T) => void,
  onFail: (err: unknown) => void,
): () => Promise<void> {
  let turn = 0;
  return async () => {
    const mine = ++turn;
    try {
      const value = await fetch();
      if (mine === turn) {
        onRead(value);
      }
    } catch (err: unknown) {
      if (mine === turn) {
        onFail(err);
      }
    }
  };
}
