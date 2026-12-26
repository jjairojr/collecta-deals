import { useEffect, useState } from "react";

// Quantas mudanças a tela aberta ainda não gravou. Só uma tela fica aberta por vez, e
// quem troca de tela ou de jogo (App) pergunta aqui antes de jogar o rascunho fora. Cada
// formulário conta o seu: Compras pode ter mais de um aberto (G1258).
const counts = new Map<object, number>();
let address = "";

export function unsavedCount(): number {
  let total = 0;
  for (const n of counts.values()) {
    total += n;
  }
  return total;
}

// noteUnsaved guarda quantas mudanças um formulário tem, e devolve como tirá-lo da conta.
export function noteUnsaved(owner: object, changes: number): () => void {
  counts.set(owner, changes);
  return () => {
    counts.delete(owner);
  };
}

// changedFields: quantos campos do formulário saíram do valor com que ele abriu.
export function changedFields(fields: readonly (readonly [unknown, unknown])[]): number {
  return fields.filter(([now, start]) => now !== start).length;
}

// O endereço da tela com rascunho: o "voltar" do navegador troca o endereço antes de
// a gente poder perguntar, e é para cá que ele volta.
export function unsavedAddress(): string {
  return address;
}

// followAddress: a tela com rascunho mudou a busca ou um filtro no endereço (G1257). O
// "voltar" recusado precisa levar a esse endereço, e não ao de quando o rascunho começou.
export function followAddress(): void {
  if (unsavedCount() > 0) {
    address = window.location.href;
  }
}

export function unsavedLabel(n: number): string {
  return n === 1 ? "1 mudança sem salvar" : `${n} mudanças sem salvar`;
}

// useUnsaved: a tela diz quantas mudanças tem. Com alguma, o navegador também pergunta
// antes de atualizar ou fechar a página.
export function useUnsaved(changes: number): void {
  const dirty = changes > 0;
  const [id] = useState(() => ({}));

  useEffect(() => noteUnsaved(id, changes), [id, changes]);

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
