export interface ReadState {
  error: string | null;
  // Onde foi a gravação que a lista ainda não mostra. null: a lista está em dia.
  staleAt: string | null;
  // A gravação ficou sem resposta certa: pode não ter entrado.
  unsure?: boolean;
  // Ainda não houve resposta nenhuma, nem boa nem ruim.
  loading: boolean;
}

// listReader lê uma lista e sabe quando ela ficou velha: a gravação entrou e a releitura
// falhou. Sem isso a tela mostra o valor antigo e a pessoa grava de novo. Só a leitura
// mais nova vale: uma que começou antes da gravação não pode dizer que está tudo em dia,
// e quem pediu uma leitura mais velha espera a mais nova terminar.
export function listReader<T>(
  fetch: () => Promise<T>,
  apply: (value: T) => void,
  report: (state: ReadState) => void,
  fallback: string,
) {
  let newest = 0;
  let running: Promise<void> = Promise.resolve();
  let wrote: { staleAt: string; unsure?: true } | null = null;

  const read = async (turn: number): Promise<void> => {
    try {
      const value = await fetch();
      if (turn === newest) {
        wrote = null;
        apply(value);
        report({ error: null, staleAt: null, loading: false });
      }
    } catch (err: unknown) {
      if (turn === newest) {
        report({ error: err instanceof Error ? err.message : fallback, staleAt: null, ...wrote, loading: false });
      }
    }
    if (turn !== newest) {
      await running;
    }
  };

  const load = (): Promise<void> => {
    newest += 1;
    running = read(newest);
    return running;
  };

  // saved relê depois de uma gravação que entrou ou, com unsure, que pode ter entrado. at
  // diz onde mostrar o aviso se a releitura falhar.
  const saved = (at: string, unsure = false): Promise<void> => {
    wrote = unsure ? { staleAt: at, unsure: true } : { staleAt: at };
    return load();
  };

  return { load, saved };
}
