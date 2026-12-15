// Lote 222: o primeiro toque em COMPRAR AGORA e ADICIONAR vale, mesmo antes de a página
// ficar pronta. No 4G lento o botão aparece uns 2 s antes de funcionar, e o toque se perdia.
//
// Um script no começo do <body> ouve o toque antes do código da loja: guarda o botão e põe
// nele `data-toque` (o desenho está em shared/arcade.css) e `aria-busy`. Quando a página fica
// pronta, ela pega o toque guardado e faz o que o botão faz (lib/use-first-tap.ts). Há um
// toque por vez: repetir o mesmo botão não conta de novo, e o outro botão de compra fica com
// a vez. O toque acaba ao tocar em outra coisa (link, botão ou campo; tocar no vazio ou
// rolar não conta), ao sair da página e ao voltar.

export type TapKind = "adicionar" | "comprar";

export interface Tap {
  kind: TapKind;
  button: Element | null;
  /** A página já pegou este toque. */
  taken: boolean;
  /** A pessoa tocou no outro botão de compra antes de este acabar. */
  replaced: boolean;
}

declare global {
  interface Window {
    __collectaToque?: { tap: Tap | null; end: () => void };
  }
}

const OTHER = "a,button,input,select,textarea,label,summary,[role=button]";

/** O script que ouve o toque, antes de qualquer botão existir na página. */
export function tapBootScript(): string {
  return `(function(w){var s=w.__collectaToque={tap:null,end:end};function end(){var t=s.tap;s.tap=null;if(t&&t.button){t.button.removeAttribute("data-toque");t.button.removeAttribute("aria-busy")}}w.document.addEventListener("click",function(e){try{var b=e.target.closest("[data-compra]"),t=s.tap;if(b){var k=b.getAttribute("data-compra");if(t&&t.kind===k)return;if(t)t.replaced=true;end();s.tap={kind:k,button:b,taken:false,replaced:false};b.setAttribute("data-toque","");b.setAttribute("aria-busy","true")}else if(e.target.closest(${JSON.stringify(OTHER)}))end()}catch(x){}},true);w.addEventListener("pagehide",end);w.addEventListener("popstate",end)})(window);`;
}

/** O script do começo da página rodou. */
export function hearsTaps(): boolean {
  return window.__collectaToque !== undefined;
}

/** O botão que tem um toque à espera de a página ficar pronta. */
export function waitingTap(): TapKind | null {
  const tap = window.__collectaToque?.tap;
  return tap && !tap.taken ? tap.kind : null;
}

/**
 * Pega o toque, uma vez só: `null` quando ele já foi atendido. `button` é o botão de agora,
 * porque o React pode ter refeito o da primeira tela. Sem o script, todo toque vale.
 */
export function takeTap(kind: TapKind, button: Element | null): Tap | null {
  const store = window.__collectaToque;
  if (!store) {
    return { kind, button, taken: true, replaced: false };
  }
  const tap = store.tap;
  if (!tap || tap.taken || tap.kind !== kind) {
    return null;
  }
  tap.taken = true;
  if (button && tap.button !== button) {
    tap.button = button;
    button.setAttribute("data-toque", "");
    button.setAttribute("aria-busy", "true");
  }
  return tap;
}

/** Falso quando a pessoa já tocou em outra coisa, saiu da página ou voltou. */
export function tapLives(tap: Tap): boolean {
  const store = window.__collectaToque;
  return !store || store.tap === tap;
}

/** O botão volta ao normal. Se a vez já é de outro toque, não mexe nele. */
export function endTap(tap: Tap): void {
  if (window.__collectaToque?.tap === tap) {
    window.__collectaToque.end();
  }
}

/** A página saiu da tela: o toque que ela atendia acaba. */
export function leaveTap(): void {
  if (window.__collectaToque?.tap?.taken) {
    window.__collectaToque.end();
  }
}
