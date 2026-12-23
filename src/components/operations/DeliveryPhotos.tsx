import { locateDelivery, deliveryMap } from "@/lib/delivery-proof";
import { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/use-auth";
import { table } from "@/lib/company";
import { warehousePhoto as preparePhotoDataUrl } from "@/lib/scan-files";

type Receipt = {
  id: string;
  captured_at: string;
  latitude: number;
  longitude: number;
  accuracy_m: number;
};
type Upload = Receipt & { photo: string; located_at: string } & Partial<
    Record<"proposal_id" | "operation_id", string>
  >;

export type CapturedPhoto = {
  id: string;
  captured_at: string;
  located_at: string;
  latitude: number;
  longitude: number;
  accuracy_m: number;
  photo: string;
};

// Tira a foto com a localização do momento; quem chama decide onde guardar.
export async function captureDeliveryPhoto(file: File): Promise<CapturedPhoto> {
  const at = Date.now();
  const [position, photo] = await Promise.all([locateDelivery(), preparePhotoDataUrl(file)]);
  if (Math.abs(position.timestamp - at) > 60000)
    throw new Error("A localização não é recente. Tire a foto novamente.");
  const { latitude, longitude, accuracy } = position.coords;
  return {
    id: crypto.randomUUID(),
    captured_at: new Date(at).toISOString(),
    located_at: new Date(position.timestamp).toISOString(),
    latitude,
    longitude,
    accuracy_m: accuracy,
    photo,
  };
}

// Envia as fotos tiradas antes de a operação existir; repetir não duplica.
export async function saveOperationPhotos(operationId: string, photos: CapturedPhoto[]) {
  for (const photo of photos) {
    const { error } = await table("standalone_operation_photos").insert({
      ...photo,
      operation_id: operationId,
    });
    if (error && error.code !== "23505")
      throw new Error(
        "A entrega foi registrada, mas a foto não foi enviada. Tente concluir de novo.",
      );
  }
}

// Fotos da ficha de entrega enquanto a operação ainda não foi criada.
export function DraftDeliveryPhotos({
  photos,
  onChange,
}: {
  photos: CapturedPhoto[];
  onChange: (photos: CapturedPhoto[]) => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  async function capture(file: File) {
    setStatus("Obtendo a localização da entrega…");
    setError("");
    try {
      onChange([...photos, await captureDeliveryPhoto(file)]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível registrar a foto.");
    } finally {
      setStatus("");
    }
  }
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        Foto da entrega
      </h3>
      <p className="text-sm text-muted-foreground">
        Permita a localização ao tirar a foto. Ela é enviada quando você concluir a entrega.
      </p>
      <input
        ref={camera}
        className="hidden"
        aria-label="Foto da entrega"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void capture(file);
        }}
      />
      <Button
        type="button"
        variant="outline"
        className="h-12 w-full sm:h-10 sm:w-auto"
        disabled={!!status}
        onClick={() => camera.current?.click()}
      >
        <Camera className="h-4 w-4" />
        Tirar foto da entrega
      </Button>
      {status && (
        <p role="status" className="text-sm">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {photos.length > 0 && (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {photos.map((p) => (
            <li key={p.id} className="relative">
              <img
                src={p.photo}
                alt="Foto da entrega"
                className="aspect-square w-full rounded-lg object-cover"
              />
              <button
                type="button"
                className="absolute right-1 top-1 rounded-full bg-background/90 px-2 text-xs shadow"
                aria-label="Remover foto"
                onClick={() => onChange(photos.filter((x) => x.id !== p.id))}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Fotos das fichas antigas ficam presas à proposta; as das operações, à operação.
export function DeliveryPhotos({
  proposalId,
  operationId,
}: {
  proposalId?: string;
  operationId?: string;
}) {
  const tableName = operationId ? "standalone_operation_photos" : "operational_delivery_photos";
  const column = operationId ? "operation_id" : "proposal_id";
  const ownerId = (operationId ?? proposalId)!;
  return <PhotoSection tableName={tableName} column={column} ownerId={ownerId} />;
}

function PhotoSection({
  tableName,
  column,
  ownerId: proposalId,
}: {
  tableName: string;
  column: "operation_id" | "proposal_id";
  ownerId: string;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const camera = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Upload | null>(null);
  const [selected, setSelected] = useState<Receipt | null>(null);
  const key = ["delivery-photos", user?.id, tableName, proposalId];
  const photos = useQuery({
    queryKey: key,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await table(tableName)
        .select("id,captured_at,latitude,longitude,accuracy_m")
        .eq(column, proposalId)
        .order("captured_at", { ascending: false });
      if (error) throw error;
      return data as Receipt[];
    },
  });
  const image = useQuery({
    queryKey: ["delivery-photo", user?.id, tableName, proposalId, selected?.id],
    enabled: !!selected,
    gcTime: 0,
    queryFn: async () => {
      const { data, error } = await table(tableName)
        .select("photo")
        .eq(column, proposalId)
        .eq("id", selected!.id)
        .single();
      if (error) throw error;
      return data.photo as string;
    },
  });
  async function upload(row: Upload) {
    setStatus("Salvando comprovante…");
    setError("");
    try {
      const { error } = await table(tableName).insert(row);
      if (error && error.code !== "23505") throw error;
      setPending(null);
      await qc.invalidateQueries({ queryKey: key });
    } catch {
      setPending(row);
      setError(
        "Envio não confirmado. Mantenha a ficha aberta e tente novamente para enviar a mesma foto e localização.",
      );
    } finally {
      setStatus("");
    }
  }
  async function capture(file: File) {
    setStatus("Obtendo a localização da entrega…");
    setError("");
    try {
      await upload({ ...(await captureDeliveryPhoto(file)), [column]: proposalId });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível registrar a foto.");
      setStatus("");
    }
  }
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Comprovante de entrega</h2>
      <p className="text-sm text-muted-foreground">
        Ao tirar a foto, permita o uso da localização para registrar o ponto da entrega.
      </p>
      <input
        ref={camera}
        className="hidden"
        aria-label="Foto da entrega"
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (file) void capture(file);
        }}
      />
      <Button
        type="button"
        disabled={!!status || !!pending}
        onClick={() => camera.current?.click()}
      >
        <Camera className="h-4 w-4" />
        Tirar foto da entrega
      </Button>
      {status && <p role="status">{status}</p>}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {pending && (
        <Button
          type="button"
          variant="outline"
          disabled={!!status}
          onClick={() => void upload(pending)}
        >
          Tentar envio novamente
        </Button>
      )}
      {photos.isError && (
        <p role="alert">
          Não foi possível carregar os comprovantes.{" "}
          <Button variant="ghost" onClick={() => photos.refetch()}>
            Tentar novamente
          </Button>
        </p>
      )}
      {!!photos.data?.length && (
        <ul className="divide-y">
          {photos.data.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="text-sm font-medium">
                  {new Date(r.captured_at).toLocaleString("pt-BR")}
                </p>
                <p className="text-xs text-muted-foreground">
                  Precisão estimada de {Math.round(r.accuracy_m)} m
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setSelected(r)}>
                  Ver foto
                </Button>
                <Button asChild variant="outline" size="sm">
                  <a
                    href={deliveryMap(r.latitude, r.longitude)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Google Maps
                  </a>
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
      >
        <DialogContent>
          <DialogTitle>Foto da entrega</DialogTitle>
          {image.isError ? (
            <p role="alert">Não foi possível abrir a foto.</p>
          ) : image.data ? (
            <img
              className="max-h-[70dvh] w-full object-contain"
              src={image.data}
              alt="Entrega registrada"
            />
          ) : (
            <p>Carregando foto…</p>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
