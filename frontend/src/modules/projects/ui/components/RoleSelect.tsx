// Selector de rol (`owner` o `member`) con el `Select` de shadcn. Pasa por la solución B + C de la
// CSP de estilos (FE-F3): el bloqueo de scroll de Radix usa el sustituto de react-remove-scroll-bar.
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';

import { PROJECT_ROLES, type ProjectRole } from '../../domain';
import { projectsTexts } from '../texts';

interface RoleSelectProps {
  readonly value: ProjectRole;
  readonly onValueChange: (role: ProjectRole) => void;
  readonly id?: string;
  readonly 'aria-label'?: string;
  readonly 'aria-invalid'?: true | undefined;
  readonly disabled?: boolean;
  readonly size?: 'sm' | 'default';
}

const isRole = (value: string): value is ProjectRole => (PROJECT_ROLES as readonly string[]).includes(value);

export function RoleSelect({ value, onValueChange, disabled, size, ...triggerProps }: RoleSelectProps) {
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (isRole(next)) {
          onValueChange(next);
        }
      }}
    >
      <SelectTrigger size={size} className="min-w-36" {...triggerProps}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PROJECT_ROLES.map((role) => (
          <SelectItem key={role} value={role}>
            {projectsTexts.roles[role]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
