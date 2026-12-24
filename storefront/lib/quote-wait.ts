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
