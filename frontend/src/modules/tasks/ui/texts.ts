// Textos del módulo tasks (plan-frontend §3.6). Los títulos, descripciones y nombres de tareas y
// miembros nunca forman parte de estos textos: se pintan aparte, como texto. Solo las etiquetas
// accesibles (`aria-label`) los incluyen, y React las escribe como atributo, sin interpretarlas.
import type { TaskPriority, TaskSort, TaskStatus, TaskType } from '../domain';

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('es-ES')} ${n === 1 ? one : many}`;

export const tasksTexts = {
  status: {
    todo: 'Por hacer',
    in_progress: 'En curso',
    in_review: 'En revisión',
    done: 'Hecha',
    blocked: 'Bloqueada',
  } satisfies Record<TaskStatus, string>,
  priority: {
    low: 'Baja',
    medium: 'Media',
    high: 'Alta',
    critical: 'Crítica',
  } satisfies Record<TaskPriority, string>,
  type: {
    feature: 'Funcionalidad',
    bug: 'Error',
    chore: 'Mantenimiento',
    spike: 'Investigación',
  } satisfies Record<TaskType, string>,
  sort: {
    '-createdAt': 'Más recientes',
    createdAt: 'Más antiguas',
    '-updatedAt': 'Editadas recientemente',
    updatedAt: 'Editadas hace más tiempo',
    dueDate: 'Vencimiento más próximo',
    '-dueDate': 'Vencimiento más lejano',
    '-priority': 'Prioridad más alta',
    priority: 'Prioridad más baja',
    status: 'Estado: por hacer primero',
    '-status': 'Estado: bloqueadas primero',
  } satisfies Record<TaskSort, string>,
  // Asignado o autor que ya no es miembro del proyecto (D-19).
  formerMember: 'Antiguo miembro',
  unassigned: 'Sin asignar',
  noDueDate: 'Sin fecha',
  noEstimate: 'Sin estimación',
  noDescription: 'Sin descripción.',

  list: {
    title: 'Tareas',
    description: (projectName: string) => `Tareas del proyecto ${projectName}.`,
    create: 'Nueva tarea',
    caption: 'Tareas del proyecto',
    emptyTitle: 'Aún no hay tareas',
    emptyDescription: 'Crea la primera tarea del proyecto.',
    emptyArchivedDescription: 'El proyecto está archivado y no tiene tareas.',
    noMatchesTitle: 'Ninguna tarea coincide con los filtros',
    noMatchesDescription: 'Cambia o quita algún filtro.',
    columns: {
      code: 'Código',
      title: 'Título',
      status: 'Estado',
      priority: 'Prioridad',
      type: 'Tipo',
      assignee: 'Asignado',
      dueDate: 'Vencimiento',
    },
    total: (n: number) => plural(n, 'tarea', 'tareas'),
    pageSize: 'Tareas por página',
  },
  view: {
    label: 'Vista',
    table: 'Tabla',
    kanban: 'Kanban',
  },
  filters: {
    label: 'Filtros',
    search: 'Buscar',
    searchPlaceholder: 'Buscar en título y descripción',
    searchHint: 'Hasta 100 caracteres. Basta con que coincida una palabra.',
    status: 'Estado',
    priority: 'Prioridad',
    type: 'Tipo',
    assignee: 'Asignado',
    sort: 'Ordenar por',
    all: 'Todos',
    clear: 'Quitar filtros',
  },
  board: {
    label: 'Tablero Kanban',
    column: (status: string, total: number) => `${status} (${total.toLocaleString('es-ES')})`,
    empty: 'Sin tareas.',
    loadMore: 'Cargar más',
    loadMoreIn: (status: string) => `Cargar más tareas en ${status}`,
    loadingMore: 'Cargando…',
  },
  statusMenu: {
    // Nombre accesible estable del botón: código y estado actual (F8, `critical-flow`).
    trigger: (code: string, status: string) => `Cambiar estado de ${code}, ahora ${status}`,
    label: 'Cambiar estado',
    current: '(actual)',
  },
  fields: {
    title: 'Título',
    description: 'Descripción',
    priority: 'Prioridad',
    type: 'Tipo',
    assignee: 'Asignado',
    dueDate: 'Fecha de vencimiento',
    estimate: 'Estimación',
    status: 'Estado',
    reporter: 'Autor',
    createdAt: 'Creada',
    updatedAt: 'Última edición',
  },
  hints: {
    title: 'De 3 a 200 caracteres.',
    // Aviso de SEC-051.
    description:
      'Opcional. Hasta 10 000 caracteres, como texto plano. No pegues contraseñas, tokens ni otras credenciales: cualquier miembro del proyecto puede leerla.',
    dueDate: 'Opcional. Del 1/1/2000 al 31/12/2099.',
    estimate: 'Opcional. Un número entero de 0 a 1 000 000.',
  },
  validation: {
    titleTooShort: 'El título debe tener al menos 3 caracteres.',
    titleTooLong: 'El título no puede tener más de 200 caracteres.',
    descriptionTooLong: 'La descripción no puede tener más de 10 000 caracteres.',
    dueDateInvalid: 'Elige una fecha real entre el 1/1/2000 y el 31/12/2099.',
    estimateInvalid: 'La estimación debe ser un número entero de 0 a 1 000 000.',
  },
  create: {
    title: 'Nueva tarea',
    description: 'Se crea en «Por hacer». Podrás cambiar el estado después.',
    submit: 'Crear tarea',
    submitting: 'Creando…',
    cancel: 'Cancelar',
    success: (code: string) => `Tarea ${code} creada.`,
  },
  detail: {
    loading: 'Cargando tarea',
    close: 'Cerrar',
    edit: 'Editar',
    delete: 'Eliminar',
    editTitle: (code: string) => `Editar ${code}`,
    save: 'Guardar cambios',
    saving: 'Guardando…',
    cancel: 'Cancelar',
    saved: 'Cambios guardados.',
  },
  projectNotFound: {
    title: 'Proyecto no encontrado',
    // No distingue un proyecto inexistente de uno sin acceso (SEC-015).
    description: 'No existe o no tienes acceso a él.',
    back: 'Volver a proyectos',
  },
  archivedNotice: {
    title: 'Proyecto archivado',
    description: 'Es de solo lectura: no se pueden crear, editar, eliminar ni cambiar de estado sus tareas.',
    ownerDescription:
      'Es de solo lectura: no se pueden crear, editar, eliminar ni cambiar de estado sus tareas. Desarchívalo en los ajustes para volver a editarlas.',
  },
  notFound: {
    title: 'Tarea no encontrada',
    // No distingue una tarea inexistente, eliminada o de otro proyecto (SEC-015).
    description: 'No existe o no tienes acceso a ella.',
    back: 'Volver a las tareas',
  },
  deleteConfirm: {
    title: (code: string) => `¿Eliminar ${code}?`,
    description: 'La tarea desaparecerá del proyecto. No se puede deshacer desde la aplicación.',
    confirm: 'Eliminar',
    cancel: 'Cancelar',
    success: 'Tarea eliminada.',
  },
  errors: {
    archived: 'El proyecto está archivado: no se pueden crear, editar, eliminar ni cambiar de estado sus tareas.',
    quotaExceeded:
      'El proyecto ha llegado al máximo de 10 000 tareas. También cuentan las eliminadas en los últimos 90 días.',
    assigneeNotMember: 'Esa persona ya no es miembro del proyecto. Elige a otra o deja la tarea sin asignar.',
    forbidden: 'No tienes permiso para esta acción. Puede que haya cambiado tu rol en el proyecto.',
    taskNotFound: 'La tarea no existe o ya no tienes acceso.',
    projectNotFound: 'El proyecto no existe o ya no tienes acceso.',
  },
} as const;
