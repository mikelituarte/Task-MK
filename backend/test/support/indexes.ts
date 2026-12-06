import type { Db } from 'mongodb';

/** Las ocho colecciones que crea M1 (plan-backend §4.2). */
export const COLLECTIONS = [
  'users',
  'account_tokens',
  'refresh_tokens',
  'login_attempts',
  'projects',
  'project_invitations',
  'tasks',
  'counters',
] as const;

export type CollectionName = (typeof COLLECTIONS)[number];

export interface IndexDescription {
  name: string;
  key: Record<string, unknown>;
  unique?: boolean;
  expireAfterSeconds?: number;
  partialFilterExpression?: Record<string, unknown>;
  default_language?: string;
  weights?: Record<string, number>;
}

const NOT_DELETED = { deletedAt: null };

/** Tabla de índices de plan-backend §4.4, tal como la devuelve `listIndexes`. */
export const EXPECTED_INDEXES: Readonly<Record<CollectionName, readonly IndexDescription[]>> = {
  users: [{ name: 'users_email_unique', key: { email: 1 }, unique: true }],
  account_tokens: [
    { name: 'account_tokens_expiresAt_ttl', key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    { name: 'account_tokens_tokenHash_unique', key: { tokenHash: 1 }, unique: true },
  ],
  refresh_tokens: [
    { name: 'refresh_tokens_expiresAt_ttl', key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    { name: 'refresh_tokens_familyId', key: { familyId: 1 } },
    { name: 'refresh_tokens_tokenHash_unique', key: { tokenHash: 1 }, unique: true },
    { name: 'refresh_tokens_userId', key: { userId: 1 } },
  ],
  login_attempts: [
    { name: 'login_attempts_expiresAt_ttl', key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    { name: 'login_attempts_key_unique', key: { key: 1 }, unique: true },
  ],
  projects: [
    { name: 'projects_key_unique', key: { key: 1 }, unique: true },
    { name: 'projects_members_userId', key: { 'members.userId': 1 } },
  ],
  project_invitations: [
    { name: 'project_invitations_email', key: { email: 1 } },
    { name: 'project_invitations_expiresAt_ttl', key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    {
      name: 'project_invitations_project_email_pending_unique',
      key: { projectId: 1, email: 1 },
      unique: true,
      partialFilterExpression: { status: 'pending' },
    },
  ],
  tasks: [
    {
      name: 'tasks_deletedAt_ttl',
      key: { deletedAt: 1 },
      expireAfterSeconds: 7_776_000,
      partialFilterExpression: { deletedAt: { $type: 'date' } },
    },
    { name: 'tasks_project_assignee', key: { projectId: 1, assigneeId: 1 }, partialFilterExpression: NOT_DELETED },
    { name: 'tasks_project_code_unique', key: { projectId: 1, code: 1 }, unique: true },
    { name: 'tasks_project_status', key: { projectId: 1, status: 1 }, partialFilterExpression: NOT_DELETED },
    {
      name: 'tasks_text',
      key: { projectId: 1, _fts: 'text', _ftsx: 1 },
      partialFilterExpression: NOT_DELETED,
      default_language: 'spanish',
      weights: { title: 1, description: 1 },
    },
  ],
  counters: [],
};

const OPTIONS = ['unique', 'expireAfterSeconds', 'partialFilterExpression', 'default_language', 'weights'] as const;

/** Índices de cada colección (sin `_id_`), normalizados y ordenados por nombre. */
export const describeIndexes = async (db: Db): Promise<Record<CollectionName, IndexDescription[]>> => {
  const result = {} as Record<CollectionName, IndexDescription[]>;
  for (const collection of COLLECTIONS) {
    const indexes = (await db.collection(collection).listIndexes().toArray()) as Record<string, unknown>[];
    result[collection] = indexes
      .filter((index) => index['name'] !== '_id_')
      .map((index) => {
        const description: IndexDescription = {
          name: String(index['name']),
          key: index['key'] as Record<string, unknown>,
        };
        for (const option of OPTIONS) {
          if (index[option] !== undefined) {
            Object.assign(description, { [option]: index[option] });
          }
        }
        return description;
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  return result;
};

/** Diferencias entre los índices reales y la tabla de §4.4. Vacío si coinciden. */
export const indexDifferences = async (db: Db): Promise<string[]> => {
  const actual = await describeIndexes(db);
  const differences: string[] = [];
  for (const collection of COLLECTIONS) {
    const expected = EXPECTED_INDEXES[collection];
    const found = actual[collection];
    for (const index of expected) {
      const match = found.find((candidate) => candidate.name === index.name);
      if (match === undefined) {
        differences.push(`${collection}.${index.name}: falta`);
      } else if (JSON.stringify(normalize(match)) !== JSON.stringify(normalize(index))) {
        differences.push(`${collection}.${index.name}: ${JSON.stringify(match)} ≠ ${JSON.stringify(index)}`);
      }
    }
    for (const index of found) {
      if (!expected.some((candidate) => candidate.name === index.name)) {
        differences.push(`${collection}.${index.name}: no está en la tabla`);
      }
    }
  }
  return differences;
};

/** Ordena las claves de opciones sin orden semántico (los pesos); conserva el orden de `key`. */
const normalize = (index: IndexDescription): IndexDescription => ({
  ...index,
  ...(index.weights === undefined
    ? {}
    : { weights: Object.fromEntries(Object.entries(index.weights).sort(([a], [b]) => a.localeCompare(b))) }),
});
