// Endereço da busca do site. `/search` e os links antigos `/singles?q=` chegam nele
// pelos redirecionamentos de next.config.mjs.
export const SEARCH_PATH = "/buscar";

const MAX_TERM = 80;

export function cleanTerm(raw: string | string[] | undefined): string {
  const one = Array.isArray(raw) ? raw[0] : raw;
  return (one ?? "").replace(/\s+/g, " ").trim().slice(0, MAX_TERM).trim();
}

export function searchPath(term: string, extra: Record<string, string> = {}): string {
  return `${SEARCH_PATH}?${new URLSearchParams({ q: term, ...extra }).toString()}`;
}
