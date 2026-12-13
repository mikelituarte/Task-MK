// Límite de errores global (plan-frontend F3, tarea 6). Recoge lo que falle fuera del router (los
// errores de las rutas los trata `RouteErrorBoundary`). React exige un componente de clase. Sin
// registro propio: React ya informa del error en desarrollo, y en producción no se envía a ningún
// servicio externo (coste cero).
import { Component, type ReactNode } from 'react';

import { Button } from '@/shared/ui/button';
import { ErrorState } from '@/shared/ui/ErrorState';
import { sharedTexts } from '@/shared/ui/texts';

interface AppErrorBoundaryProps {
  children: ReactNode;
  onReload?: () => void;
}

interface AppErrorBoundaryState {
  error: unknown;
  hasError: boolean;
}

export class AppErrorBoundary extends Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  override state: AppErrorBoundaryState = { error: null, hasError: false };

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    return { error, hasError: true };
  }

  override render() {
    if (!this.state.hasError) {
      return this.props.children;
    }
    const reload = this.props.onReload ?? (() => window.location.reload());
    return (
      <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-4 p-4">
        <ErrorState error={this.state.error} />
        <Button onClick={reload}>{sharedTexts.pages.reload}</Button>
      </main>
    );
  }
}
