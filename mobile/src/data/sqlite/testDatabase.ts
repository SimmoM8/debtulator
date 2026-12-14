import type { SQLiteDatabase } from "expo-sqlite";
import type { BindParams, Database } from "sql.js";

// Use the app's schema and queries, replacing just the Expo native bridge.
export function sqliteAdapter(sqlite: Database): SQLiteDatabase {
  function rows(sql: string, args: BindParams = []) {
    const result = sqlite.exec(sql, args)[0];
    return result?.values.map((row) =>
      Object.fromEntries(result.columns.map((key, index) => [key, row[index]])),
    ) ?? [];
  }

  const db = {
    execAsync: async (sql: string) => sqlite.exec(sql),
    runAsync: async (sql: string, args: BindParams) => {
      sqlite.run(sql, args);
      return { changes: sqlite.getRowsModified() };
    },
    getFirstAsync: async (sql: string, args: BindParams) => rows(sql, args)[0] ?? null,
    getAllAsync: async (sql: string, args: BindParams) => rows(sql, args),
    async withExclusiveTransactionAsync(task: (tx: SQLiteDatabase) => Promise<void>) {
      sqlite.run("BEGIN");
      try {
        await task(db);
        sqlite.run("COMMIT");
      } catch (error) {
        sqlite.run("ROLLBACK");
        throw error;
      }
    },
  } as unknown as SQLiteDatabase;
  return db;
}
