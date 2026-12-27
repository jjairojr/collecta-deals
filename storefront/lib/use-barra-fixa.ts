import { useEffect, useRef, type RefObject } from "react";
import { BARRA_MEDIDA_VAR, barraLetraGrande } from "@/lib/barra-fixa";

/** Mede a barra enquanto ela existir. Devolve como parar. */
function observa(el: HTMLElement): () => void {
  const root = document.documentElement;
  let regua = "";
  let maior = 0;
  const mede = () => {
    const css = getComputedStyle(el);
    const largura = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
    if (!barraLetraGrande(largura, parseFloat(css.fontSize))) {
      regua = "";
      maior = 0;
      root.style.removeProperty(BARRA_MEDIDA_VAR);
      return;
    }
    const agora = `${largura}/${css.fontSize}`;
    maior = agora === regua ? Math.max(maior, el.offsetHeight) : el.offsetHeight;
    regua = agora;
    root.style.setProperty(BARRA_MEDIDA_VAR, `${maior}px`);
  };
  const ro = new ResizeObserver(mede);
  ro.observe(el);
  mede();
  return () => {
    ro.disconnect();
    root.style.removeProperty(BARRA_MEDIDA_VAR);
  };
}

/**
 * G1288: com letra grande, a barra em dois andares fica mais alta que a folga fixa do fim da
 * página (92 px e as linhas). Aqui a altura real da barra vai para --barra-fixa-medida, e o
 * globals.css usa a maior das duas. Com letra normal a variável nem existe: a folga é a de hoje.
 * Como a folga fixa, ela não encolhe durante a rolagem (a linha do frete do carrinho some com o
 * Resumo à vista, G788): guarda a maior altura até a largura ou a letra mudar.
 * A barra pode aparecer depois (carrinho carregando), então confere a cada desenho.
 */
export function useBarraFixaMedida(bar: RefObject<HTMLElement | null>): void {
  const vigia = useRef<{ el: HTMLElement; stop: () => void } | null>(null);
  useEffect(() => {
    const el = bar.current;
    if ((vigia.current?.el ?? null) === el) {
      return;
    }
    vigia.current?.stop();
    vigia.current = el && typeof ResizeObserver !== "undefined" ? { el, stop: observa(el) } : null;
  });
  useEffect(
    () => () => {
      vigia.current?.stop();
      vigia.current = null;
    },
    [],
  );
}
