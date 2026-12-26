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

type AddressField = "street" | "number" | "district" | "city" | "state";

/** A frase do botão, em duas linhas. A fonte pixel não leva acento. */
export interface MissingLabel {
  lines: [string, string];
  /** Para o leitor de tela: com acento, e diz para onde o toque leva. */
  spoken: string;
}

const MISSING_ONE: Record<AddressField, MissingLabel> = {
  street: { lines: ["FALTA", "A RUA"], spoken: "Falta a rua. Ir para o campo" },
  number: { lines: ["FALTA O", "NUMERO"], spoken: "Falta o número. Ir para o campo" },
  district: { lines: ["FALTA O", "BAIRRO"], spoken: "Falta o bairro. Ir para o campo" },
  city: { lines: ["FALTA A", "CIDADE"], spoken: "Falta a cidade. Ir para o campo" },
  state: { lines: ["FALTA O", "ESTADO"], spoken: "Falta o estado. Ir para o campo" },
};

/**
 * G656: o que falta no endereço, no lugar do CONTINUAR. `errors` vem de `validateAddress`: a mesma
 * conta do aviso rosa. Nada quando o endereço está completo ou o CEP está errado (quem fala do CEP
 * é o aviso).
 */
export function missingLabel(errors: Partial<Record<keyof Address, string>>): MissingLabel | null {
  if (errors.cep) {
    return null;
  }
  const missing = (Object.keys(MISSING_ONE) as AddressField[]).filter((field) => errors[field]);
  if (missing.length < 2) {
    return missing.length === 1 ? MISSING_ONE[missing[0]] : null;
  }
  return {
    lines: ["FALTAM", `${missing.length} CAMPOS`],
    spoken: `Faltam ${missing.length} campos. Ir para o primeiro`,
  };
}
