// G730: as perguntas abrem uma no lugar da outra. O 2º clique de um clique duplo cai na
// pergunta seguinte e a responderia antes de alguém ler. Só o 1º clique vale. O Enter e o
// espaço chegam com detail 0 e passam.
//
// G981: o 2º clique para aqui, mas o mousedown dele já tirou o foco do lugar. No Chrome ele
// fica no botão embaixo do ponteiro, que pode ser o que marca; no Safari vai para a página.
// Um Enter logo depois responderia a pergunta. Por isso o foco volta ao botão que não muda nada.
export function firstClickOnly(
  e: { detail: number; stopPropagation: () => void },
  safe?: { focus: (options?: FocusOptions) => void } | null,
): void {
  if (e.detail > 1) {
    e.stopPropagation();
    safe?.focus(RING);
  }
}

// G981 e G982, ajuste da Designer: o foco por script pede o anel. O Safari só mostra o
// :focus-visible depois de um gesto do teclado, então o Tab preso e a volta a "Cancelar"
// ficavam sem anel. O Chrome ignora a opção e segue igual. Sem tipo escrito, porque o
// FocusOptions do TS ainda não tem focusVisible e a checagem do objeto reclamaria.
const RING = { preventScroll: true, focusVisible: true };

// G982: o foco fica preso na janela. Tab e Shift+Tab giram entre os botões dela, também no
// Safari, que sozinho pula os botões e sai da janela.
export const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function trapTab(
  e: { key: string; shiftKey: boolean; preventDefault: () => void },
  items: readonly { focus: (options?: FocusOptions) => void }[],
  active: unknown,
): void {
  if (e.key !== "Tab" || items.length === 0) {
    return;
  }
  e.preventDefault();
  const at = items.findIndex((item) => item === active);
  const last = items.length - 1;
  const next = e.shiftKey ? (at <= 0 ? last : at - 1) : at === last ? 0 : at + 1;
  items[next].focus(RING);
}

// G1065: com duas janelas abertas, um Esc fechava as duas, porque cada uma escuta a tecla na
// página. Agora só a de cima (a última aberta) responde ao teclado: Esc fecha só ela, e o Tab
// fica preso só nela. A de baixo volta a responder quando a de cima fecha.
export function dialogKey(
  e: { key: string; shiftKey: boolean; preventDefault: () => void },
  box: unknown,
  open: ArrayLike<unknown>,
  onCancel: () => void,
  items: () => readonly { focus: (options?: FocusOptions) => void }[],
  active: unknown,
): void {
  if (open[open.length - 1] !== box) {
    return;
  }
  if (e.key === "Escape") {
    onCancel();
  }
  trapTab(e, items(), active);
}

// G1071: com duas janelas, quando a de cima fechava, o foco caía na página e quem usa teclado
// perdia o lugar. Agora ele vai ao botão seguro (data-safe) da janela que ficou, com o anel.
// Só vale para uma janela que já estava aberta antes da que fechou: com 1 janela, ou quando
// uma pergunta abre no lugar da outra, nada muda (a nova já nasce no seu Cancelar). O
// data-safe, e não o 1º botão, porque o texto da janela pode ter um link antes dos botões.
export function focusTopSafe(
  open: ArrayLike<{ querySelector: (selector: string) => unknown }>,
  below: readonly unknown[],
): void {
  const top = open[open.length - 1];
  if (!top || !below.includes(top)) {
    return;
  }
  (top.querySelector("[data-safe]") as { focus: (options?: FocusOptions) => void } | null)?.focus(RING);
}
