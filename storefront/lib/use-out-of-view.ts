import { useEffect, useState, type RefObject } from "react";

/** Com menos que isto à vista, o botão conta como fora da tela. */
const SEEN = 0.8;

/**
 * Se o botão da página está fora da tela, ou quase: rolou para longe, ou a barra do
 * Safari tapa a maior parte dele. Falso até a primeira medida e onde o navegador não
 * sabe medir. `key` muda quando a página passa a mostrar outro produto.
 */
export function useOutOfView(target: RefObject<Element | null>, key: string): boolean {
  const [out, setOut] = useState(false);

  useEffect(() => {
    const el = target.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setOut(false);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => setOut(entries[entries.length - 1].intersectionRatio < SEEN),
      { threshold: SEEN },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [target, key]);

  return out;
}
