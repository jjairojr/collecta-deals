// A graded slab carries the grader and the grade in its condition, as the
// Cadastro writes it: "PSA 10", "BGS 9.5", "CGC 10", "SGC 10", "TAG 10".
const GRADED_CONDITION = /^\s*(PSA|BGS|CGC|SGC|TAG)\s*\d/i;

export function isGradedCondition(condition: string): boolean {
  return GRADED_CONDITION.test(condition);
}

/** The grading company of a slab ("PSA"), from its grade ("PSA 10"). */
export function graderOf(grade: string): string {
  return grade.trim().split(/\s+|(?=\d)/)[0].toUpperCase();
}

/**
 * Lote 190 (G607): a resposta de "O que é PSA 10?" na página do slab. Texto do Designer
 * (review/design.md, "Página de slab PSA 10"). Nota abaixo de 10 não é "a máxima".
 */
export function gradeAnswer(grade: string): string {
  const grader = graderOf(grade);
  const score = Number(/\d+(?:[.,]\d+)?/.exec(grade)?.[0].replace(",", "."));
  const what =
    score === 10
      ? `É a nota máxima da ${grader}, empresa que avalia cartas.`
      : `É a nota que a ${grader}, empresa que avalia cartas, deu a esta carta, numa escala que vai até 10.`;
  return `${what} A carta vem lacrada no slab, a caixa de acrílico com a nota e o número do certificado na etiqueta.`;
}

/**
 * Lote 190 (G620): as notas à venda, da maior para a menor, por graduadora:
 * "PSA 10", "PSA 10 e 9", "PSA 10 e BGS 9.5".
 */
export function gradeWords(grades: string[]): string {
  const byGrader = new Map<string, number[]>();
  for (const g of grades) {
    const score = Number(/\d+(?:[.,]\d+)?/.exec(g)?.[0].replace(",", "."));
    if (!Number.isFinite(score)) {
      continue;
    }
    const grader = graderOf(g);
    const list = byGrader.get(grader) ?? [];
    if (!list.includes(score)) {
      list.push(score);
    }
    byGrader.set(grader, list);
  }
  const parts = [...byGrader.entries()]
    .sort((a, b) => Math.max(...b[1]) - Math.max(...a[1]))
    .map(([grader, scores]) => {
      const sorted = scores.sort((a, b) => b - a).map(String);
      const tail = sorted.length < 2 ? sorted[0] : `${sorted.slice(0, -1).join(", ")} e ${sorted[sorted.length - 1]}`;
      return `${grader} ${tail}`;
    });
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}`;
}
