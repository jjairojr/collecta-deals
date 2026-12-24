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

/* ── G1018 R1: a nota no título, no h1 e no Product.name ──────────────────── */

/** A nota como está no cadastro, sem "GEM MT" e sem espaço duplo: "PSA 10", "CGC 9.5". */
export function gradeText(grade: string | undefined): string {
  return (grade ?? "").replace(/\bGEM\s+(MT|MINT)\b/gi, " ").replace(/\s+/g, " ").trim();
}

function plainWords(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** O texto já tem estas palavras, inteiras e em sequência ("PSA 10" em "Mew (PSA 10)"). */
export function hasGradeWords(text: string, words: string): boolean {
  return ` ${plainWords(text)} `.includes(` ${plainWords(words)} `);
}

type GradedCard = { name: string; number: string; variant?: string; grade?: string };

/**
 * A nota da slab que vai no título, no h1 e no nome do JSON-LD. Sai vazia na carta sem
 * nota e quando o nome ou a variante já trazem a nota.
 */
export function gradeTag(item: Omit<GradedCard, "number">): string {
  const grade = gradeText(item.grade);
  return grade && !hasGradeWords(`${item.name} ${item.variant ?? ""}`, grade) ? grade : "";
}

/**
 * G1028: tira do nome a nota da slab, com ou sem parênteses, para ela ir depois do número.
 * "Charizard ex PSA 10" com "PSA 10" vira "Charizard ex". Outra nota ("PSA 10.5") fica.
 * Sem nota, ou se o nome for só a nota, o nome fica como está.
 * O "GEM MT" logo depois da nota sai junto, e o colchete conta como parêntese.
 * Esta função roda no navegador (h1 da carta): nada de lookbehind no regex. A letra antes
 * da nota é lida no próprio match e volta no lugar.
 */
export function withoutGrade(name: string, grade: string | undefined): string {
  const words = plainWords(gradeText(grade)).split(" ").filter(Boolean);
  if (!words.length) {
    return name;
  }
  const gap = "[^\\p{L}\\p{N}]+";
  const seq = `${words.join(gap)}(?:${gap}gem${gap}(?:mt|mint))?(?![\\p{L}\\p{N}]|[.,]\\d)`;
  const re = new RegExp(`\\(\\s*${seq}\\s*\\)|\\[\\s*${seq}\\s*\\]|(^|[^\\p{L}\\p{N}])${seq}`, "iu");
  const out = name
    .replace(re, (_all, before: string | undefined) => `${before ?? ""} `)
    .replace(/\s+/g, " ")
    .trim();
  return out || name;
}

/**
 * O h1 da carta: "{nome} {número} {nota} {variante}". Sem nota, igual ao de antes. A nota que
 * já está no nome vai para depois do número (G1028); a que está na variante fica nela.
 */
export function cardHeading(item: GradedCard): string {
  const name = withoutGrade(item.name, item.grade);
  return [name, item.number, gradeTag({ ...item, name }), item.variant ?? ""].filter(Boolean).join(" ");
}

/**
 * G1028: só no h1. A graduadora e a nota ficam na mesma linha ("PSA 10", "BGS 9.5"), com espaço
 * fixo. O título, o Product.name e o card da lista seguem com o cardHeading de espaço normal.
 * Só em maiúscula, como o cadastro escreve a nota: "Tag 5" ou "tag 5" no nome fica como está.
 */
export function keepGradeTogether(s: string): string {
  return s.replace(/\b(PSA|BGS|CGC|SGC|TAG) (\d)/g, "$1\u00A0$2");
}
