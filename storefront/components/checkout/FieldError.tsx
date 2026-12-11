// O que está errado no campo, na letra do texto do site: em pixel de 7px ninguém lia.
export default function FieldError({ children }: { children: React.ReactNode }) {
  return <span className="mt-1 block text-[13px] font-semibold text-brand-soft">{children}</span>;
}
