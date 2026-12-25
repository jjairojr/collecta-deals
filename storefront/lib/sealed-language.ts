// O idioma de um selado cujo nome não diz nenhum. O nome não pode ser trocado no
// painel, porque o estoque é ligado por ele. A chave é o endereço do produto, que não
// muda com o nome: "onepiece-booster-box-exemplo": "Inglês".
//
// Só entra aqui o idioma que a loja confirmou na embalagem, para todos os lotes do
// produto. Só selado. A etiqueta do nome, quando existe, vale mais que esta lista
// (mapSealed, lib/catalog.ts). tests/idioma-do-selado.test.mjs confere cada linha.
type SealedLanguage = "Inglês" | "Japonês" | "Português" | "Chinês";

export const SEALED_LANGUAGE: Record<string, SealedLanguage> = {
  // Confirmados pela loja em 11/12/2026, para todas as unidades.
  "onepiece-booster-one-piece-op18-the-dominance-of-god": "Inglês",
  "onepiece-booster-box-one-piece-op18-the-dominance-of-god": "Inglês",
  "onepiece-case-op18": "Inglês",
  "onepiece-gift-collection-one-piece-heroines": "Inglês",
  "riftbound-booster-box-radiance": "Inglês",
  "riftbound-case-radiance": "Inglês",
  // Confirmados pela loja em 25/12/2026 (G104, via CEO): variante EN no painel, e o GTIN da
  // box (810155275785) é o do SKU EN JASRB-04BD01-EN.
  "riftbound-caixa-de-booster-vendetta-en": "Inglês",
  "riftbound-booster-riftbound-vendetta": "Inglês",
};
