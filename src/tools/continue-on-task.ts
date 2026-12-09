import type { ShellTaskManager, ShellTaskSnapshot } from "./bash-task";
import { defineToolExecutor, type ToolExecutor } from "./types";

export type SetTaskContinuation = (
  task: ShellTaskSnapshot,
  instruction: string | null,
) => string;

export type TaskContinuationHost = {
  set: SetTaskContinuation;
  finished(task: ShellTaskSnapshot): void;
};

export function createContinueOnTaskTool(
  manager: ShellTaskManager,
  setContinuation: SetTaskContinuation,
): ToolExecutor {
  return defineToolExecutor("task_continuation", {
    definition: {
      name: "ContinueOnTask",
      description:
        "Register one follow-up for a background Bash task in this session. When the task ends, the service starts a new turn with the result and your saved plan. Once registered, finish the current turn normally. Use only when further work depends on the result. Pass null to cancel the follow-up while leaving the task running.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          task_id: { type: "string" },
          instruction: {
            type: ["string", "null"],
            description: "Your follow-up plan, or null to cancel.",
          },
        },
        required: ["task_id", "instruction"],
      },
    },
    async execute(args, _call, context) {
      context.signal.throwIfAborted();
      if (
        !args ||
        typeof args !== "object" ||
        !("task_id" in args) ||
        typeof args.task_id !== "string" ||
        !("instruction" in args) ||
        (args.instruction !== null &&
          (typeof args.instruction !== "string" || !args.instruction.trim())) ||
        Object.keys(args).some((key) => key !== "task_id" && key !== "instruction")
      ) {
        return {
          ok: false,
          error: "Expected task_id and a nonempty instruction or null.",
        };
      }
      const task = manager.inspectTask(args.task_id)?.task;
      if (!task?.backgroundedAt)
        return { ok: false, error: "Unknown background task in this session." };
      return { ok: true, message: setContinuation(task, args.instruction) };
    },
  });
}
