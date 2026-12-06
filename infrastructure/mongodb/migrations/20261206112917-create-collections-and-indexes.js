// M1: colecciones e índices de raw-backend.md §8 (plan-backend §4.4).
// Inmutable una vez fusionada: para corregirla, se escribe otra migración.

const COLLECTIONS = [
  'users',
  'account_tokens',
  'refresh_tokens',
  'login_attempts',
  'projects',
  'project_invitations',
  'tasks',
  'counters',
];

const NOT_DELETED = { deletedAt: null };

const INDEXES = {
  users: [{ key: { email: 1 }, name: 'users_email_unique', unique: true }],
  account_tokens: [
    { key: { tokenHash: 1 }, name: 'account_tokens_tokenHash_unique', unique: true },
    { key: { expiresAt: 1 }, name: 'account_tokens_expiresAt_ttl', expireAfterSeconds: 0 },
  ],
  refresh_tokens: [
    { key: { tokenHash: 1 }, name: 'refresh_tokens_tokenHash_unique', unique: true },
    { key: { familyId: 1 }, name: 'refresh_tokens_familyId' },
    { key: { expiresAt: 1 }, name: 'refresh_tokens_expiresAt_ttl', expireAfterSeconds: 0 },
  ],
  login_attempts: [
    { key: { key: 1 }, name: 'login_attempts_key_unique', unique: true },
    { key: { expiresAt: 1 }, name: 'login_attempts_expiresAt_ttl', expireAfterSeconds: 0 },
  ],
  projects: [
    { key: { key: 1 }, name: 'projects_key_unique', unique: true },
    { key: { 'members.userId': 1 }, name: 'projects_members_userId' },
  ],
  project_invitations: [
    {
      key: { projectId: 1, email: 1 },
      name: 'project_invitations_project_email_pending_unique',
      unique: true,
      partialFilterExpression: { status: 'pending' },
    },
    { key: { email: 1 }, name: 'project_invitations_email' },
    { key: { expiresAt: 1 }, name: 'project_invitations_expiresAt_ttl', expireAfterSeconds: 0 },
  ],
  tasks: [
    { key: { projectId: 1, status: 1 }, name: 'tasks_project_status', partialFilterExpression: NOT_DELETED },
    { key: { projectId: 1, assigneeId: 1 }, name: 'tasks_project_assignee', partialFilterExpression: NOT_DELETED },
    // No parcial: incluye las eliminadas, para que un `code` no se reutilice.
    { key: { projectId: 1, code: 1 }, name: 'tasks_project_code_unique', unique: true },
    {
      key: { projectId: 1, title: 'text', description: 'text' },
      name: 'tasks_text',
      partialFilterExpression: NOT_DELETED,
      default_language: 'spanish',
    },
  ],
  // counters: solo el índice implícito de `_id`.
};

module.exports = {
  /**
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async up(db, client) {
    for (const name of COLLECTIONS) {
      await db.createCollection(name);
    }
    for (const [collection, indexes] of Object.entries(INDEXES)) {
      await db.collection(collection).createIndexes(indexes);
    }
  },

  /**
   * Solo en desarrollo: borra las colecciones que crea `up`, con sus índices y datos.
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async down(db, client) {
    for (const name of [...COLLECTIONS].reverse()) {
      await db.collection(name).drop();
    }
  },
};
