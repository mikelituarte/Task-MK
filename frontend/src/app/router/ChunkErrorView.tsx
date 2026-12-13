// Fallo al cargar un chunk tras un despliegue (D-29): ofrece recargar. No recarga sola, así que
// no puede entrar en un bucle si la versión nueva también falla.
import { Button } from '@/shared/ui/button';
import { sharedTexts } from '@/shared/ui/texts';

interface ChunkErrorViewProps {
  onReload: () => void;
}

export function ChunkErrorView({ onReload }: ChunkErrorViewProps) {
  return (
    <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <h1 className="text-xl font-semibold">{sharedTexts.pages.chunkErrorTitle}</h1>
      <p className="text-sm text-muted-foreground">{sharedTexts.pages.chunkErrorDescription}</p>
      <Button onClick={onReload}>{sharedTexts.pages.reload}</Button>
    </div>
  );
}
