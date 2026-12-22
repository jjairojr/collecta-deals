// G730: as perguntas abrem uma no lugar da outra. O 2º clique de um clique duplo cai na
// pergunta seguinte e a responderia antes de alguém ler. Só o 1º clique vale. O Enter e o
// espaço chegam com detail 0 e passam.
export function firstClickOnly(e: { detail: number; stopPropagation: () => void }): void {
  if (e.detail > 1) {
    e.stopPropagation();
  }
}
