import { authorized, allowedEndpoint, pathFor, deliveryOutcome, pushWindow } from "./security.ts";
function equal(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(`Esperado ${b}, recebido ${a}`);
}
Deno.test("webhook exige segredo privado, inclusive rejeitando cabeçalhos grandes", () => {
  const secret = "local-test-secret-not-a-real-credential-123";
  equal(authorized(null, secret), false);
  equal(authorized("Bearer public-key", secret), false);
  equal(authorized("Bearer " + secret, secret), true);
  equal(authorized("Bearer " + secret + "x", secret), false);
  equal(authorized("Bearer " + secret, undefined), false);
  equal(authorized("x".repeat(1000), secret), false);
});
Deno.test("endereços aceitam somente provedores push confiáveis", () => {
  for (const endpoint of [
    "https://fcm.googleapis.com/fcm/send/test",
    "https://web.push.apple.com/test",
    "https://updates.push.services.mozilla.com/wpush/v2/test",
  ])
    equal(allowedEndpoint(endpoint), true);
  for (const endpoint of [
    "http://fcm.googleapis.com/test",
    "https://127.0.0.1/test",
    "https://169.254.169.254/test",
    "https://fcm.googleapis.com.evil.test/test",
    "https://web.push.apple.com@evil.test/test",
    "https://user:secret@fcm.googleapis.com/test",
    "https://fcm.googleapis.com:8443/test",
    "https://evil.test/test",
    "javascript:alert(1)",
  ])
    equal(allowedEndpoint(endpoint), false);
});
Deno.test("links preservam destino financeiro e rejeitam navegação arbitrária", () => {
  equal(
    pathFor({
      type: "finance_due",
      task_id: null,
      metadata: { path: "/contas-a-pagar?status=today" },
    }),
    "/contas-a-pagar?status=today",
  );
  equal(
    pathFor({ type: "finance_due", task_id: null, metadata: { path: "https://evil.test" } }),
    "/financeiro-propostas",
  );
  equal(pathFor({ type: "document_expiry", task_id: null }), "/documentos");
  equal(pathFor({ type: "contract_signed", task_id: null }), "/contratos");
  equal(
    pathFor({ type: "calculation_pending", task_id: null, metadata: { memory_id: "x" } }),
    "/memoria-de-calculo?situacao=pendentes",
  );
  const proposal = "0f8e2c1a-1b2c-4d3e-8f90-123456789abc";
  equal(
    pathFor({ type: "proposal_accepted", task_id: null, metadata: { proposal_id: proposal } }),
    `/propostas/${proposal}`,
  );
  equal(
    pathFor({ type: "proposal_accepted", task_id: null, metadata: { proposal_id: "../x" } }),
    "/propostas",
  );
});
Deno.test("somente falhas transitórias retornam para fila", () => {
  equal(deliveryOutcome(410), "gone");
  equal(deliveryOutcome(404), "gone");
  equal(deliveryOutcome(403), "failed");
  equal(deliveryOutcome(400), "failed");
  equal(deliveryOutcome(429), "retry");
  equal(deliveryOutcome(503), "retry");
  equal(deliveryOutcome(), "retry");
});

Deno.test(
  "lembrete alerta novamente a cada janela, mas retries não duplicam a identificação",
  () => {
    const n = {
      notification_id: "notice",
      type: "finance_due",
      metadata: { status: "today", reminder_window: "100" },
    };
    equal(pushWindow(n, 100 * 1200_000), { tag: "notice:100", ttl: 1200 });
    equal(pushWindow(n, 100 * 1200_000 + 60_000), { tag: "notice:100", ttl: 1140 });
    equal(
      pushWindow({ ...n, metadata: { ...n.metadata, reminder_window: "101" } }, 101 * 1200_000),
      { tag: "notice:101", ttl: 1200 },
    );
    equal(pushWindow(n, 101 * 1200_000).ttl, 1);
    equal(pushWindow({ ...n, metadata: { status: "upcoming" } }), { tag: "notice", ttl: 3600 });
    equal(pushWindow({ ...n, type: "contract_signed", metadata: {} }), {
      tag: "notice",
      ttl: 86400,
    });
  },
);
