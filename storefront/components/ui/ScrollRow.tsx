// Uma linha de botões que rola de lado no celular, até a borda da tela. A sobra
// em cima e embaixo é para o contorno do foco não ser cortado.
export default function ScrollRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mx-5 flex w-[calc(100%+2.5rem)] flex-nowrap gap-2 overflow-x-auto -mt-1.5 px-5 py-1.5 [scrollbar-width:none] sm:mx-0 sm:w-auto sm:max-w-full sm:px-0 [&::-webkit-scrollbar]:hidden"
    >
      {children}
    </div>
  );
}
