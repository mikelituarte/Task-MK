// Enlace con token no válido, caducado, usado o perdido al recargar (D-38, D-01).
import { Link } from 'react-router-dom';

import { Button } from '@/shared/ui/button';

import { authTexts } from '../texts';

export function InvalidLink() {
  return (
    <div role="alert" className="flex flex-col gap-4 rounded-lg border p-6">
      <p className="font-medium">{authTexts.invalidLink.title}</p>
      <p className="text-sm text-muted-foreground">{authTexts.invalidLink.description}</p>
      <Button asChild variant="outline">
        <Link to="/login">{authTexts.invalidLink.goToLogin}</Link>
      </Button>
    </div>
  );
}
