import LoadError from "./LoadError";

// Embaixo do campo de busca: "não deu para buscar" e "não existe" nunca se confundem.
export default function SearchNotice({
  error,
  nothing,
  onRetry,
}: {
  error: string | null;
  // O que dizer quando a busca foi feita e não achou nada; null enquanto não é o caso.
  nothing: string | null;
  onRetry: () => Promise<void>;
}) {
  if (error) {
    return <LoadError onRetry={onRetry} className="mt-2 py-2">{`Não deu para buscar. ${error}`}</LoadError>;
  }
  if (nothing) {
    return (
      <p role="status" className="mt-2 text-sm text-slate-400">
        {nothing}
      </p>
    );
  }
  return null;
}
