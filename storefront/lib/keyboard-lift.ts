/** Diferença menor que isso é a barra do navegador, e não o teclado. */
const KEYBOARD_MIN = 120;

interface Viewport {
  height: number;
  offsetTop: number;
  scale: number;
}

/**
 * Quanto subir uma barra presa embaixo para ela ficar logo acima do teclado. No
 * iPhone o teclado abre por cima da página e tapa a barra. Zero sem teclado, ou com a
 * página ampliada pela pessoa: a barra fica onde está.
 */
export function keyboardLift(innerHeight: number, vv: Viewport): number {
  const keyboard = innerHeight - vv.height;
  if (keyboard <= KEYBOARD_MIN || Math.abs(vv.scale - 1) >= 0.01) {
    return 0;
  }
  return Math.max(0, keyboard - vv.offsetTop);
}

// G874 (c): o que abre o teclado. Botão, opção de entrega, caixa de marcar e lista não
// abrem: no Android, tocar numa opção com o teclado aberto no CEP passa o foco para ela
// antes do clique, e subir a barra nessa hora punha a barra por cima do dedo (toque perdido).
const NOT_TEXT = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image", "hidden"]);

interface Focusable {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

/** O elemento é um campo onde se digita (e o teclado do celular abre nele). */
export function isTextField(el: Focusable | null | undefined): boolean {
  if (!el?.tagName) {
    return false;
  }
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA") {
    return true;
  }
  if (tag === "INPUT") {
    return !NOT_TEXT.has((el.type ?? "text").toLowerCase());
  }
  return el.isContentEditable === true;
}

/** Folga entre o campo e a barra, e entre o campo e o topo da tela. */
export const FIELD_GAP = 8;

/**
 * Quanto rolar a página para o campo em foco ficar acima da barra de baixo, como um
 * scroll-margin do tamanho da barra (G874 c). Zero se a barra não cobre o campo. Nunca
 * rola a ponto de esconder o topo do campo (`viewTop`: o topo do que se vê da página).
 */
export function fieldScroll(field: { top: number; bottom: number }, barTop: number, viewTop = 0): number {
  const covered = field.bottom + FIELD_GAP - barTop;
  if (covered <= 0) {
    return 0;
  }
  return Math.max(0, Math.min(covered, field.top - viewTop - FIELD_GAP));
}

/**
 * G1262: com o teclado aberto, a barra do checkout é a de 1 andar (a de 360 px para cima) em
 * qualquer largura. Tira das classes da barra as que só valem abaixo de 360.
 */
export function oneFloor(narrow: string): string {
  return narrow
    .split(" ")
    .filter((c) => c && !c.startsWith("max-[359px]:"))
    .join(" ");
}
