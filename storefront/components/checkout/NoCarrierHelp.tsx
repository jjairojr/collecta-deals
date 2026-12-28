import { isCityCEP } from "@/lib/checkout-address";

// G1204: no CEP geral da cidade, a pessoa não sabe o CEP da rua. O link leva à busca dos Correios
// e a frase cinza deixa de pedir "se o CEP estiver certo", porque ele não está.
export const CORREIOS_CEP_URL = "https://buscacepinter.correios.com.br/app/endereco/index.php";

/** O que vem depois de "Não achamos frete": a busca nos Correios (só CEP geral) e a frase cinza. */
export default function NoCarrierHelp({ cep, hasPickup }: { cep: string; hasPickup: boolean }) {
  if (!isCityCEP(cep)) {
    return (
      <p className="mt-2 text-muted">
        Se o CEP estiver certo,{" "}
        {hasPickup ? "retire na loja em Goiânia ou fale com a gente." : "fale com a gente."}
      </p>
    );
  }
  return (
    <>
      <a
        href={CORREIOS_CEP_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 inline-flex min-h-[48px] items-center text-brand-soft underline underline-offset-4"
      >
        Buscar o CEP da rua nos Correios
        <span className="sr-only"> (abre em outra aba)</span>
      </a>
      <p className="mt-2 text-muted">
        {hasPickup ? "Ou retire na loja em Goiânia, ou fale com a gente." : "Ou fale com a gente."}
      </p>
    </>
  );
}
