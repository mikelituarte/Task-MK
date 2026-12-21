// Vista del listado de tareas: tabla o Kanban (plan-frontend §3.5, D-02). Persistida con `persist`
// de Zustand. Es una preferencia del dispositivo, como el tema: no se resetea al terminar la sesión
// y no guarda filtros (van en la URL) ni datos de tareas.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export const TASK_VIEW_STORAGE_KEY = 'taskmk:task-view';
export const TASK_VIEWS = ['table', 'kanban'] as const;

export type TaskView = (typeof TASK_VIEWS)[number];

interface TaskViewState {
  view: TaskView;
  setView: (view: TaskView) => void;
}

export function isTaskView(value: unknown): value is TaskView {
  return typeof value === 'string' && (TASK_VIEWS as readonly string[]).includes(value);
}

export const useTaskViewStore = create<TaskViewState>()(
  persist(
    (set) => ({
      view: 'table',
      setView: (view) => set({ view }),
    }),
    {
      name: TASK_VIEW_STORAGE_KEY,
      version: 1,
      partialize: (state) => ({ view: state.view }),
      // Un valor manipulado o de otra versión no rompe la página: se vuelve a la tabla.
      merge: (persisted, current) => {
        const view = (persisted as { view?: unknown } | undefined)?.view;
        return { ...current, view: isTaskView(view) ? view : current.view };
      },
    },
  ),
);
