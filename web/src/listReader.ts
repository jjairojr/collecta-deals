export interface ReadState {
  error: string | null;
  // Onde foi a gravação que a lista ainda não mostra. null: a lista está em dia.
  staleAt: string | null;
  // Ainda não houve resposta nenhuma, nem boa nem ruim.
  loading: boolean;
}

// listReader lê uma lista e sabe quando ela ficou velha: a gravação entrou e a releitura
// falhou. Sem isso a tela mostra o valor antigo e a pessoa grava de novo. Só a leitura
// mais nova vale: uma que começou antes da gravação não pode dizer que está tudo em dia.
export function listReader<T>(
  fetch: () => Promise<T>,
  apply: (value: T) => void,
  report: (state: ReadState) => void,
  fallback: string,
) {
  let newest = 0;
  let wroteAt: string | null = null;

  const load = async (): Promise<void> => {
    newest += 1;
    const turn = newest;
    try {
      const value = await fetch();
      if (turn === newest) {
        wroteAt = null;
        apply(value);
        report({ error: null, staleAt: null, loading: false });
      }
    } catch (err: unknown) {
      if (turn === newest) {
        report({ error: err instanceof Error ? err.message : fallback, staleAt: wroteAt, loading: false });
      }
    }
  };

  // saved relê depois de uma gravação que entrou. at diz onde mostrar o aviso se a
  // releitura falhar.
  const saved = (at: string): Promise<void> => {
    wroteAt = at;
    return load();
  };

  return { load, saved };
}
