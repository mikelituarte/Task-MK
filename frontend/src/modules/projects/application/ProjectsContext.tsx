// Inyección de dependencias del módulo projects (plan-frontend §3.1): un Context entrega el
// repositorio, sustituible en tests sin mocks de módulos.
import { createContext, useContext, type ReactNode } from 'react';

import type { ProjectRepository } from '../domain';

export interface ProjectsDependencies {
  readonly repository: ProjectRepository;
}

const ProjectsContext = createContext<ProjectsDependencies | null>(null);

interface ProjectsProviderProps {
  readonly value: ProjectsDependencies;
  readonly children: ReactNode;
}

export function ProjectsProvider({ value, children }: ProjectsProviderProps) {
  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>;
}

export function useProjectsDependencies(): ProjectsDependencies {
  const value = useContext(ProjectsContext);
  if (value === null) {
    throw new Error('Los hooks de projects necesitan ProjectsProvider');
  }
  return value;
}
