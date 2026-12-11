// oneWrite faz uma gravação por vez: o toque que chega antes de a primeira acabar não faz
// nada. Quem relê a lista dentro de work só libera o próximo toque com a lista nova.
export function oneWrite(busy: (key: string | null) => void, failed: (err: unknown) => void) {
  let running = false;
  return async (key: string, work: () => Promise<unknown>): Promise<boolean> => {
    if (running) {
      return false;
    }
    running = true;
    busy(key);
    try {
      await work();
      return true;
    } catch (err: unknown) {
      failed(err);
      return false;
    } finally {
      running = false;
      busy(null);
    }
  };
}
