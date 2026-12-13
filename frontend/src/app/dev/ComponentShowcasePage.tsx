// Página de componentes (`/dev/ui`), solo en desarrollo: sirve para la comprobación visual de
// los componentes de shadcn y los genéricos en los dos temas (plan-frontend F3). El router solo la
// registra si `import.meta.env.DEV`, así que no llega al build de producción (lo comprueba
// `test/build/cspStyles.test.ts`).
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { AppError } from '@/shared/domain';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/shared/ui/alert-dialog';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/shared/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/shared/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { EmptyState } from '@/shared/ui/EmptyState';
import { ErrorState } from '@/shared/ui/ErrorState';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { LoadingState } from '@/shared/ui/LoadingState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { Pagination } from '@/shared/ui/Pagination';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/shared/ui/sheet';
import { Skeleton } from '@/shared/ui/skeleton';
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table';
import { Textarea } from '@/shared/ui/textarea';
import { ThemeToggle } from '@/shared/ui/theme/ThemeToggle';

import { devTexts } from './texts';

const BUTTON_VARIANTS = ['default', 'secondary', 'outline', 'ghost', 'destructive', 'link'] as const;
const BUTTON_SIZES = ['xs', 'sm', 'default', 'lg'] as const;
const BADGE_VARIANTS = ['default', 'secondary', 'outline', 'destructive'] as const;
const SAMPLE_ERROR = new AppError({
  kind: 'server',
  message: devTexts.sample.errorMessage,
  requestId: 'req-ejemplo-123',
});

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function ComponentShowcasePage() {
  const [page, setPage] = useState(1);
  const { sample, sections } = devTexts;

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-10 px-4 py-8">
      <PageHeader title={devTexts.title} description={devTexts.description} actions={<ThemeToggle />} />

      <Section title={sections.buttons}>
        {BUTTON_SIZES.map((size) => (
          <div key={size} className="flex flex-wrap items-center gap-2">
            {BUTTON_VARIANTS.map((variant) => (
              <Button key={variant} variant={variant} size={size}>
                {`${variant} · ${size}`}
              </Button>
            ))}
          </div>
        ))}
        <div className="flex gap-2">
          <Button disabled>disabled</Button>
          <Button variant="outline" disabled>
            outline · disabled
          </Button>
        </div>
      </Section>

      <Section title={sections.badges}>
        <div className="flex flex-wrap gap-2">
          {BADGE_VARIANTS.map((variant) => (
            <Badge key={variant} variant={variant}>
              {variant}
            </Badge>
          ))}
        </div>
      </Section>

      <Section title={sections.form}>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="dev-title">{sample.label}</Label>
            <Input id="dev-title" placeholder={sample.placeholder} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="dev-invalid">{`${sample.label} (aria-invalid)`}</Label>
            <Input id="dev-invalid" aria-invalid defaultValue="x" />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="dev-status">{sample.statusLabel}</Label>
            <Select defaultValue="todo">
              <SelectTrigger id="dev-status" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(sample.statuses).map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Label htmlFor="dev-description">{sample.description}</Label>
            <Textarea id="dev-description" />
          </div>
        </div>
      </Section>

      <Section title={sections.overlays}>
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">{sample.openDialog}</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>{sample.dialogTitle}</DialogTitle>
                <DialogDescription>{sample.dialogDescription}</DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline">{sample.openSheet}</Button>
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>{sample.sheetTitle}</SheetTitle>
                <SheetDescription>{sample.sheetDescription}</SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="destructive">{sample.openAlert}</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{sample.alertTitle}</AlertDialogTitle>
                <AlertDialogDescription>{sample.alertDescription}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{sample.cancel}</AlertDialogCancel>
                <AlertDialogAction>{sample.confirm}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">{sample.openMenu}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              {sample.menuItems.map((item) => (
                <DropdownMenuItem key={item}>{item}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        <Card className="max-w-sm">
          <CardHeader>
            <CardTitle>{sample.cardTitle}</CardTitle>
            <CardDescription>{sample.cardDescription}</CardDescription>
          </CardHeader>
          <CardContent>{sample.cardContent}</CardContent>
          <CardFooter>
            <Button size="sm">{sample.confirm}</Button>
          </CardFooter>
        </Card>
      </Section>

      <Section title={sections.table}>
        <Table>
          <TableCaption>{sample.tableCaption}</TableCaption>
          <TableHeader>
            <TableRow>
              {sample.tableHeaders.map((header) => (
                <TableHead key={header}>{header}</TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {sample.tableRows.map((row) => (
              <TableRow key={row[0]}>
                {row.map((cell) => (
                  <TableCell key={cell}>{cell}</TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>

      <Section title={sections.toasts}>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => toast.success(sample.toastSuccess)}>
            success
          </Button>
          <Button variant="outline" onClick={() => toast.error(sample.toastError)}>
            error
          </Button>
          <Button variant="outline" onClick={() => toast.info(sample.toastInfo)}>
            info
          </Button>
          <Button variant="outline" onClick={() => toast.warning(sample.toastWarning)}>
            warning
          </Button>
        </div>
      </Section>

      <Section title={sections.states}>
        <EmptyState description={sample.emptyDescription} action={<Button size="sm">{sample.confirm}</Button>} />
        <ErrorState error={SAMPLE_ERROR} onRetry={() => undefined} />
        <LoadingState />
        <Skeleton className="h-24 w-full" />
        <Pagination page={page} pageSize={10} total={45} onPageChange={setPage} />
      </Section>
    </main>
  );
}
