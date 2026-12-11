import type { VitrineConfig } from "./api";

// Campo vazio e campo que não existe são a mesma coisa: apagar o que se digitou
// volta ao que estava.
function filled(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.length > 0 ? value.map((v) => filled(v) ?? null) : undefined;
  }
  if (value && typeof value === "object") {
    const out = Object.entries(value)
      .map(([k, v]) => [k, filled(v)] as const)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : 1));
    return out.length > 0 ? Object.fromEntries(out) : undefined;
  }
  return value === "" || value === null ? undefined : value;
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(filled(a)) === JSON.stringify(filled(b));
}

function changedItems(before: unknown[] = [], now: unknown[] = []): number {
  let n = 0;
  for (let i = 0; i < Math.max(before.length, now.length); i++) {
    if (i >= before.length || i >= now.length || !same(before[i], now[i])) {
      n += 1;
    }
  }
  return n;
}

// Quantas peças da vitrine mudaram desde o que está gravado: cada frase, imagem,
// slide e pop-up conta 1; o banner conta 1; a cor do carrossel conta 1.
export function vitrineChanges(saved: VitrineConfig, now: VitrineConfig): number {
  return (
    changedItems(saved.phrases, now.phrases) +
    changedItems(saved.barImages, now.barImages) +
    changedItems(saved.heroSlides, now.heroSlides) +
    changedItems(saved.popups, now.popups) +
    (same(saved.banner, now.banner) ? 0 : 1) +
    (saved.heroStyle === now.heroStyle ? 0 : 1)
  );
}
