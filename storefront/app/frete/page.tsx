import type { Metadata } from "next";
import Link from "next/link";
import Container from "@/components/ui/Container";
import Section from "@/components/ui/DocSection";
import SectionHead from "@/components/ui/SectionHead";
import { loadCatalog } from "@/lib/catalog";
import { brl } from "@/lib/format";
import { boosterDealFor, boosterDealSentence, freeShippingRange, PAC_MAX_LABEL } from "@/lib/free-shipping";
import { HANDLING_LABEL, SHIPPING, STORE_ADDRESS_LINE } from "@/lib/store";

export const metadata: Metadata = {
  title: "Frete e prazo de entrega",
  description: `Como a Collecta envia cartas e produtos selados: frete calculado pelo CEP, postagem em até ${HANDLING_LABEL} e retirada na loja em Goiânia.`,
  alternates: { canonical: "/frete" },
};

export const revalidate = 60;

export default async function FretePage() {
  const { freeShippingMinBRL, freeShippingBooster, sealed } = await loadCatalog();
  const booster = boosterDealFor(freeShippingBooster, sealed);
  return (
    <Container narrow className="py-9">
      <SectionHead title="Frete e prazo de entrega" eyebrow="COLLECTA" size="md" heading="h1" />
      <div className="grid gap-4">
        <Section title="Quanto custa">
          <p>
            O frete é calculado pelo CEP no checkout, com as opções de entrega disponíveis para o seu endereço e o preço
            de cada uma. O envio mais barato começa em cerca de {brl(SHIPPING.minBRL * 100)}.
          </p>
          {freeShippingMinBRL > 0 && (
            <p>
              <strong>Frete grátis para todo o Brasil</strong> em compras{" "}
              {freeShippingRange(freeShippingMinBRL)} em produtos: no checkout, a opção de envio mais barata para o seu CEP
              sai de graça. As outras opções de envio continuam pagas. O valor conta sempre o preço dos produtos no Pix, também quando você paga no cartão, sem o frete.
              Se a compra passar de {PAC_MAX_LABEL} em produtos, não há opção grátis.
            </p>
          )}
          {booster && (
            <p>
              <strong>Frete grátis com boosters:</strong> {boosterDealSentence(booster)}, seja qual for o valor da
              compra. As outras opções de envio continuam pagas.
            </p>
          )}
        </Section>
        <Section title="Prazo">
          <p>
            Postamos o pedido em até {HANDLING_LABEL} depois da confirmação do pagamento. O prazo de transporte depende
            da opção escolhida e do CEP, e aparece no checkout antes de você pagar.
          </p>
          <p>Todo envio tem código de rastreio, que mandamos assim que o pedido é postado.</p>
        </Section>
        <Section title="Embalagem">
          <p>
            Cada carta vai em sleeve e toploader, dentro de embalagem rígida. Produto selado segue com proteção extra
            para não amassar a caixa nem o lacre.
          </p>
        </Section>
        <Section title="Retirada na loja">
          <p>
            Em Goiânia você pode escolher retirar na loja no checkout, sem frete. Depois do pagamento a gente combina o
            dia pelo WhatsApp. Endereço: {STORE_ADDRESS_LINE}.
          </p>
        </Section>
        <Section title="Problema na entrega">
          <p>
            Se o pedido chegar danificado ou diferente do anunciado, veja a{" "}
            <Link href="/politica-de-devolucao" className="text-brand-soft underline-offset-4 hover:underline">
              política de devolução e trocas
            </Link>
            .
          </p>
        </Section>
      </div>
    </Container>
  );
}
