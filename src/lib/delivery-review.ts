import type { DeliveryPhoto } from "./delivery-proof";
export type DeliveryPlan = {
  cep: string;
  street: string;
  number: string;
  city: string;
  uf: string;
  district: string;
  complement: string;
  date: string;
  time: string;
  equipment: string;
};
export function deliveryAddress(p: DeliveryPlan) {
  return [p.street, p.number, p.complement, p.district, p.city + "/" + p.uf, "CEP " + p.cep]
    .filter(Boolean)
    .join(", ");
}
export type DeliveryReview = {
  closed: boolean;
  plan?: DeliveryPlan;
  photo?: DeliveryPhoto;
  received?: { name: string; signature: string; at: string };
  version: number;
};
export const emptyReview: DeliveryReview = { closed: false, version: 0 };

async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open("residual-operacional-demonstracao", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("deliveries");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export async function readDelivery(id: string, initial?: DeliveryReview): Promise<DeliveryReview> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("deliveries", initial ? "readwrite" : "readonly");
    const store = tx.objectStore("deliveries");
    const r = store.get(id);
    r.onsuccess = () => {
      if (!r.result && initial) store.add(initial, id);
    };
    tx.oncomplete = () => {
      db.close();
      resolve(r.result || initial || emptyReview);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}
export async function saveDelivery(
  id: string,
  previous: DeliveryReview,
  changes: Partial<DeliveryReview>,
) {
  const db = await database();
  return new Promise<DeliveryReview>((resolve, reject) => {
    const tx = db.transaction("deliveries", "readwrite"),
      store = tx.objectStore("deliveries"),
      r = store.get(id);
    const next = { ...previous, ...changes, version: previous.version + 1 };
    let stale = false;
    r.onsuccess = () => {
      if ((r.result?.version || 0) !== previous.version || r.result?.received) {
        stale = true;
        tx.abort();
        return;
      }
      store.put(next, id);
    };
    tx.oncomplete = () => {
      db.close();
      resolve(next);
    };
    tx.onabort = () => {
      db.close();
      reject(
        new Error(
          stale
            ? "A ficha foi atualizada. Reabra para conferir."
            : "Não foi possível salvar a ficha neste navegador.",
        ),
      );
    };
  });
}
