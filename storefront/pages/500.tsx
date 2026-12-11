import Head from "next/head";
import ErrorPage, { ERROR_PAGE_TITLE } from "@/components/ui/ErrorPage";
import { fontRootCSS } from "@/lib/fonts";

// O site todo vive em app/. Esta pasta existe só por esta tela: quando uma página
// guardada em cache (carta, selado, coleção) é pedida pela primeira vez e o servidor
// falha, o Next não usa app/global-error.tsx e sim a página 500, que só pode ser
// trocada aqui.
export default function ServerError() {
  return (
    <>
      <Head>
        <title>{ERROR_PAGE_TITLE}</title>
        <meta name="theme-color" content="#141416" />
        <meta name="robots" content="noindex" />
        <style dangerouslySetInnerHTML={{ __html: fontRootCSS }} />
      </Head>
      <ErrorPage />
    </>
  );
}
