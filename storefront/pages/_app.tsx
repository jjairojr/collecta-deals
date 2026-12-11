import "@/app/globals.css";
import type { AppProps } from "next/app";

// Só serve a pages/500.tsx: traz os estilos do site.
export default function App({ Component, pageProps }: AppProps) {
  return <Component {...pageProps} />;
}
