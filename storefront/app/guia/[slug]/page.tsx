import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Breadcrumb from "@/components/ui/Breadcrumb";
import Container from "@/components/ui/Container";
import DocSection from "@/components/ui/DocSection";
import FaqSection from "@/components/ui/FaqSection";
import SectionHead from "@/components/ui/SectionHead";
import SealedGrid from "@/components/SealedGrid";
import GuideLinks from "@/components/guide/GuideLinks";
import JsonLd from "@/components/seo/JsonLd";
import { loadCatalog } from "@/lib/catalog";
import { brl, pixelText } from "@/lib/format";
import { GUIDES, guideBySlug, guideFaq, guideMeta, guidePath, SHELF_ID, shelfProducts, topProductOf } from "@/lib/guides";
import { shipsByPromise } from "@/lib/preorder";
import { articleJsonLd, breadcrumbJsonLd, type FaqItem } from "@/lib/seo";

// G953: 60 s (era 300). O title e a pergunta do Natal mudam às 20h de 24/12 só no servidor.
export const revalidate = 60;
export const dynamicParams = false;

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const guide = guideBySlug(slug);
  if (!guide) {
    return {};
  }
  // Lote 276: até 24/12, o title e a description da retirada em Goiânia (guideMeta).
  const meta = guideMeta(guide);
  return {
    title: meta.metaTitle,
    description: meta.description,
    alternates: { canonical: guidePath(guide) },
  };
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const guide = guideBySlug(slug);
  if (!guide) {
    notFound();
  }
  const { sealed, accessories } = await loadCatalog();
  const products = guide.shelf ? shelfProducts(guide.shelf, sealed, accessories) : [];
  // Sem produto na prateleira, some tudo o que leva até ela.
  const hasShelf = products.length > 0;
  const jump = hasShelf ? guide.shelf?.jump : undefined;
  const base = guide.shelf?.kind === "accessory" ? "acessorio" : "selado";
  const top = topProductOf(guide, sealed);
  const priceFaq: FaqItem[] =
    guide.shelf && products.length > 0
      ? [
          {
            q: `Quanto custa na Collecta hoje?`,
            a: `${products
              .slice(0, 8)
              .map((p) => `${p.headline ?? p.name}: ${brl(p.price)} no Pix`)
              .join("; ")}. Preços atualizados com o estoque do site.`,
          },
        ]
      : [];
  const others = GUIDES.filter((g) => g.slug !== guide.slug && g.games.some((id) => guide.games.includes(id)));
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Collecta", path: "/" },
          { name: "Guias", path: "/guia" },
          { name: guide.title },
        ])}
      />
      <JsonLd
        data={articleJsonLd({
          title: guide.title,
          description: guide.description,
          path: guidePath(guide),
          updated: guide.updated,
          published: guide.published,
        })}
      />
      {/* Com o botão, o alto fica mais justo no celular: ele cabe na primeira tela. */}
      <Container narrow className={jump ? "pb-9 pt-5 sm:pt-9" : "py-9"}>
        <Breadcrumb items={[{ label: "GUIAS", href: "/guia" }, { label: pixelText(guide.title) }]} />
        <div className={jump ? "mt-4 sm:mt-6" : "mt-6"}>
          <SectionHead title={guide.title} eyebrow={guide.eyebrow} size={jump ? "sm" : "md"} heading="h1" />
        </div>
        <p
          className={`max-w-3xl text-white ${jump ? "text-[15px] leading-normal sm:text-[17px] sm:leading-relaxed" : "text-[17px] leading-relaxed"}`}
        >
          {guide.answer}
        </p>
        {top && guide.topProduct && (
          <p className="mt-4 text-[15px] sm:mt-6 sm:text-[17px]">
            <Link
              href={`/selado/${top.slug}`}
              className="inline-flex min-h-11 items-center font-semibold text-brand-soft underline underline-offset-4"
            >
              <span>
                {guide.topProduct.label}: <span className="whitespace-nowrap">{brl(top.price)} no Pix ›</span>
              </span>
            </Link>
          </p>
        )}
        {(jump || guide.question) && (
          <div className="mt-4 flex flex-wrap items-center gap-x-5 sm:mt-6">
            {jump && (
              <a
                href={`#${SHELF_ID}`}
                className="arcade-press sticker inline-flex min-h-11 items-center justify-center rounded-[10px] bg-brand px-5 font-pixel text-[10px] uppercase text-outline [--sh:4px]"
              >
                {jump}
              </a>
            )}
            {guide.question && (
              <a
                href={guide.question.href}
                className="inline-flex min-h-11 items-center text-[15px] text-brand-soft underline underline-offset-4"
              >
                {guide.question.label}
              </a>
            )}
          </div>
        )}
        <div className="mt-8 grid gap-4">
          {guide.sections.map((s) => (
            <DocSection key={s.title} title={s.title}>
              {s.body.map((p) =>
                typeof p === "string" ? (
                  <p key={p}>{p}</p>
                ) : (
                  <p key={p.lead}>
                    <strong className="text-white">{p.lead}</strong> {p.text}
                    {p.link && (hasShelf || !p.link.href.startsWith("#")) && (
                      <>
                        {" "}
                        <Link href={p.link.href} className="text-brand-soft underline underline-offset-4">
                          {p.link.label}
                        </Link>
                      </>
                    )}
                    {p.also && (
                      <>
                        {" · "}
                        <Link href={p.also.href} className="text-brand-soft underline underline-offset-4">
                          {p.also.label}
                        </Link>
                      </>
                    )}
                  </p>
                ),
              )}
            </DocSection>
          ))}
        </div>
        {guide.shelf && hasShelf && (
          <section id={jump ? SHELF_ID : undefined} className={jump ? "mt-10 scroll-mt-5 max-sm:flex max-sm:flex-col" : "mt-10"}>
            {/* G744: com o salto, no celular, o título fica numa linha e o link desce para depois da grade. */}
            <SectionHead
              title={guide.shelf.title}
              eyebrow="NA COLLECTA"
              size={jump ? "xs" : "md"}
              eyebrowDesktopOnly={!!jump}
              actionBelowOnMobile={!!jump}
              action={{ label: guide.shelf.hrefLabel, href: guide.shelf.href }}
            />
            <SealedGrid list={products.slice(0, 8)} listId={`guia_${guide.slug}`} listName={guide.title} />
            <ul className={jump ? "mt-6 space-y-1 text-sm text-muted max-sm:order-last" : "mt-6 space-y-1 text-sm text-muted"}>
              {products.slice(0, 8).map((p) => (
                <li key={p.slug}>
                  <Link href={`/${base}/${p.slug}`} className="text-white underline-offset-4 hover:underline">
                    {p.headline ?? p.name}
                  </Link>
                  : {brl(p.price)} no Pix{shipsByPromise(p) ? ` · ${shipsByPromise(p)}` : ""}
                </li>
              ))}
            </ul>
          </section>
        )}
        <FaqSection items={[...priceFaq, ...guideFaq(guide)]} />
        <section className="sticker mt-10 rounded-[14px] bg-surface p-6 sm:p-8 [--sh:6px]">
          <h2 className="font-display text-3xl font-bold leading-none text-white">Continue por aqui</h2>
          <ul className="mt-5 grid gap-x-8 gap-y-3 text-[15px] sm:grid-cols-2">
            {guide.links.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="text-brand-soft underline-offset-4 hover:underline">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <GuideLinks guides={others.slice(0, 6)} title="Outros guias" />
        <p className="mt-8 text-xs text-faint">
          Atualizado em {guide.updated.split("-").reverse().join("/")}. Preços e estoque desta página vêm do site em
          tempo real.
        </p>
      </Container>
    </>
  );
}
