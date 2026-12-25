// O que falta numa etapa do checkout: o texto do aviso e o campo que recebe o
// cursor. Antes a tela só dizia "Confira o endereço.", sem andar até o campo.
import type { Address, Buyer } from "@/lib/checkout";

export interface Problem {
  /** `name` do campo, ou "shipping" para a escolha do frete. */
  field: string;
  notice: string;
}

interface Item {
  field: string;
  from: string;
  error?: string;
  empty: boolean;
}

function summary(items: Item[]): Problem | null {
  const wrong = items.filter((i) => i.error);
  const first = wrong[0];
  if (!first?.error) {
    return null;
  }
  if (wrong.length === 1) {
    return { field: first.field, notice: `${first.error}.` };
  }
  // "Faltam" só quando estão vazios; um CPF errado não falta, está para conferir.
  const verb = wrong.every((i) => i.empty) ? "Faltam" : "Confira";
  return { field: first.field, notice: `${verb} ${wrong.length} campos. Comece ${first.from}.` };
}

export function buyerProblem(b: Buyer, errors: Partial<Record<keyof Buyer, string>>): Problem | null {
  const item = (field: keyof Buyer, from: string): Item => ({
    field,
    from,
    error: errors[field],
    empty: !b[field].trim(),
  });
  return summary([
    item("name", "pelo nome"),
    item("email", "pelo e-mail"),
    item("phone", "pelo celular"),
    item("cpf", "pelo CPF"),
  ]);
}

/** Na ordem da tela: CEP, frete, endereço. `shipping` é o que falta no frete. */
export function addressProblem(
  a: Address,
  errors: Partial<Record<keyof Address, string>>,
  shipping?: string,
): Problem | null {
  const item = (field: keyof Address, from: string): Item => ({
    field,
    from,
    error: errors[field],
    empty: !a[field].trim(),
  });
  return summary([
    item("cep", "pelo CEP"),
    // Sem CEP certo não há frete para escolher: um aviso de cada vez.
    { field: "shipping", from: "pelo frete", error: errors.cep ? undefined : shipping, empty: true },
    item("street", "pela rua"),
    item("number", "pelo número"),
    item("district", "pelo bairro"),
    item("city", "pela cidade"),
    item("state", "pelo estado"),
  ]);
}

/**
 * G971 (Designer, rodada #459, nota 3): o aviso do frete leva a tela ao CEP, que fica logo acima
 * das opções. Antes a página parava no título "ESCOLHA COMO RECEBER", com o CEP 72 px acima da
 * tela no computador. O cursor continua indo às opções.
 */
export function revealFrom(field: string): string {
  return field === "shipping" ? "cep" : field;
}
