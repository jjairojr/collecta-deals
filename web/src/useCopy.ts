import { useEffect, useRef, useState } from "react";

// Copiar pode ser recusado pelo navegador. refused guarda o texto que não foi copiado,
// para a tela avisar e mostrar ele: sem isso a pessoa cola o que tinha copiado antes.
// Com uma chave por campo (copy(texto, "cpf")), copiedKey diz qual linha mostra o visto;
// copied continua sendo o do botão sem chave.
export function useCopy() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const copy = async (text: string, key = "") => {
    setRefused(null);
    window.clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      // Um toque novo antes de 1,5 s não tem o visto apagado pelo toque de antes.
      timer.current = window.setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      setCopiedKey(null);
      setRefused(text);
    }
  };

  return { copied: copiedKey === "", copiedKey, refused, copy };
}
