/**
 * G1069: os dados estruturados do layout (Organization, WebSite, Store) vão uma vez só no HTML.
 * Quando o navegador refaz a página inteira, o React deixa no lugar os <script> que vieram do
 * servidor e monta os dele: o bloco sai em dobro. Cada bloco do layout tem um id fixo, e numa
 * montagem só do navegador o bloco que já está na página fica, igual, sem um segundo.
 */
export const LAYOUT_JSONLD_IDS = {
  organization: "ld-organization",
  website: "ld-website",
  store: "ld-store",
} as const;

/** O texto do bloco, igual no servidor e no navegador. */
export function jsonLdText(data: object): string {
  return JSON.stringify(data);
}

/**
 * Se a montagem pula o bloco. Só pula numa montagem do navegador (não na do servidor nem na
 * hidratação) e só quando a página já tem o mesmo bloco, com o mesmo texto.
 */
export function keepsServerCopy(
  clientRender: boolean,
  existing: { textContent: string | null } | null,
  text: string,
): boolean {
  return clientRender && existing !== null && existing.textContent === text;
}
