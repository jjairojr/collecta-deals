import { lazy, type ComponentType, type LazyExoticComponent } from "react";

// O arquivo da tela não chegou: ou a internet caiu, ou saiu uma versão nova do
// painel e o arquivo que esta aba conhece não existe mais no servidor.
export class ScreenLoadError extends Error {}

export function lazyScreen<P extends object>(
  load: () => Promise<{ default: ComponentType<P> }>,
): LazyExoticComponent<ComponentType<P>> {
  return lazy(() =>
    load().catch((cause: unknown) => {
      throw new ScreenLoadError(cause instanceof Error ? cause.message : "tela não carregou");
    }),
  );
}
