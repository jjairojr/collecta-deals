import { Component, Suspense, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { ScreenLoadError } from "../lazyScreen";
import { Button } from "./ui/button";

// Segura a tela aberta: avisa enquanto o arquivo dela chega e, se algo falha,
// oferece recarregar em vez de deixar o painel em branco. O menu continua de pé.
export default class ScreenBoundary extends Component<{ children: ReactNode; hidden?: boolean }, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (error !== null) {
      return (
        <div
          role="alert"
          className="sticker sticker-sm mt-6 flex flex-col items-center gap-4 rounded-[12px] bg-panel px-4 py-10 text-center"
        >
          <p className="max-w-md text-sm text-slate-300">
            {error instanceof ScreenLoadError
              ? "Esta tela não abriu. O painel pode ter sido atualizado ou a internet caiu. Confira a internet e recarregue a página."
              : "Esta tela parou por um erro. Recarregue a página. Se continuar, avise quem cuida do painel."}
          </p>
          <Button variant="primary" onClick={() => window.location.reload()}>
            <RefreshCw />
            Recarregar
          </Button>
        </div>
      );
    }
    return (
      <Suspense
        fallback={
          <p role="status" className="mt-6 text-sm text-slate-400">
            Carregando a tela…
          </p>
        }
      >
        <div hidden={this.props.hidden}>{this.props.children}</div>
      </Suspense>
    );
  }
}
