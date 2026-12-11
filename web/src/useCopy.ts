import { useState } from "react";

// Copiar pode ser recusado pelo navegador. refused guarda o texto que não foi copiado,
// para a tela avisar e mostrar ele: sem isso a pessoa cola o que tinha copiado antes.
export function useCopy() {
  const [copied, setCopied] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  const copy = async (text: string) => {
    setRefused(null);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
      setRefused(text);
    }
  };

  return { copied, refused, copy };
}
