// `:projectId` de la ruta. El adaptador responde «no encontrado» a un ID mal formado sin llamar a la
// API (SEC-015).
import { useParams } from 'react-router-dom';

export function useProjectIdParam(): string {
  return useParams()['projectId'] ?? '';
}
