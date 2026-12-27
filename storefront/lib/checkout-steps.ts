// Ordem das etapas do checkout. A entrega (CEP e frete) vem antes dos dados
// pessoais: no GA de 07/12/2026, 46% de quem iniciava o checkout saía antes de
// ver o frete, que só aparecia depois de nome, e-mail, celular e CPF.
export type StepNumber = 1 | 2 | 3 | 4;

export const STEP_DELIVERY: StepNumber = 1;
export const STEP_BUYER: StepNumber = 2;
export const STEP_PAYMENT: StepNumber = 3;
export const STEP_REVIEW: StepNumber = 4;

// G1291 (design.md "G1288-G1291", item 3): rótulos curtos, para caber com letra grande. Só o
// rótulo do passo muda; os títulos dos cartões ("Pagamento", "Revisão") continuam.
export const STEPS: { n: StepNumber; label: string }[] = [
  { n: STEP_DELIVERY, label: "Entrega" },
  { n: STEP_BUYER, label: "Dados" },
  { n: STEP_PAYMENT, label: "Pagar" },
  { n: STEP_REVIEW, label: "Revisar" },
];
