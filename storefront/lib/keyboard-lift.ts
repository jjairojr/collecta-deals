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
