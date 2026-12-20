// Textos del módulo projects (plan-frontend §3.6). Los nombres y descripciones de proyectos y
// miembros nunca forman parte de estos textos: se pintan aparte, como texto.
export const projectsTexts = {
  fields: {
    key: 'Clave',
    name: 'Nombre',
    description: 'Descripción',
  },
  hints: {
    key: 'De 2 a 6 letras mayúsculas, sin acentos ni ñ. Identifica las tareas y no se puede cambiar.',
    description: 'Opcional. Hasta 2000 caracteres.',
  },
  validation: {
    keyInvalid: 'La clave debe tener de 2 a 6 letras mayúsculas (A-Z), sin acentos ni ñ.',
    nameTooShort: 'El nombre debe tener al menos 3 caracteres.',
    nameTooLong: 'El nombre no puede tener más de 100 caracteres.',
    descriptionTooLong: 'La descripción no puede tener más de 2000 caracteres.',
  },
  roles: {
    owner: 'Propietario',
    member: 'Miembro',
  },
  archivedBadge: 'Archivado',
  archivedNotice: {
    title: 'Proyecto archivado',
    description: 'Es de solo lectura: no se puede editar el proyecto ni sus tareas.',
    ownerDescription:
      'Es de solo lectura: no se puede editar el proyecto ni sus tareas. Desarchívalo para volver a editarlo.',
  },
  errors: {
    keyTaken: 'Ya existe un proyecto con esta clave. Elige otra.',
    quotaExceeded:
      'Ya perteneces al máximo de 50 proyectos (también cuentan los archivados). Abandona alguno antes de crear otro.',
    archived: 'El proyecto está archivado: no se puede modificar.',
    forbidden: 'Ya no tienes permiso para esta acción. Puede que haya cambiado tu rol en el proyecto.',
    notFound: 'El proyecto no existe o ya no tienes acceso.',
  },
  notFound: {
    title: 'Proyecto no encontrado',
    // No distingue un proyecto inexistente de uno sin acceso (SEC-015).
    description: 'No existe o no tienes acceso a él.',
    back: 'Volver a proyectos',
  },
  forbidden: {
    title: 'Sin permiso',
    description: 'Solo los propietarios del proyecto pueden ver sus ajustes.',
    back: 'Ir al resumen del proyecto',
  },
  list: {
    title: 'Proyectos',
    description: 'Los proyectos de los que eres miembro, también los archivados.',
    create: 'Nuevo proyecto',
    emptyTitle: 'Aún no tienes proyectos',
    emptyDescription: 'Crea uno o acepta una invitación para empezar.',
    caption: 'Tus proyectos',
    columns: { key: 'Clave', name: 'Nombre', role: 'Tu rol', members: 'Miembros', createdAt: 'Creado' },
  },
  create: {
    title: 'Nuevo proyecto',
    description: 'Serás su propietario. La clave no se puede cambiar después.',
    submit: 'Crear proyecto',
    submitting: 'Creando…',
    cancel: 'Cancelar',
    success: 'Proyecto creado.',
  },
  overview: {
    title: 'Resumen del proyecto',
    noDescription: 'Sin descripción.',
    members: 'Miembros',
    membersCount: (n: number) => `${n} ${n === 1 ? 'miembro' : 'miembros'}`,
    tasks: 'Ver tareas',
    settings: 'Ajustes',
    you: '(tú)',
    columns: { name: 'Nombre', email: 'Email', role: 'Rol' },
  },
  settings: {
    title: 'Ajustes del proyecto',
    back: 'Volver al resumen',
    edit: {
      title: 'Datos del proyecto',
      description: 'Nombre y descripción. La clave no se puede cambiar.',
      submit: 'Guardar cambios',
      submitting: 'Guardando…',
      success: 'Cambios guardados.',
    },
    archive: {
      title: 'Archivar',
      description:
        'Un proyecto archivado queda de solo lectura para todos sus miembros. Puedes desarchivarlo cuando quieras.',
      submit: 'Archivar proyecto',
      confirmTitle: '¿Archivar el proyecto?',
      confirmDescription: 'Nadie podrá editar el proyecto ni crear, editar o mover sus tareas hasta que se desarchive.',
      confirm: 'Archivar',
      cancel: 'Cancelar',
      success: 'Proyecto archivado.',
    },
    unarchive: {
      title: 'Desarchivar',
      description: 'El proyecto volverá a admitir cambios.',
      submit: 'Desarchivar proyecto',
      success: 'Proyecto desarchivado.',
    },
  },
  invitations: { title: 'Invitaciones' },
  provisional: 'Esta pantalla llega en una fase posterior.',
} as const;
