import { warehousePhoto } from "./scan-files";

export function locateDelivery() {
  return new Promise<GeolocationPosition>((resolve, reject) => {
    if (!navigator.geolocation || !window.isSecureContext) {
      reject(
        new Error(
          "Para registrar o local, abra a ficha em HTTPS no celular ou em localhost no computador.",
        ),
      );
      return;
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      (e) =>
        reject(
          new Error(
            e.code === 1
              ? "A localização foi bloqueada. Permita o acesso nas configurações do navegador e tire a foto novamente."
              : "O aparelho não conseguiu obter a localização. Confira o GPS e tire a foto novamente.",
          ),
        ),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
  });
}

export const deliveryMap = (lat: number, lng: number) =>
  "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([lat, lng].join(","));

export type DeliveryPhoto = {
  image: string;
  capturedAt: string;
  locatedAt: string;
  lat: number;
  lng: number;
  accuracy: number;
  address: string;
  addressSource: "google" | "manual" | null;
};

export async function captureDeliveryPhoto(file: File | Promise<File>): Promise<DeliveryPhoto> {
  const at = Date.now();
  const [position, image] = await Promise.all([
    locateDelivery(),
    Promise.resolve(file).then(warehousePhoto),
  ]);
  if (Math.abs(position.timestamp - at) > 60000)
    throw new Error("O ponto recebido está desatualizado. Tire outra foto.");
  const { latitude: lat, longitude: lng, accuracy } = position.coords;
  let address = "";
  try {
    const response = await fetch(
      "/__delivery/address?" + new URLSearchParams({ lat: String(lat), lng: String(lng) }),
      {
        method: "POST",
        headers: { "x-residual-preview": "delivery" },
        signal: AbortSignal.timeout(9000),
      },
    );
    if (response.ok) address = (await response.json()).address || "";
  } catch {
    /* O GPS e a imagem continuam disponíveis para conferência. */
  }
  return {
    image,
    capturedAt: new Date(at).toISOString(),
    locatedAt: new Date(position.timestamp).toISOString(),
    lat,
    lng,
    accuracy,
    address,
    addressSource: address ? "google" : null,
  };
}
