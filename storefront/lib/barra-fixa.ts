/**
 * G1288 (design.md, "Revisão G1288-G1289"): a barra fixa do celular vira dois andares quando a
 * letra está grande. A régua é a mesma do CSS (`@max-[17em]:` na barra, que é `@container`):
 * conteúdo da barra mais estreito que 17 vezes a letra dela. A 100% (letra 16 px) dá 272 px, e a
 * barra mais estreita (320 com px-4) tem 288: nunca liga.
 */
export const BARRA_LETRA_GRANDE_EM = 17;

export function barraLetraGrande(contentWidth: number, fontSize: number): boolean {
  if (!(contentWidth > 0) || !(fontSize > 0)) {
    return false;
  }
  return contentWidth < BARRA_LETRA_GRANDE_EM * fontSize;
}

/** A variável que o globals.css soma à folga do fim da página. Só existe com letra grande. */
export const BARRA_MEDIDA_VAR = "--barra-fixa-medida";
