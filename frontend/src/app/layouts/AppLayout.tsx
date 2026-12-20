// Layout de las rutas protegidas (plan-frontend F3, tarea 4): navegación, selector de tema, logout y
// contenido. Junto a «Invitaciones», el número de invitaciones pendientes (F6, tarea 6): `meta.total`
// de `GET /invitations`, sin tiempo real. Con 0, o si la consulta falla, no se pinta.
import { LogOutIcon } from 'lucide-react';
import { Suspense } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';

import { useLogout } from '@/modules/auth';
import { usePendingInvitationsCount } from '@/modules/projects';
import { cn } from '@/shared/lib';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { LoadingState } from '@/shared/ui/LoadingState';
import { sharedTexts } from '@/shared/ui/texts';
import { ThemeToggle } from '@/shared/ui/theme/ThemeToggle';

const NAV_ITEMS = [
  { to: '/projects', label: sharedTexts.navigation.projects },
  { to: '/invitations', label: sharedTexts.navigation.invitations, pending: true },
  { to: '/account', label: sharedTexts.navigation.account },
] as const;

// Con invitaciones pendientes, el enlace se anuncia con el texto completo; el número del distintivo
// es solo visual.
function navLabel(item: (typeof NAV_ITEMS)[number], pending: number | undefined): string | undefined {
  return 'pending' in item && pending !== undefined && pending > 0
    ? `${item.label}, ${sharedTexts.navigation.pendingInvitations(pending)}`
    : undefined;
}

function LogoutButton() {
  const logout = useLogout();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={sharedTexts.navigation.logout}
      title={sharedTexts.navigation.logout}
      disabled={logout.isPending}
      onClick={() => logout.mutate()}
    >
      <LogOutIcon aria-hidden="true" />
    </Button>
  );
}

export function AppLayout() {
  const pending = usePendingInvitationsCount();
  return (
    <div className="flex min-h-svh flex-col">
      <header className="border-b">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
          <Link to="/projects" className="font-semibold">
            {sharedTexts.appName}
          </Link>
          <nav aria-label={sharedTexts.navigation.main} className="flex flex-1 flex-wrap items-center gap-1">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                aria-label={navLabel(item, pending)}
                className={({ isActive }) =>
                  cn(
                    'rounded-md px-3 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground',
                    isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
                  )
                }
              >
                {item.label}
                {navLabel(item, pending) === undefined ? null : (
                  <Badge aria-hidden="true" className="ml-2 tabular-nums">
                    {pending}
                  </Badge>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <LogoutButton />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <Suspense fallback={<LoadingState />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  );
}
