import { useEffect, useState } from "react";
import { BellRing, BellOff, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  disablePush,
  enablePush,
  getPushState,
  sendTestPush,
  type PushState,
} from "@/lib/web-push";

// Rodapé do sino: liga/desliga os avisos na tela bloqueada deste aparelho.
export function PushNotificationToggle({ userId }: { userId: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void getPushState(userId)
      .then((s) => alive && setState(s))
      .catch(() => alive && setState("unsupported"));
    return () => {
      alive = false;
    };
  }, [userId]);

  if (!state || state === "unsupported") return null;

  const run = async (action: () => Promise<void>, success: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(success);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível concluir.");
    } finally {
      setState(await getPushState(userId).catch(() => "off" as const));
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Notificações no celular"
      className="border-t bg-muted/30 px-4 py-3 text-xs"
    >
      {state === "needs-install" && (
        <p className="text-muted-foreground">
          <span className="font-semibold text-foreground">Quer avisos na tela bloqueada?</span> No
          iPhone, abra este site no Safari, toque em Compartilhar →{" "}
          <b>Adicionar à Tela de Início</b> e entre pelo ícone. Depois ative aqui.
        </p>
      )}
      {state === "denied" && (
        <p className="text-muted-foreground">
          <span className="font-semibold text-foreground">
            Notificações bloqueadas neste aparelho.
          </span>{" "}
          Libere nos Ajustes do celular → Notificações → Residual (ou nas configurações do site, no
          Android).
        </p>
      )}
      {state === "off" && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-muted-foreground">
            Receba estes avisos na tela bloqueada deste aparelho.
          </p>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              void run(() => enablePush(userId), "Notificações ativadas neste aparelho.")
            }
          >
            <BellRing className="mr-1 h-3.5 w-3.5" />
            Ativar
          </Button>
        </div>
      )}
      {state === "on" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium text-foreground">
            <BellRing className="mr-1 inline h-3.5 w-3.5 text-primary" />
            Avisos ativos neste aparelho
          </p>
          <div className="flex gap-1">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(
                  () => sendTestPush(),
                  "Teste colocado na fila. Confira a notificação neste aparelho.",
                )
              }
            >
              <Send className="mr-1 h-3.5 w-3.5" />
              Testar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => void run(disablePush, "Notificações desativadas neste aparelho.")}
            >
              <BellOff className="mr-1 h-3.5 w-3.5" />
              Desativar
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
