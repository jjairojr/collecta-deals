import "server-only";
import { cleanProductReviews, cleanStoreReviews, type ProductReviews, type StoreReviews } from "@/lib/avaliacoes";

// Lote 257: as leituras públicas das avaliações, guardadas por 60 s como o resto da
// vitrine. Qualquer falha devolve null e a página segue igual a hoje, sem o bloco:
// uma avaliação nunca derruba a home nem a página de um produto.

/** Teto de cada leitura: a página não espera o servidor de avaliações. */
const PRAZO_MS = 2500;

async function read(path: string): Promise<unknown> {
  const base = process.env.STOREFRONT_API;
  if (!base) {
    return null;
  }
  try {
    const res = await fetch(`${base}${path}`, {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(PRAZO_MS),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/** A nota da loja (home e /sobre). */
export async function loadStoreReviews(): Promise<StoreReviews | null> {
  return cleanStoreReviews(await read("/api/storefront/avaliacoes"));
}

/**
 * A nota de um produto. Pergunta antes a nota da loja (uma leitura só, guardada para
 * todas as páginas): sem nenhuma avaliação na loja, não pergunta produto por produto,
 * o que no build seria uma chamada para cada carta.
 */
export async function loadProductReviews(sku: string): Promise<ProductReviews | null> {
  const key = sku.trim();
  if (!key || key.length > 300) {
    return null;
  }
  const store = await loadStoreReviews();
  if (!store) {
    return null;
  }
  return cleanProductReviews(await read(`/api/storefront/avaliacoes/produto?sku=${encodeURIComponent(key)}`));
}
