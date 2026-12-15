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
/** O aviso do botão com o CEP recusado. */
export const NO_CARRIER_NOTICE = `Não achamos frete para esse CEP. ${CHECK_CEP}`;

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
 */
export function cepHandler(
  lookup: (cep: string) => Promise<CEPResult | null>,
  update: (change: (a: Address) => Address) => void,
  report: (status: CEPStatus) => void,
): (raw: string, keep?: boolean) => Promise<void> {
  let latest = 0;
  let addressCEP = ""; // o CEP completo a que o endereço na tela pertence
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
    addressCEP = full;
    update((a) => (same || first ? { ...a, cep } : addressForCEP(cep)));
    report({ state: "loading", missing: [] });
    const found = await lookup(full);
    if (turn !== latest) {
      return;
    }
    if (found) {
      update((a) => fillAddress(a, found, same));
    }
    report({ state: "done", missing: missingFrom(found) });
  };
}
