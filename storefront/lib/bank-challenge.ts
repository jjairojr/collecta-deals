// A confirmação do banco (3DS) que este pedido abriu nesta aba. Fica só na aba
// (sessionStorage) e só com a hora em que começou e se a pessoa disse que já confirmou:
// nada do cartão, nem o endereço ou o código da confirmação. A página do pedido usa para
// dizer que o banco espera, em vez de "estamos confirmando", até o prazo do banco.
//
// Prazo: "Quando o Challenge é iniciado, o usuário tem cerca de 5 minutos para completá-lo"
// (Mercado Pago, https://www.mercadopago.com.br/developers/pt/docs/checkout-api-payments/how-tos/integrate-3ds).
//
// Reabrir a mesma confirmação depois de recarregar não foi conferido com um banco de
// verdade (a documentação não diz, e o protocolo 3DS prevê o erro "Multiple CReq messages
// not supported"). Por isso a página não tem botão para reabrir: pede para confirmar pelo
// aviso ou pelo app do banco.

const KEY = "collecta.bank-challenge.";
export const CHALLENGE_MS = 5 * 60 * 1000;

export interface BankChallenge {
  at: number;
  /** A pessoa tocou em "Já confirmei" ou o banco avisou que terminou. */
  confirmed?: true;
}

function read(orderID: string): BankChallenge | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY + orderID) ?? "null") as Partial<BankChallenge> | null;
    return saved && typeof saved.at === "number" ? { at: saved.at, ...(saved.confirmed ? { confirmed: true } : {}) } : null;
  } catch {
    return null; // sem armazenamento ou guardado estragado: a tela de hoje
  }
}

function write(orderID: string, c: BankChallenge): void {
  try {
    sessionStorage.setItem(KEY + orderID, JSON.stringify(c));
  } catch {
    // sem armazenamento, a página do pedido mostra a tela de hoje
  }
}

/** O banco pediu a confirmação agora. */
export function rememberChallenge(orderID: string, now = Date.now()): void {
  write(orderID, { at: now });
}

/** "Já confirmei" ou o fim avisado pelo banco: a tela não volta a pedir a confirmação. */
export function markChallengeConfirmed(orderID: string): void {
  const saved = read(orderID);
  if (saved) {
    write(orderID, { ...saved, confirmed: true });
  }
}

export function clearChallenge(orderID: string): void {
  try {
    sessionStorage.removeItem(KEY + orderID);
  } catch {
    // nada a apagar
  }
}

/** A confirmação desta aba, dentro do prazo do banco. Vencida ou sem nada: nulo. */
export function bankWaiting(orderID: string, now = Date.now()): BankChallenge | null {
  const saved = read(orderID);
  if (!saved) {
    return null;
  }
  const age = now - saved.at;
  return age >= 0 && age < CHALLENGE_MS ? saved : null;
}
