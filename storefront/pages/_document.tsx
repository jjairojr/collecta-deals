import { Head, Html, Main, NextScript } from "next/document";

// Só serve a pages/500.tsx: diz que a página está em português.
export default function Document() {
  return (
    <Html lang="pt-BR">
      <Head />
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
