// O que está errado no campo, na letra do texto do site: em pixel de 7px ninguém lia.
// G1263: `id` para o campo apontar para o erro (aria-describedby) e o leitor de tela ler o motivo.
export default function FieldError({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <span id={id} className="mt-1 block text-[13px] font-semibold text-brand-soft">
      {children}
    </span>
  );
}
