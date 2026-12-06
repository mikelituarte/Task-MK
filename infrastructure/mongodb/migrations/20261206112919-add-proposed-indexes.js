// M2: índices que raw/ no enumera (plan-backend §4.4).
// - tasks_deletedAt_ttl: purga de tareas eliminadas a los 90 días (D-08, S-23).
// - refresh_tokens_userId: revocar todas las familias de un usuario (D-09).
// Inmutable una vez fusionada: para corregirla, se escribe otra migración.

const NINETY_DAYS_SECONDS = 90 * 24 * 60 * 60; // 7 776 000

const INDEXES = {
  tasks: [
    {
      key: { deletedAt: 1 },
      name: 'tasks_deletedAt_ttl',
      expireAfterSeconds: NINETY_DAYS_SECONDS,
      // Solo las eliminadas: `deletedAt: null` no entra en el índice.
      partialFilterExpression: { deletedAt: { $type: 'date' } },
    },
  ],
  refresh_tokens: [{ key: { userId: 1 }, name: 'refresh_tokens_userId' }],
};

module.exports = {
  /**
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async up(db, client) {
    for (const [collection, indexes] of Object.entries(INDEXES)) {
      await db.collection(collection).createIndexes(indexes);
    }
  },

  /**
   * @param db {import('mongodb').Db}
   * @param client {import('mongodb').MongoClient}
   * @returns {Promise<void>}
   */
  async down(db, client) {
    for (const [collection, indexes] of Object.entries(INDEXES)) {
      for (const index of indexes) {
        await db.collection(collection).dropIndex(index.name);
      }
    }
  },
};
