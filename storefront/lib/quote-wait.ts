// G966 (gaps.md G966, design.md "G966"): a cotação por CEP lenta não prende o CONTINUAR.
// Até 5 s ele espera com "CALCULANDO FRETE...". Passou disso, a linha troca para
// "O frete está demorando." com TENTAR DE NOVO, e o botão solta. A resposta que chegar depois
// mostra as opções sem nada marcado. Preço e frete não mudam: só a espera tem limite.
import { resumeGuard, type ResumeTimers } from "@/lib/checkout-resume";

export const QUOTE_SLOW_MS = 5000;
export const QUOTE_SLOW_TEXT = "O frete está demorando.";

/** Liga o relógio da cotação e devolve o "desliga". O onSlow roda no máximo uma vez. */
export function quoteSlowGuard(onSlow: () => void, ms = QUOTE_SLOW_MS, timers?: ResumeTimers): () => void {
  return resumeGuard(onSlow, ms, timers);
}

/** O CONTINUAR espera a cotação por CEP só no envio e só até ela ficar lenta. */
export function shipLocked(quoting: boolean, slow: boolean, mode: string): boolean {
  return quoting && !slow && mode === "ship";
}

/**
 * G966 (Designer, nota 1): o aviso "Não conseguimos cotar o frete agora." da volta some quando a
 * cotação do mesmo CEP chega. As opções são a resposta.
 */
export function quoteClearsFailed(failedCEP: string | null, cep: string): boolean {
  return failedCEP !== null && failedCEP !== "" && failedCEP === cep;
}

// G969 (Designer, rodada #459, nota 1): trocar o pagamento cota o frete de novo, e a lista de
// antes fica na tela (é do outro pagamento). Até a cotação nova chegar, a barra e o resumo não
// somam o frete de antes: mostram o total sem o frete e dizem o que o CONTINUAR espera.
// Nenhum valor novo: só esconde o frete que ainda não vale.
export const SHIPPING_PENDING_TEXT = {
  card: "Calculando o frete do cartão...",
  pix: "Calculando o frete do Pix...",
} as const;

/** O frete marcado ainda espera a cotação nova (troca de pagamento ou carrinho com a lista na tela). */
export function shippingPending(mode: string, chosen: boolean, quoting: boolean): boolean {
  return mode === "ship" && chosen && quoting;
}

/** O total da barra e do resumo: o de sempre, sem o frete enquanto ele espera a cotação nova. */
export function shownTotal(itemsCents: number, shippingCents: number, discountCents: number, waits: boolean): number {
  return Math.max(itemsCents + (waits ? 0 : shippingCents) - discountCents, 0);
}

/**
 * G969 (AJUSTE da Designer, rodada 7a708f1e): na barra de 1 andar a linha de espera tem 31 letras e
 * cortava com "…" a 360 no Chrome e a 390 no WebKit. Na espera ela desce em até 2 linhas; abaixo
 * de 360 fica como a barra de 2 andares. Só as classes da linha mudam, o texto não.
 */
export const BAR_WAIT_LINES =
  "row-start-3 line-clamp-2 whitespace-normal max-[359px]:row-start-2 max-[359px]:line-clamp-2 max-[359px]:whitespace-normal @max-[17em]:row-start-3";
