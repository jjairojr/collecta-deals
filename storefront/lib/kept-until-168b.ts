// O booster e a box 30 Anos JP são da campanha: a página e a foto deles só mudam
// no lote 168b, depois de 16/12 12h47 (ordem do CEO, 13/12 ~18h30). Até lá o
// 168a não mexe nelas: a descrição e a foto do Google ficam como estão.
// Tirar daqui no 168b.
export const KEPT_UNTIL_168B: ReadonlySet<string> = new Set([
  "pokemon-30th-booster-jp",
  "pokemon-30th-jap-booster-box",
]);
