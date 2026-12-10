import { loadEnv, type Plugin } from "vite";

// Somente a prévia local usa esta rota. A chave fica no processo do Vite.
export function deliveryGeocoder(): Plugin {
  return {
    name: "residual-delivery-geocoder",
    apply: "serve",
    configureServer(server) {
      const key = loadEnv(
        server.config.mode,
        server.config.envDir,
        "GOOGLE_MAPS_",
      ).GOOGLE_MAPS_GEOCODING_API_KEY;
      server.middlewares.use("/__delivery/address", async (request, response) => {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Content-Type", "application/json");
        const reply = (code: number, address = "") => {
          response.statusCode = code;
          response.end(JSON.stringify({ address }));
        };
        if (request.method !== "POST" || request.headers["x-residual-preview"] !== "delivery")
          return reply(403);
        if (!key) return reply(503);
        const params = new URL(request.url || "/", "http://localhost").searchParams;
        const lat = Number(params.get("lat")),
          lng = Number(params.get("lng"));
        if (
          !params.has("lat") ||
          !params.has("lng") ||
          !Number.isFinite(lat) ||
          !Number.isFinite(lng) ||
          Math.abs(lat) > 90 ||
          Math.abs(lng) > 180
        )
          return reply(400);
        try {
          const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
          url.search = new URLSearchParams({
            latlng: [lat, lng].join(","),
            language: "pt-BR",
            key,
          }).toString();
          const result = await fetch(url, { signal: AbortSignal.timeout(6500) });
          const data = await result.json();
          const address = data.results?.[0]?.formatted_address;
          if (!result.ok || data.status !== "OK" || typeof address !== "string") return reply(503);
          reply(200, address);
        } catch {
          reply(503);
        }
      });
    },
  };
}
