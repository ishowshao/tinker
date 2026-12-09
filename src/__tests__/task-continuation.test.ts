import { expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { RemoteServiceStore } from "../remote/service-store";
import { RemoteService } from "../remote/service";
import path from "node:path";
import type { ModelRequestOptions, PreparedModelRequest } from "../model/model-client";
import { remoteFixture, until } from "./helpers/remote-test-support";
import {
  TestModelClient,
  testModelOutput,
  testModelRequestInput,
} from "./test-runtime";

class ContinuationModel extends TestModelClient {
  taskId = "";
  readonly beforeRegister = Promise.withResolvers<void>();
  readonly beforeFinal = Promise.withResolvers<void>();
  readonly finalRequested = Promise.withResolvers<void>();
  constructor(private readonly blockFinal = false) {
    super();
  }

  async request(prepared: PreparedModelRequest, options: ModelRequestOptions) {
    const history = testModelRequestInput(prepared).messages;
    const last = history.at(-1)!;
    const text = JSON.stringify(last.content);
    const reply = (content: string) =>
      testModelOutput(prepared, { role: "assistant", content });
    const tool = (name: string, args: unknown) => {
      const identity = options.identity!;
      return testModelOutput(prepared, {
        role: "assistant",
        toolCalls: [
          {
            ...identity.runtimeSession.createToolCall(identity.iteration, 1),
            providerToolCallId: identity.iteration.iterationId,
            name,
            args,
          },
        ],
      });
    };
    if (last.role === "user") {
      if (last.content === "start")
        return tool("Bash", {
          command:
            "while [ ! -f released ]; do sleep 0.05; done; echo check-failure; exit 7",
          run_in_background: true,
        });
      if (last.content === "cancel follow-up")
        return tool("ContinueOnTask", { task_id: this.taskId, instruction: null });
      if (last.content.startsWith("Background task "))
        return tool("TaskOutput", { task_id: this.taskId });
      return reply("Acknowledged");
    }
    if (last.role === "tool" && last.name === "Bash") {
      this.taskId = /taskId=([a-f0-9-]+)/.exec(text)?.[1] ?? "";
      await this.beforeRegister.promise;
      return tool("ContinueOnTask", {
        task_id: this.taskId,
        instruction: "Diagnose the failed check.",
      });
    }
    if (last.role === "tool" && last.name === "TaskOutput") {
      expect(text).toContain("check-failure");
      return reply(
        history.some((m) => m.role === "user" && m.content === "report only")
          ? "Reported without changes"
          : "Diagnosed",
      );
    }
    this.finalRequested.resolve();
    if (this.blockFinal) await this.beforeFinal.promise;
    return reply("Done with this turn");
  }
}

test("detached service starts a new turn, reads the failed task log and retains intervening user instructions", async () => {
  const model = new ContinuationModel();
  const f = await remoteFixture(model);
  try {
    const session = f.service.session(f.sessionId);
    const detach = session.attach();
    model.beforeRegister.resolve();
    const initial = await f.terminal(await f.prompt("start"));
    expect(initial.status).toBe("completed");
    await f.terminal(await f.prompt("report only"));
    detach();
    expect(session.reclaimable).toBe(false);
    await Bun.write(path.join(f.workspace, "released"), "");
    const continuation = await until(() =>
      session
        .view()
        .operations.find((op) => op.taskContinuation && op.status === "completed"),
    );
    expect(continuation.turnId).not.toBe(initial.turnId);
    expect(f.store.get(continuation.requestId).result).toMatchObject({
      finalText: "Reported without changes",
    });
    const notices = session
      .history()
      .messages.filter((m) => m.source === "task_completion");
    expect(notices).toHaveLength(1);
    expect(notices[0].role).toBe("user");
    expect(notices[0].text).toContain("failed (exit 7)");
    await session.suspend();
    await session.open();
    expect(
      session.tuiSnapshot().history.recentTurns.at(-1)?.items[0].userPrompt?.source,
    ).toBe("task_completion");
  } finally {
    await f.cleanup();
  }
});

test.each([
  "before registration",
  "before final",
])("completion %s is delivered once after the original final", async (timing) => {
  const model = new ContinuationModel(true);
  const f = await remoteFixture(model);
  try {
    const initial = await f.prompt("start");
    await until(() => !!model.taskId);
    if (timing === "before final") {
      model.beforeRegister.resolve();
      await model.finalRequested.promise;
    }
    await Bun.write(path.join(f.workspace, "released"), "");
    const session = f.service.session(f.sessionId);
    await until(() =>
      session.tuiSnapshot().history.backgroundTasks.some((t) => t.status === "failed"),
    );
    model.beforeRegister.resolve();
    await model.finalRequested.promise;
    expect(session.view().operations.find((op) => op.taskContinuation)).toMatchObject({
      status: "accepted",
      taskContinuation: { ready: true },
    });
    model.beforeFinal.resolve();
    expect((await f.terminal(initial)).status).toBe("completed");
    await until(() =>
      session
        .view()
        .operations.some((op) => op.taskContinuation && op.status === "completed"),
    );
    expect(
      session.history().messages.filter((m) => m.source === "task_completion"),
    ).toHaveLength(1);
  } finally {
    model.beforeFinal.resolve();
    model.beforeRegister.resolve();
    await f.cleanup();
  }
});

test("cancelling the registered continuation leaves Bash running", async () => {
  const model = new ContinuationModel();
  const f = await remoteFixture(model);
  try {
    model.beforeRegister.resolve();
    await f.terminal(await f.prompt("start"));
    await f.terminal(await f.prompt("cancel follow-up"));
    const session = f.service.session(f.sessionId);
    expect(session.view().operations.find((op) => op.taskContinuation)?.status).toBe(
      "cancelled",
    );
    expect(
      session.tuiSnapshot().history.backgroundTasks.some((t) => t.status === "running"),
    ).toBe(true);
    await Bun.write(path.join(f.workspace, "released"), "");
    await until(() =>
      session.tuiSnapshot().history.backgroundTasks.some((t) => t.status === "failed"),
    );
    expect(
      session.history().messages.filter((m) => m.source === "task_completion"),
    ).toHaveLength(0);
  } finally {
    await f.cleanup();
  }
});

test("service restart exposes an interrupted registration without replaying the task", async () => {
  const model = new ContinuationModel();
  const f = await remoteFixture(model);
  let service = f.service;
  try {
    model.beforeRegister.resolve();
    await f.terminal(await f.prompt("start"));
    const registered = f.store.taskContinuation(f.sessionId, model.taskId)!;
    await service.close();
    const reopened = await RemoteServiceStore.open(path.join(f.root, "service"));
    service = new RemoteService(reopened, f.workspaces, f.factory, f.root);
    const session = service.session(f.sessionId);
    await session.open();
    const interrupted = reopened.get(registered.requestId);
    expect(interrupted.status).toBe("interrupted");
    expect(interrupted.error).toContain("outcome unknown");
    expect(session.view().status).toBe("interrupted");
    expect(
      session.history().messages.filter((message) => message.role === "user"),
    ).toHaveLength(1);
  } finally {
    await service.close();
    await rm(f.root, { recursive: true, force: true });
  }
});
