import { describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Database } from "bun:sqlite";
import { runtimeIdFactory } from "../ids/runtime-id";
import type { IterationIdentity, TurnIdentity } from "../agent/types";
import { SessionCatalog } from "../session/session-catalog";
import { SessionError } from "../session/session-errors";
import {
  SESSION_APPLICATION_ID,
  SESSION_SCHEMA_V10_FINGERPRINT,
  SESSION_SCHEMA_VERSION,
  verifySessionSchema,
} from "../session/session-schema";
import { SessionStore } from "../session/session-store";
import { SqliteSessionLedger } from "../session/sqlite-session-ledger";
import { finalizeTestSessionStore } from "./test-runtime";
import { isolateTinkerHome } from "./helpers/workspace-storage-test-support";

isolateTinkerHome();

describe("session schema identity", () => {
  test("persists all three schema identities and rejects structural drift", async () => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), "tinker-schema-"));
    const sessionId = runtimeIdFactory.createSessionId();
    try {
      const store = await createReadyStore(workspace, sessionId);
      const databasePath = store.databasePath;
      await store.close("tui_exit");

      let database = new Database(databasePath, { readonly: true });
      expect(pragmaNumber(database, "application_id")).toBe(SESSION_APPLICATION_ID);
      expect(pragmaNumber(database, "user_version")).toBe(SESSION_SCHEMA_VERSION);
      expect(
        (
          database.query("SELECT schema_fingerprint FROM session_meta").get() as {
            schema_fingerprint: string;
          }
        ).schema_fingerprint,
      ).toBe(SESSION_SCHEMA_V10_FINGERPRINT);
      expect(
        database
          .query(
            `SELECT type, name FROM sqlite_schema
             WHERE name = 'recall_documents'
                OR name = 'messages_recall_index'
                OR name LIKE 'message_fts%'
             ORDER BY type, name`,
          )
          .all(),
      ).toEqual([
        { type: "table", name: "message_fts" },
        { type: "table", name: "message_fts_config" },
        { type: "table", name: "message_fts_data" },
        { type: "table", name: "message_fts_docsize" },
        { type: "table", name: "message_fts_idx" },
        { type: "trigger", name: "messages_recall_index" },
        { type: "view", name: "recall_documents" },
      ]);
      database.close();

      database = new Database(databasePath, { readwrite: true });
      database.exec("DROP INDEX idx_messages_frame_ordinal");
      database.close();
      const error = await SessionStore.openExisting({
        workspaceRoot: workspace,
        sessionId,
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SessionError);
      expect((error as SessionError).code).toBe("SESSION_SCHEMA_INVALID");
    } finally {
      await rm(workspace, { recursive: true });
    }
  });

  test("rejects unsafe database permissions before opening SQLite", async () => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), "tinker-permission-"));
    const sessionId = runtimeIdFactory.createSessionId();
    try {
      const store = await createReadyStore(workspace, sessionId);
      const databasePath = store.databasePath;
      await store.close("tui_exit");
      await chmod(databasePath, 0o644);
      const error = await SessionStore.openExisting({
        workspaceRoot: workspace,
        sessionId,
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SessionError);
      expect((error as SessionError).code).toBe("SESSION_PERMISSION_INVALID");
    } finally {
      await rm(workspace, { recursive: true });
    }
  });

  test("rejects FTS configuration drift instead of rebuilding it", async () => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), "tinker-fts-config-"));
    const sessionId = runtimeIdFactory.createSessionId();
    try {
      const store = await createReadyStore(workspace, sessionId);
      const databasePath = store.databasePath;
      await store.close("tui_exit");
      const database = new Database(databasePath, { readwrite: true });
      database
        .query("INSERT INTO message_fts(message_fts, rank) VALUES ('automerge', 2)")
        .run();
      database.close();

      const error = await SessionStore.openExisting({
        workspaceRoot: workspace,
        sessionId,
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SessionError);
      expect((error as SessionError).code).toBe("SESSION_SCHEMA_INVALID");
    } finally {
      await rm(workspace, { recursive: true });
    }
  });

  test("rejects older schemas without migration", () => {
    for (const version of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const sessionId = runtimeIdFactory.createSessionId();
      const database = new Database(":memory:");
      try {
        database.exec(`PRAGMA application_id = ${SESSION_APPLICATION_ID}`);
        database.exec(`PRAGMA user_version = ${version}`);
        const error = catchError(() => verifySessionSchema(database, sessionId));
        expect(error).toBeInstanceOf(SessionError);
        expect((error as SessionError).code).toBe("SESSION_SCHEMA_UNSUPPORTED");
      } finally {
        database.close();
      }
    }
  });

  test("upgrades the pre-split Recall index contract without changing canonical history", async () => {
    const workspace = await mkdtemp(
      path.join(os.tmpdir(), "tinker-recall-index-upgrade-"),
    );
    const sessionId = runtimeIdFactory.createSessionId();
    try {
      const store = await createReadyStore(workspace, sessionId);
      appendTextTurn(store);
      const databasePath = store.databasePath;
      const messagesBefore = store.loadProtocolView().messages;
      await store.close("tui_exit");

      const database = new Database(databasePath, { readwrite: true });
      const metadataTrigger = database
        .query(
          "SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = 'session_meta_monotonic_update'",
        )
        .get() as { sql: string };
      const revisionTrigger = database
        .query(
          "SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = 'context_revisions_validate_insert'",
        )
        .get() as { sql: string };
      const previousRevisionTriggerSql = revisionTrigger.sql.replace(
        `AND (\n                t.status <> 'open' OR (\n                  NOT EXISTS (SELECT 1 FROM iterations WHERE outcome = 'open') AND\n                  NOT EXISTS (SELECT 1 FROM protocol_frames WHERE state = 'open')\n                )\n              )`,
        "AND t.status <> 'open'",
      );
      expect(previousRevisionTriggerSql).not.toBe(revisionTrigger.sql);
      database.exec("DROP TRIGGER messages_recall_index");
      database.exec("DROP VIEW recall_documents");
      database.exec(`CREATE VIEW recall_documents AS
        SELECT rowid AS docid, content
        FROM messages
        WHERE role IN ('user', 'assistant', 'tool')
          AND content IS NOT NULL
          AND length(content) > 0
          AND NOT (role = 'tool' AND name = 'Recall')`);
      database.exec(`CREATE TRIGGER messages_recall_index
        AFTER INSERT ON messages
        WHEN NEW.role IN ('user', 'assistant', 'tool')
          AND NEW.content IS NOT NULL
          AND length(NEW.content) > 0
          AND NOT (NEW.role = 'tool' AND NEW.name = 'Recall')
        BEGIN
          INSERT INTO message_fts(rowid, content)
          VALUES (NEW.rowid, NEW.content);
        END`);
      database.query("INSERT INTO message_fts(message_fts) VALUES ('rebuild')").run();
      database.exec("DROP TRIGGER context_revisions_validate_insert");
      database.exec(previousRevisionTriggerSql);
      database.exec("DROP TABLE task_completion_messages");
      database.exec("DROP TRIGGER session_meta_monotonic_update");
      database
        .query("UPDATE session_meta SET schema_fingerprint = ? WHERE singleton = 1")
        .run("27c61d806778689f88211b6eaa6dd9dc3a730dfd4133c862006140576b2ecd10");
      database.exec(metadataTrigger.sql);
      database.close();

      expect(
        await new SessionCatalog({ workspaceRoot: workspace }).get(sessionId),
      ).toMatchObject({
        status: "resumable",
        turnCount: 1,
        modelName: "test-model",
      });

      const upgraded = await SessionStore.openExisting({
        workspaceRoot: workspace,
        sessionId,
      });
      expect(upgraded.loadProtocolView().messages).toEqual(messagesBefore);
      expect(upgraded.readMeta().schemaFingerprint).toBe(
        SESSION_SCHEMA_V10_FINGERPRINT,
      );
      expect(
        upgraded.recoverInterruptedState(runtimeIdFactory).recallIndexRebuilt,
      ).toBe(true);
      await upgraded.close("tui_exit");
    } finally {
      await rm(workspace, { recursive: true });
    }
  });

  test("upgrades the active-turn retirement trigger without changing history", async () => {
    const workspace = await mkdtemp(
      path.join(os.tmpdir(), "tinker-active-retirement-upgrade-"),
    );
    const sessionId = runtimeIdFactory.createSessionId();
    try {
      const store = await createReadyStore(workspace, sessionId);
      appendTextTurn(store);
      const databasePath = store.databasePath;
      const messagesBefore = store.loadProtocolView().messages;
      await store.close("tui_exit");

      const database = new Database(databasePath, { readwrite: true });
      const revisionTrigger = database
        .query(
          "SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = 'context_revisions_validate_insert'",
        )
        .get() as { sql: string };
      const metadataTrigger = database
        .query(
          "SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = 'session_meta_monotonic_update'",
        )
        .get() as { sql: string };
      const previousTriggerSql = revisionTrigger.sql.replace(
        `AND (\n                t.status <> 'open' OR (\n                  NOT EXISTS (SELECT 1 FROM iterations WHERE outcome = 'open') AND\n                  NOT EXISTS (SELECT 1 FROM protocol_frames WHERE state = 'open')\n                )\n              )`,
        "AND t.status <> 'open'",
      );
      expect(previousTriggerSql).not.toBe(revisionTrigger.sql);
      database.exec("DROP TRIGGER context_revisions_validate_insert");
      database.exec(previousTriggerSql);
      database.exec("DROP TABLE task_completion_messages");
      database.exec("DROP TRIGGER session_meta_monotonic_update");
      database
        .query("UPDATE session_meta SET schema_fingerprint = ? WHERE singleton = 1")
        .run("263a0415b343a922efc65aab4a3387a8b31de18e82245ce67b9296b7a02f4a26");
      database.exec(metadataTrigger.sql);
      database.close();

      expect(
        await new SessionCatalog({ workspaceRoot: workspace }).get(sessionId),
      ).toMatchObject({
        status: "resumable",
        turnCount: 1,
        modelName: "test-model",
      });

      const upgraded = await SessionStore.openExisting({
        workspaceRoot: workspace,
        sessionId,
      });
      expect(upgraded.loadProtocolView().messages).toEqual(messagesBefore);
      expect(upgraded.readMeta().schemaFingerprint).toBe(
        SESSION_SCHEMA_V10_FINGERPRINT,
      );
      await upgraded.close("tui_exit");
    } finally {
      await rm(workspace, { recursive: true });
    }
  });

  test("does not trust a migratable fingerprint without its exact legacy schema", async () => {
    const workspace = await mkdtemp(
      path.join(os.tmpdir(), "tinker-false-migration-source-"),
    );
    const sessionId = runtimeIdFactory.createSessionId();
    try {
      const store = await createReadyStore(workspace, sessionId);
      appendTextTurn(store);
      const databasePath = store.databasePath;
      await store.close("tui_exit");

      const database = new Database(databasePath, { readwrite: true });
      const metadataTrigger = database
        .query(
          "SELECT sql FROM sqlite_schema WHERE type = 'trigger' AND name = 'session_meta_monotonic_update'",
        )
        .get() as { sql: string };
      database.exec("DROP TABLE task_completion_messages");
      database.exec("DROP TRIGGER session_meta_monotonic_update");
      database
        .query("UPDATE session_meta SET schema_fingerprint = ? WHERE singleton = 1")
        .run("263a0415b343a922efc65aab4a3387a8b31de18e82245ce67b9296b7a02f4a26");
      database.exec(metadataTrigger.sql);
      database.close();

      const summary = await new SessionCatalog({ workspaceRoot: workspace }).get(
        sessionId,
      );
      expect(summary.status).toBe("unavailable");
      expect(summary.statusDetail).toBe(
        "Session schema definition does not match: trigger context_revisions_validate_insert.",
      );

      const error = await SessionStore.openExisting({
        workspaceRoot: workspace,
        sessionId,
      }).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(SessionError);
      expect((error as SessionError).code).toBe("SESSION_SCHEMA_INVALID");
    } finally {
      await rm(workspace, { recursive: true });
    }
  });

  test("rebuilds index-only corruption from verified canonical history", async () => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), "tinker-rebuild-"));
    const sessionId = runtimeIdFactory.createSessionId();
    let reopened: SessionStore | undefined;
    try {
      const store = await createReadyStore(workspace, sessionId);
      appendTextTurn(store);
      const canonicalHash = store
        .loadProtocolView()
        .messages.find((message) => message.role === "user")?.contentSha256;
      const databasePath = store.databasePath;
      await store.close("tui_exit");

      const database = new Database(databasePath, { readwrite: true });
      const row = database
        .query(
          "SELECT rowid, content FROM messages WHERE role = 'user' ORDER BY ordinal LIMIT 1",
        )
        .get() as { rowid: number | bigint; content: string };
      database
        .query(
          `INSERT INTO message_fts(message_fts, rowid, content)
           VALUES ('delete', ?, ?)`,
        )
        .run(row.rowid, row.content);
      database.close();

      reopened = await SessionStore.openExisting({
        workspaceRoot: workspace,
        sessionId,
      });
      expect(reopened.recoverInterruptedState(runtimeIdFactory)).toMatchObject({
        recallIndexRebuilt: true,
        syntheticCompletionCount: 0,
      });
      expect(
        reopened.loadProtocolView().messages.find((message) => message.role === "user")
          ?.contentSha256,
      ).toBe(canonicalHash);
      expect(
        reopened.historyReader().search({
          query: "rebuild-keyword",
          limit: 10,
          offset: 0,
        }).hits,
      ).toHaveLength(1);
    } finally {
      await reopened?.close("tui_exit").catch(() => undefined);
      await rm(workspace, { recursive: true });
    }
  });

  test("rolls back the canonical mutation when the FTS trigger fails", async () => {
    const workspace = await mkdtemp(path.join(os.tmpdir(), "tinker-fts-rollback-"));
    const sessionId = runtimeIdFactory.createSessionId();
    let store: SessionStore | undefined;
    try {
      store = await createReadyStore(workspace, sessionId);
      const database = new Database(store.databasePath, { readwrite: true });
      database.exec("DROP TABLE message_fts");
      database.close();

      const ledger = new SqliteSessionLedger(store, runtimeIdFactory);
      const turn: TurnIdentity = {
        sessionId,
        turnId: runtimeIdFactory.createTurnId(),
        turnNumber: 1,
      };
      expect(() =>
        ledger.beginTurn({
          turn,
          userMessage: { role: "user", content: "must roll back" },
        }),
      ).toThrow("begin_turn commit failed");

      const inspection = new Database(store.databasePath, { readonly: true });
      expect(inspection.query("SELECT COUNT(*) AS count FROM turns").get()).toEqual({
        count: 0,
      });
      expect(
        inspection
          .query("SELECT COUNT(*) AS count FROM messages WHERE role = 'user'")
          .get(),
      ).toEqual({ count: 0 });
      expect(
        inspection.query("SELECT next_turn_number FROM session_meta").get(),
      ).toEqual({ next_turn_number: 1 });
      inspection.close();
    } finally {
      await store?.close("runner_failed").catch(() => undefined);
      await rm(workspace, { recursive: true });
    }
  });
});

async function createReadyStore(
  workspaceRoot: string,
  sessionId: ReturnType<typeof runtimeIdFactory.createSessionId>,
): Promise<SessionStore> {
  const store = await SessionStore.createNew({
    workspaceRoot,
    sessionId,
    modelName: "test-model",
    systemPrompt: "system",
    idFactory: runtimeIdFactory,
  });
  finalizeTestSessionStore(store, { systemPrompt: "system" });
  return store;
}

function pragmaNumber(database: Database, name: string): number {
  const row = database.query(`PRAGMA ${name}`).get() as Record<string, unknown>;
  return Number(Object.values(row)[0]);
}

function appendTextTurn(store: SessionStore): void {
  const ledger = new SqliteSessionLedger(store, runtimeIdFactory);
  const turn: TurnIdentity = {
    sessionId: store.sessionId,
    turnId: runtimeIdFactory.createTurnId(),
    turnNumber: 1,
  };
  const iteration: IterationIdentity = {
    ...turn,
    iterationId: runtimeIdFactory.createIterationId(),
    iterationNumber: 1,
  };
  const pending = ledger.beginTurn({
    turn,
    userMessage: { role: "user", content: "rebuild-keyword" },
  });
  store.beginIteration(iteration);
  pending.agent.appendAssistant({
    iteration,
    message: { role: "assistant", content: "done" },
    provider: "test",
    model: "test-model",
  });
  pending.finish({ status: "completed", finalText: "done", lastIteration: iteration });
}

function catchError(operation: () => unknown): unknown {
  try {
    operation();
  } catch (error) {
    return error;
  }
  throw new Error("Expected operation to throw.");
}
