// Inyección de dependencias del módulo tasks (plan-frontend §3.1): un Context entrega el
// repositorio, sustituible en tests sin mocks de módulos.
import { createContext, useContext, type ReactNode } from 'react';

import type { TaskRepository } from '../domain';

export interface TasksDependencies {
  readonly repository: TaskRepository;
}

const TasksContext = createContext<TasksDependencies | null>(null);

interface TasksProviderProps {
  readonly value: TasksDependencies;
  readonly children: ReactNode;
}

export function TasksProvider({ value, children }: TasksProviderProps) {
  return <TasksContext.Provider value={value}>{children}</TasksContext.Provider>;
}

export function useTasksDependencies(): TasksDependencies {
  const value = useContext(TasksContext);
  if (value === null) {
    throw new Error('Los hooks de tasks necesitan TasksProvider');
  }
  return value;
}
