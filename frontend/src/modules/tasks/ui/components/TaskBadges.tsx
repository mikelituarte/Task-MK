// Distintivos de estado, prioridad y tipo. Solo texto: el color no es la única pista (WCAG 1.4.1).
import { Badge } from '@/shared/ui/badge';

import type { TaskPriority, TaskStatus, TaskType } from '../../domain';
import { tasksTexts } from '../texts';

export function StatusBadge({ status }: { readonly status: TaskStatus }) {
  return <Badge variant={status === 'done' ? 'default' : 'secondary'}>{tasksTexts.status[status]}</Badge>;
}

export function PriorityBadge({ priority }: { readonly priority: TaskPriority }) {
  return <Badge variant={priority === 'critical' ? 'destructive' : 'outline'}>{tasksTexts.priority[priority]}</Badge>;
}

export function TypeBadge({ type }: { readonly type: TaskType }) {
  return <Badge variant="outline">{tasksTexts.type[type]}</Badge>;
}
