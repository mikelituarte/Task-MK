// Vista tabla o Kanban (`taskViewStore`, persistido; no va en la URL, D-02). Al pasar al Kanban se
// quita `page` de la URL: el Kanban no la usa.
import { KanbanIcon, TableIcon } from 'lucide-react';

import { Button } from '@/shared/ui/button';

import { TASK_VIEWS, useTaskViewStore, type TaskView } from '../../application';
import { tasksTexts } from '../texts';

const texts = tasksTexts.view;
const icons = { table: TableIcon, kanban: KanbanIcon } as const;

export function ViewToggle({ onChange }: { readonly onChange?: (view: TaskView) => void }) {
  const view = useTaskViewStore((state) => state.view);
  const setView = useTaskViewStore((state) => state.setView);

  return (
    <div role="group" aria-label={texts.label} className="inline-flex rounded-md border p-0.5">
      {TASK_VIEWS.map((option) => {
        const Icon = icons[option];
        return (
          <Button
            key={option}
            variant={view === option ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={view === option}
            onClick={() => {
              setView(option);
              onChange?.(option);
            }}
          >
            <Icon aria-hidden="true" />
            {texts[option]}
          </Button>
        );
      })}
    </div>
  );
}
