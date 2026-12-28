// CEP e endereço da Entrega. Um CEP novo leva embora o endereço do anterior: em
// 11/12/2026 o site no ar deixava a rua de São Paulo num pedido para Goiás.
import { digits, maskCEP, type Address, type CEPResult } from "@/lib/checkout";

/** O que a busca do CEP trouxe. `missing`: o que a pessoa escreve à mão. */
export interface CEPStatus {
  state: "idle" | "loading" | "done";
  missing: (keyof CEPResult)[];
}

const LABELS: Record<keyof CEPResult, string> = {
  street: "rua",
  district: "bairro",
  city: "cidade",
  state: "estado",
};
const FIELDS: (keyof CEPResult)[] = ["street", "district", "city", "state"];

// G652 (lote 201): o CEP recusado diz o que fazer. Não dizer que ele não existe: a mesma tela
// serve ao CEP que existe e não tem entrega.
export const CHECK_CEP = "Confira os 8 números e digite de novo.";
export const USE_STREET_CEP = "Use o CEP da sua rua.";

/**
 * Termina em 000, como o CEP geral antigo de cidade que hoje só cota pela rua (G658). Cidade de CEP
 * único também termina assim e cota: só perguntar isto depois que a cotação recusou o CEP.
 * Não vale para CEP começando com 00, que não existe (o menor é 01000-000): 00000-000 é engano
 * de digitação e recebe o "Confira os 8 números" (G1171, V9-3).
 */
export function isCityCEP(cep: string): boolean {
  return /^(?!00)\d{5}000$/.test(digits(cep));
}

/** O aviso do botão com o CEP recusado. */
export function noCarrierNotice(cep: string): string {
  return `Não achamos frete para esse CEP. ${isCityCEP(cep) ? USE_STREET_CEP : CHECK_CEP}`;
}

/** O aviso quando o servidor recusa o frete na hora de fechar. Sem opção nova (G654), o assunto é o CEP. */
export function shippingChangedNotice(failed: boolean, options: number, cep: string): string {
  if (failed) {
    return "Não conseguimos cotar o frete agora. Tente de novo em instantes.";
  }
  return options === 0 ? noCarrierNotice(cep) : "O valor do frete mudou. Escolha de novo a forma de envio.";
}

/** A cotação terminou sem nenhuma transportadora. Transportadora fora do ar (`failed`) não é recusa. */
export function cepRefused(q: { hasCEP: boolean; quoting: boolean; failed: boolean; carriers: unknown[] | null }): boolean {
  return q.hasCEP && !q.quoting && !q.failed && q.carriers?.length === 0;
}

export const CEP_IDLE: CEPStatus = { state: "idle", missing: [] };

/** Endereço vazio, só com o CEP novo. */
export function addressForCEP(cep: string): Address {
  return { cep, street: "", number: "", complement: "", district: "", city: "", state: "" };
}

/**
 * Junta o que a busca trouxe. Com `keepTyped` (o mesmo CEP digitado de novo),
 * só preenche o que está vazio: o que a pessoa escreveu fica.
 */
export function fillAddress(a: Address, found: CEPResult, keepTyped: boolean): Address {
  const pick = (now: string, base: string) => (keepTyped ? now || base : base || now);
  return {
    ...a,
    street: pick(a.street, found.street),
    district: pick(a.district, found.district),
    city: pick(a.city, found.city),
    state: pick(a.state, found.state),
  };
}

export function missingFrom(found: CEPResult | null): (keyof CEPResult)[] {
  return FIELDS.filter((key) => !found?.[key]);
}

/** Algo que só a pessoa escreve: a busca do CEP não traz número nem complemento. */
const typedByHand = (a: Address) => Boolean(a.number || a.complement);

/** "rua, bairro e cidade" */
function listed(fields: (keyof CEPResult)[]): string {
  const names = fields.map((f) => LABELS[f]);
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

/** Aviso para preencher à mão, ou nada quando a busca trouxe tudo. */
export function manualAddressNote(status: CEPStatus): string | null {
  if (status.state !== "done" || status.missing.length === 0) {
    return null;
  }
  return status.missing.length === FIELDS.length
    ? `Não achamos o endereço desse CEP. Preencha ${listed(status.missing)} à mão.`
    : `Esse CEP não informa ${listed(status.missing)}. Preencha à mão.`;
}

/**
 * Trata cada mudança no campo de CEP. Só a resposta do último CEP digitado vale:
 * com internet lenta, a do anterior chegava depois e trazia o endereço antigo.
 * Quem erra um número e volta ao CEP certo (lote 201) acha o que já tinha escrito para ele.
 */
export function cepHandler(
  lookup: (cep: string) => Promise<CEPResult | null>,
  update: (change: (a: Address) => Address) => void,
  report: (status: CEPStatus) => void,
): (raw: string, keep?: boolean) => Promise<void> {
  let latest = 0;
  let addressCEP = ""; // o CEP completo a que o endereço na tela pertence
  let left: { cep: string; address: Address } | null = null; // o endereço escrito para o CEP que saiu
  // `keep`: o endereço na tela já é deste CEP (veio do rascunho do lote 159).
  return async (raw, keep = false) => {
    const turn = ++latest;
    const cep = maskCEP(raw);
    const full = digits(cep);
    if (full.length !== 8) {
      update((a) => ({ ...a, cep }));
      report(CEP_IDLE);
      return;
    }
    const same = keep || full === addressCEP;
    // No primeiro CEP não há endereço de outro para tirar: fica o que foi escrito.
    const first = addressCEP === "";
    const before = addressCEP;
    let held: typeof left | undefined; // o guardado de antes desta troca: o React pode rodar a mudança duas vezes
    addressCEP = full;
    update((a) => {
      if (same || first) {
        return { ...a, cep };
      }
      if (held === undefined) {
        held = left;
      }
      const back = held?.cep === full ? held.address : null;
      // Passar por outro CEP sem escrever nada nele não apaga o que ficou guardado.
      left = back || !held || held.cep === before || typedByHand(a) ? { cep: before, address: a } : held;
      if (back) {
        return { ...back, cep };
      }
      return addressForCEP(cep);
    });
    report({ state: "loading", missing: [] });
    const found = await lookup(full);
    if (turn !== latest) {
      return;
    }
    if (found) {
      update((a) => fillAddress(a, found, same || held?.cep === full));
    }
    report({ state: "done", missing: missingFrom(found) });
  };
}
