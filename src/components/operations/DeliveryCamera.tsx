import { useEffect, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

export function DeliveryCamera({
  disabled,
  hasPhoto,
  onCapture,
}: {
  disabled: boolean;
  hasPhoto: boolean;
  onCapture: (file: File | Promise<File>) => void;
}) {
  const [open, setOpen] = useState(false),
    [ready, setReady] = useState(false),
    [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    let closed = false,
      stream: MediaStream | undefined;
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (closed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (video.current) {
          video.current.srcObject = stream;
          await video.current.play();
        }
      } catch {
        if (!closed)
          setError(
            "Não foi possível abrir a câmera nesta tela. Confira a permissão ou use a câmera do aparelho.",
          );
      }
    }
    void start();
    return () => {
      closed = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [open]);
  function take() {
    const v = video.current;
    if (!v?.videoWidth || !v.videoHeight) return;
    const scale = Math.min(1, 1800 / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      setError("Não foi possível registrar a imagem.");
      return;
    }
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    onCapture(
      new Promise<File>((resolve, reject) =>
        canvas.toBlob(
          (blob) =>
            blob
              ? resolve(new File([blob], "entrega.jpg", { type: "image/jpeg" }))
              : reject(new Error("Falha ao capturar a imagem.")),
          "image/jpeg",
          0.86,
        ),
      ),
    );
    setOpen(false);
  }
  return (
    <>
      <input
        ref={input}
        aria-label="Foto do equipamento"
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onCapture(f);
        }}
      />
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => {
          if (!navigator.mediaDevices?.getUserMedia) {
            input.current?.click();
            return;
          }
          setReady(false);
          setError("");
          setOpen(true);
        }}
      >
        <Camera size={16} />
        {hasPhoto ? "Tirar outra foto" : "Tirar foto da entrega"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogTitle>Câmera da entrega</DialogTitle>
          <DialogDescription>
            Enquadre o equipamento. Ao fotografar, o sistema solicita a localização.
          </DialogDescription>
          {open && (
            <video
              ref={video}
              playsInline
              muted
              autoPlay
              className="max-h-[50dvh] w-full rounded-lg bg-black"
              onLoadedData={() => setReady(true)}
            />
          )}
          {error && <p role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!ready} onClick={take}>
              <Camera size={16} />
              Fotografar
            </Button>
            <Button
              variant="outline"
              onClick={() => {
                setOpen(false);
                input.current?.click();
              }}
            >
              Usar câmera ou arquivo do aparelho
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
