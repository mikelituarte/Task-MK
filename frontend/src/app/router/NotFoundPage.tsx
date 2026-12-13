// Página 404 (plan-frontend F3, tarea 6).
import { Link } from 'react-router-dom';

import { Button } from '@/shared/ui/button';
import { sharedTexts } from '@/shared/ui/texts';

export function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col items-center justify-center gap-3 p-4 text-center">
      <h1 className="text-2xl font-semibold">{sharedTexts.pages.notFoundTitle}</h1>
      <p className="text-sm text-muted-foreground">{sharedTexts.pages.notFoundDescription}</p>
      <Button asChild>
        <Link to="/">{sharedTexts.pages.goHome}</Link>
      </Button>
    </main>
  );
}
