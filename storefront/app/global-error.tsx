"use client";

import "./globals.css";
import ErrorPage, { ERROR_PAGE_TITLE } from "@/components/ui/ErrorPage";
import { fontVariables } from "@/lib/fonts";

// Falha no layout, que lê o catálogo do servidor. Troca a página inteira, inclusive
// o <head>: por isso traz os próprios estilos, título e viewport.
export default function GlobalError() {
  return (
    <html lang="pt-BR" className={fontVariables}>
      <head>
        <title>{ERROR_PAGE_TITLE}</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#141416" />
        <meta name="robots" content="noindex" />
      </head>
      <body>
        <ErrorPage />
      </body>
    </html>
  );
}
