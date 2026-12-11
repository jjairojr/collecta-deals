import { useEffect } from "react";

// Quantas mudanças a tela aberta ainda não gravou. Só uma tela fica aberta por vez, e
// quem troca de tela ou de jogo (App) pergunta aqui antes de jogar o rascunho fora.
let count = 0;
let address = "";

export function unsavedCount(): number {
  return count;
}

// O endereço da tela com rascunho: o "voltar" do navegador troca o endereço antes de
// a gente poder perguntar, e é para cá que ele volta.
export function unsavedAddress(): string {
  return address;
}

export function unsavedLabel(n: number): string {
  return n === 1 ? "1 mudança sem salvar" : `${n} mudanças sem salvar`;
}

// useUnsaved: a tela diz quantas mudanças tem. Com alguma, o navegador também pergunta
// antes de atualizar ou fechar a página.
export function useUnsaved(changes: number): void {
  const dirty = changes > 0;

  useEffect(() => {
    count = changes;
    return () => {
      count = 0;
    };
  }, [changes]);

  useEffect(() => {
    if (!dirty) {
      return;
    }
    address = window.location.href;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);
}
