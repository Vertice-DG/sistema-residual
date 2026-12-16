import "jsr:@supabase/functions-js@2.120.0/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.107.0";
import webpush from "npm:web-push@3.6.7";
import { allowedEndpoint, authorized, deliveryOutcome, pathFor, pushWindow } from "./security.ts";

type Delivery = {
  id: string;
  token: string;
  subscription_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  notification_id: string;
  user_id: string;
  type: string;
  task_id: string | null;
  title: string;
  body: string | null;
  metadata: Record<string, unknown>;
};
const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!authorized(req.headers.get("Authorization"), Deno.env.get("PUSH_WEBHOOK_SECRET"))) {
    return json({ error: "Não autorizado." }, 401);
  }
  const projectUrl = Deno.env.get("SUPABASE_URL"),
    role = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY"),
    privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!projectUrl || !role || !publicKey || !privateKey)
    return json({ error: "Serviço indisponível." }, 503);
  const admin = createClient(projectUrl, role, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await admin.rpc("claim_push_deliveries");
  if (error) {
    console.error("Falha ao reservar envios", error.code);
    return json({ error: "Fila indisponível." }, 503);
  }
  const deliveries = (data ?? []) as Delivery[];
  try {
    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT") || "mailto:contato@residual.app.br",
      publicKey,
      privateKey,
    );
  } catch {
    return json({ error: "Configuração de envio indisponível." }, 503);
  }
  let accepted = 0,
    failed = 0;
  await Promise.all(
    deliveries.map(async (d) => {
      let outcome = "failed",
        status: number | null = null;
      if (d.type === "equipment_maintenance") {
        const current = await admin.rpc("maintenance_push_is_current", { recipient: d.user_id, details: d.metadata });
        if (current.error || current.data !== true) {
          const finished = await admin.rpc("finish_push_delivery", { target: d.id, claim_token: d.token, outcome: current.error ? "retry" : "failed", http_status: null });
          if (finished.error) console.error("Falha ao cancelar aviso de manutenção", finished.error.code);
          failed++;
          return;
        }
      }
      if (allowedEndpoint(d.endpoint)) {
        try {
          const window = pushWindow(d);
          const response = await webpush.sendNotification(
            { endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } },
            JSON.stringify({
              title: d.title.slice(0, 150),
              body: (d.body ?? "").slice(0, 500),
              url: pathFor(d),
              tag: window.tag,
              user_id: d.user_id,
            }),
            { TTL: window.ttl, urgency: "high", timeout: 10000 },
          );
          status = response.statusCode;
          outcome = "sent";
          accepted++;
        } catch (error) {
          status = (error as { statusCode?: number }).statusCode ?? null;
          outcome = deliveryOutcome(status ?? undefined);
          failed++;
          // Endpoints e chaves não entram nos logs.
          console.warn("Push não aceito", { status, outcome });
        }
      } else {
        failed++;
      }
      const finished = await admin.rpc("finish_push_delivery", {
        target: d.id,
        claim_token: d.token,
        outcome,
        http_status: status,
      });
      if (finished.error) console.error("Falha ao confirmar tentativa", finished.error.code);
    }),
  );
  return json({ processed: deliveries.length, accepted, failed });
});
