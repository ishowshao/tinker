# Changelog

All notable user-facing changes to Tinker are documented here. The project follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [3.3.0] - 2026-12-14

### Added

- If you step away while Tinker asks a multiple-choice question, the agent
  can continue after five minutes without treating any option as your answer.
  The agent can set a shorter wait with the optional `timeoutSeconds` parameter.
  Tinker limits the wait to 30–300 seconds.
- The terminal shows a countdown. Moving between options with the up or down
  arrow key restarts it. The timer keeps running if you disconnect from a
  service session, and the timeline records when a question times out.
  Bash confirmations still require an explicit decision.

## [3.2.0] - 2026-12-09

### Added

- In service-backed sessions, the agent can use `ContinueOnTask` to register
  a follow-up for a background Bash task and finish the current turn. When
  the command exits, Tinker starts a new turn in the same conversation with
  the task status and the saved plan. You can keep chatting or detach the TUI
  while the command runs. A pending follow-up can be changed or cancelled.
- The timeline identifies task-triggered turns when live and after reconnecting.
  Restarting the service interrupts pending follow-ups. Existing sessions
  upgrade automatically when opened for writing. Use this version or later
  to reopen upgraded sessions.

## [3.1.0] - 2026-10-24

### Changed

- Use the exact launch directory as the default local TUI workspace, even when
  a parent directory is already registered. Starting `tinker` in a subdirectory
  now creates or reuses that directory's own workspace, sessions, project
  instructions, Skills, and configuration instead of inheriting the parent's
  execution scope. Repeated launches from the same directory retain its stable
  workspace identity and existing history.
- Preserve explicit `TINKER_WORKSPACE` overrides and remote workspace resolution.
  Existing registered workspaces and their sessions remain available without
  data migration. Update the installed package and restart its running service
  to apply the new local launch behavior.

## [3.0.0] - 2026-09-23

### Changed

- Make the default `tinker` TUI a client of a shared local service. Tasks belong
  to the service and continue after the terminal exits or disconnects; use
  `/resume` to reconnect to a running or completed session. The existing TUI
  layout, editing, shortcuts, and interaction controls are preserved.
- Automatically register local workspaces with the service. Multiple terminals
  can use independent sessions or connect to the same session. Existing local
  sessions are adopted only after their original process releases ownership.
- Keep independent in-process execution available with `tinker --local` (also
  required on Windows, where default local service startup is not supported).
  One-shot `tinker run` remains independent. Default service/client configuration
  is bootstrapped in the user's Tinker home; existing explicit configurations
  remain supported. See `docs/remote-access.md` for configuration and migration.
- Require services using the current installation to be stopped before
  `tinker update` replaces package files. Use `tinker serve --stop`, update, then
  `tinker serve --background`; system-managed services resume supervision.
  Older services without the stop endpoint must be stopped explicitly before
  switching to 3.0.0. Updates do not automatically interrupt active work.

### Added

- Connect the full TUI to service-side history, streaming output, tool state,
  stop and follow-up input, user questions, command confirmations, provider
  retries, images, context maintenance, undo, cloning, model selection, and
  reasoning configuration. File completion and project commands use the server
  workspace, and connection/task status appears in the existing bottom bar.
- Support terminal and iOS handoff, reconnection, and durable request receipts
  that prevent duplicate execution when a response is lost. Service restarts
  mark unfinished work interrupted instead of replaying uncertain operations.
- Add opt-in macOS LaunchAgent supervision through `tinker serve --install`,
  with status, stop, restart, and uninstall commands. Supervision runs in the
  user login session; it does not keep a sleeping Mac awake.
- Load session runtimes on demand and reclaim disconnected idle runtimes while
  preserving history, session settings, and ownership. Configurable resident
  limits default to 16 loaded runtimes, 4 concurrent turns, 32 running or queued
  turns, and a five-minute idle timeout. Active tasks and interactions are kept.
- Drain work before stopping or restarting the service. The default 30-second
  grace period cancels shutdown if work is still active; explicit `--force`
  interrupts remaining work after that period.

### Fixed

- Preserve canonical history and pending interaction identity across client
  disconnects, reject competing stale interaction responses, and prevent local
  processes from taking over service-owned sessions during idle reclamation.
- Synchronize background-process and attached-terminal tests with observable
  readiness and cancellation rather than assuming immediate process/input setup.

## [2.13.0] - 2026-09-12

### Changed

- Tighten the Bash output preview window from 200 lines to 50 lines (keeping
  the first and last 25 lines). Model observations for shell commands now stay
  within a smaller context budget, while the complete output remains available
  through the reported `outputFilePath` and `TaskOutput` pagination.
- Streamline the runtime system instructions into a concise sectioned format.
  Detailed tool-usage guidance moves into the tool descriptions themselves,
  reducing the static system prompt sent with every model request.

## [2.12.0] - 2026-09-11

### Changed

- Replace the vector memory system with plain-text Markdown records. Session
  transcripts are appended to `memory/records/<sessionId>.md` in the global
  Tinker home, and `MemoryCreate` saves explicit Markdown notes. `MemorySearch`
  searches all memory files with literal, case-insensitive keywords and
  paginated, grouped passages; the `MemoryGet`, `MemoryUpdate`, and
  `MemoryDelete` tools and the `memory` model-profile configuration are
  removed. Old memory configuration is ignored, and the existing memory
  database and diagnostic files are moved to `memory-legacy/` on first use,
  preserved but no longer searched. Memory now works in both the TUI and the
  one-shot CLI without any model profile or embedding service.
- Simplify `MemoryCreate` to a Markdown note with the `text` heading and an
  optional `summary` body, recording creation time and source workspace.

## [2.11.0] - 2026-09-08

### Added

- Offer directories in the TUI `@` file-mention popup. Ancestor directories of
  workspace files now appear alongside files, ranked after matching files, and
  selecting a directory inserts its path directly instead of attempting an
  image import.
- Offer a retry selection in the TUI after provider retries are exhausted, so a
  failed model request can be retried without re-entering the prompt.

### Changed

- Cache ESLint results for `check:fast` and split the fast test tier into
  twelve independent shards, shortening local iteration while keeping the
  serial full test run as the final gate.

### Fixed

- Align `Grep` context-line precedence and remove an unsupported regex hint
  from its documentation.
- Warm up the fake ripgrep binary in tests to absorb the macOS first-execution
  validation delay.
- Cancel pending image file opens without leaking file handles.
- Emphasize TUI timeline labels and add spacing between messages.
- Finalize scoped SQLite queries before closing the session database.

## [2.10.0] - 2026-09-06

### Added

- Add remote access for paired clients. `tinker serve --config <path>` runs the
  local daemon that paired remote clients connect to, and
  `tinker connect --config <path>` attaches a terminal client to a running
  service; exiting the client detaches without stopping the service. See
  `docs/remote-access.md`. A native iOS client under `client/Tinker` is included
  for acceptance.
- Add `offset` and `head_limit` pagination to `Glob` results. Long result sets
  now report whether more matches remain instead of being silently capped.
- Add `cols` and `rows` options to `Bash` for custom initial PTY dimensions when
  `tty=true`, so terminal applications that require a specific size can run in
  an appropriately sized pseudo-terminal.

### Changed

- Run `Grep` directory searches with ripgrep's working directory set to the search
  directory and `.` as the path argument. Directory globs such as `sub/**` now
  match from that directory; globs that relied on absolute search paths may need
  updating. Explicit file searches keep their existing invocation.
- Increase the default `Bash` foreground wait before a command continues in the
  background, and clarify how `TaskOutput` and `TaskInput` poll PTY sessions.
- Omit internal file hashes from tool observations; the model sees the same
  content without opaque bookkeeping tokens.

### Fixed

- Stop `TaskStop` from hanging when a shell's child processes survive after the
  shell itself exits; stopping a task now reliably reports its final state.
- Preserve `Grep` match context across paginated results, keep long-line matches
  instead of dropping them, and report counts and paginated records
  consistently, including a `count-matches` mode with explicit counting units.
- Resolve symbolic-link search roots in `Glob` while preserving result paths,
  and exclude directory and broken symbolic links from results.
- Accept pagination arguments in `Read` when reading empty files instead of
  rejecting the call.

## [2.9.0] - 2026-09-05

### Added

- Add optional `sessionId` selection to `RecallSearch` and `RecallGet`, allowing
  the agent to retrieve original history from another session, including a
  Memory result's source session or another workspace under the same Tinker
  home. Results identify their source session and workspace. External history is
  read without resuming, repairing, or migrating the source session. Retrieved
  text is sent to the current model provider and stored in the current session;
  cross-workspace access does not show an additional confirmation dialog.
- Add `offset` and `limit` to `TaskOutput` for reading consecutive, numbered lines
  from non-PTY task logs. Omitting both preserves the head/tail preview; PTY tasks
  continue to return the current terminal screen.

### Changed

- Enable automatic context swaps and prefix retirement as product defaults,
  independent of model names, evaluation results, report availability, and tool
  description hashes. Existing Recall capability, protocol, transaction, and
  request-consistency checks remain enforced. Evaluation still measures model
  behavior but no longer enables or disables runtime maintenance; this does not
  guarantee reliable history retrieval by every model.
- Clarify shell guidance so finite builds, tests, and checks run in the foreground
  when their result is needed next and no independent work remains. Reserve
  background execution for persistent processes or useful concurrent work, and
  describe task tools in terms of their capabilities.

### Fixed

- Restore sessions containing follow-up messages submitted during an active turn
  instead of rejecting turns with multiple user messages. Resumed timelines keep
  follow-ups in their original order for completed and failed turns.
- Include available exit codes, termination signals, and errors in `TaskOutput`
  observations. Distinguish PTY screen snapshots from cumulative log statistics,
  and clarify byte-limited log ranges and polling of a still-growing final line.

## [2.8.0] - 2026-09-04

### Changed

- Refresh built-in tool descriptions so filesystem scope, local command
  execution, waiting, and context swaps are stated more precisely to the model.
- Remove obsolete implementation roadmaps and reconcile the remaining design
  documents with the behavior already delivered by the runtime.

### Fixed

- Re-evaluate context pressure after a completed turn so automatic maintenance
  still runs when closing the turn itself moves the active context above its
  configured pressure threshold.

## [2.7.0] - 2026-09-04

### Added

- Add `AskUser`, an interactive tool that lets the agent pause on a material
  ambiguity and present two to six complete choices in the TUI before resuming
  the same turn with the selected answer.
- Add model-accessible `MemoryCreate`, `MemoryUpdate`, and `MemoryDelete` tools
  for explicitly maintaining global memories shared across sessions and
  workspaces.

### Changed

- Redesign the session resume picker as a compact table, making session metadata
  easier to scan while preserving keyboard navigation and search.

### Fixed

- Give the long-history PTY resume fixture enough time on slower Linux CI
  runners, avoiding a false timeout while the model is still producing the
  expected response.

## [2.6.0] - 2026-09-03

### Added

- Show the installed Tinker version at the end of the interactive prompt status
  bar.

### Changed

- Raise the default maximum agent-loop iterations per turn from 512 to 65,536,
  allowing longer autonomous tasks without requiring configuration changes.

### Fixed

- Preserve brace expressions in Grep glob filters, so patterns such as
  `**/*.{ts,tsx}` are passed to ripgrep intact.

## [2.5.0] - 2026-09-03

### Added

- Proactively notify the model when input context reaches high or critical
  pressure, prompting it to review and swap evictable historical tool
  observations while keeping swapped content recoverable through Recall. The
  runtime gives the model one iteration to act before automatic compaction
  resumes, while critical pressure still triggers immediate maintenance.

## [2.4.0] - 2026-09-02

### Added

- Add model-directed context management. Three new built-in tools open context
  maintenance to the model itself: `ContextStatus` reports live input-token
  usage and pressure, `ContextSwapCandidates` lists swappable historical tool
  observations with short labels and byte savings, and `ContextSwap` schedules
  selected observations for eviction. Scheduled swaps are validated immediately
  and committed as one context revision when the iteration's tool frames close,
  leaving Recall-recoverable placeholders behind. A one-shot lease pauses
  automatic compaction for exactly one iteration after a candidate listing so
  the model keeps the choice under real pressure.

### Changed

- Lower the swap eligibility floor from 8 KiB to 2 KiB per observation. Both
  automatic compaction and model-directed swaps can now evict medium-sized
  tool observations, individually or in batches of up to 16 per swap.

## [2.3.0] - 2026-08-31

### Changed

- Store per-workspace runtime state in the global Tinker home instead of inside
  the project. Sessions (`sessions/<id>/`), background Bash logs (`bash/`),
  image assets (`assets/images/`), and prompt history now live under
  `~/.tinker/projects/<workspace-slug-hash>/`, keyed by the workspace's
  canonical absolute path. Projects no longer grow a `.tinker/` directory.
  Existing in-project `.tinker/` state is left in place but no longer read.
- Add `TINKER_HOME` to relocate the global Tinker home directory (default: the
  OS home directory).

## [2.2.0] - 2026-08-29

### Added

- Log raw vector cosine scores in `MemorySearch` diagnostics, making hybrid
  recall ranking easier to inspect and tune.

### Changed

- Restyle the prompt-input footer status line with a muted color palette:
  model name, workspace path, Git branch, and cache hit rate each get a soft
  accent color, and normal-pressure context usage now renders in a cool gray
  instead of plain dim. Red and yellow remain reserved for context-pressure
  warnings.

## [2.1.0] - 2026-08-29

### Added

- Add cross-session derived memory. Completed turns are distilled into memory
  records that the agent can recall in later sessions and workspaces through
  `MemorySearch`, which fuses vector similarity with FTS5 keyword matching via
  RRF hybrid ranking, and `MemoryGet`, which reads a full record by its id.
- Add a `toolResultModalities` model-profile setting. Image-capable profiles can
  now receive `ViewImage` results as real image content in the model request
  instead of text-only descriptions.
- Add a `Wait` tool that pauses the agent loop for a cancellable whole number of
  seconds (1 to 3600), useful for spacing polling attempts.
- Expand a leading `~` to the user's home directory in `TINKER_MODELS` and
  `TINKER_WORKSPACE` paths.

### Changed

- Show `MemorySearch` keywords alongside the query in TUI tool summaries, so
  hybrid recall behavior is visible while observing the agent.

### Fixed

- Accept `memory_get` raw results in stored tool history, so sessions that
  contain MemoryGet calls remain resumable.

## [2.0.0] - 2026-08-20

### Changed

- Estimate image input locally with deterministic size buckets instead of a
  provider-side token-estimation request. Images are normalized for orientation
  and provider limits before estimation and upload, keeping preflight accounting
  aligned with the payload sent to the model.

### Removed

- Remove the `tokenEstimator` model-profile setting. Existing image profiles must
  delete that field; sessions created under the previous image policy remain
  inspectable but cannot be resumed for execution.

## [1.11.0] - 2026-08-15

### Added

- Allow text follow-up prompts to be queued while a turn is running. Follow-ups
  are applied safely after a complete tool batch or handed off to a new turn
  after a final response, while preserving canonical session history and TUI
  continuity.

## [1.10.1] - 2026-08-15

### Added

- Add an OpenAI Responses API adapter selectable per model profile, including
  stateless request mapping, streaming, reasoning output, tool calls, image
  input, token estimation, and compatible encrypted reasoning items.
- Add per-profile reasoning effort configuration and a session-runtime
  `/reasoning` control. The TUI displays the active effort, and `Ctrl+R` cycles
  through supported efforts in profile order without changing configuration or
  canonical history.
- Add a model provider configuration guide with ready-to-adapt examples for
  OpenAI, Kimi K3, and Zhipu GLM-5.2.

### Changed

- Split historical session retrieval into `RecallSearch` and `RecallGet`, so the
  agent can locate relevant history before retrieving exact bounded content.
- Track active-turn tool-output consumption when maintaining context, allowing
  already-consumed observations to be compacted safely during long-running
  turns.
- Bound Bash and background-task output previews while preserving complete
  output in log files for paginated inspection.

## [1.9.0] - 2026-08-04

### Added

- Add an UpdatePlan tool that lets the agent maintain a visible, ordered task
  plan for multi-phase work, rendered as a plan view in the TUI timeline and
  printed by the one-shot CLI. Plans are validated (at most 12 steps, at most
  one step in progress), persisted in canonical session history, and fully
  restored when resuming a session.

### Changed

- Trim the runtime system prompt to keep core tool-usage guidance compact.

## [1.8.0] - 2026-08-02

### Added

- Add `tinker update` for manually upgrading a direct npm global installation to
  the latest stable release from the official npm registry.

### Fixed

- Wait for completed background-task output to finish flushing before returning
  it through `TaskOutput`.

## [1.7.0] - 2026-08-01

### Added

- Run interactive terminal programs through PTY-backed Bash tasks, send exact
  keystrokes with `TaskInput`, and inspect their current terminal screen with
  `TaskOutput`.
- Search all resumable sessions from the `/resume` picker by text from their
  first user prompt, including older sessions beyond the 20 most recent.

### Changed

- Keep the live background-task panel compact by showing at most two tasks and
  label PTY-backed tasks explicitly.

### Fixed

- Complete PTY tasks reliably after subprocess exit on Linux, including the EIO
  signal reported when the terminal closes.

## [1.6.0] - 2026-08-01

### Added

- Add an `/undo` slash command that restores the files changed by the most recent
  file-mutation turn from in-memory snapshots, with restore notices shown in the
  TUI timeline.
- Give the agent a Delete tool for removing files, guarded by the same permission
  flow as the other file-mutation tools.
- Guard destructive Bash commands behind an interactive confirmation prompt, with
  a `/yolo` opt-out for sessions where unattended execution is intended.
- Show the latest provider cache hit rate in the TUI prompt status line.
- Stream assistant output in the TUI as sealed Markdown sections, so settled
  content no longer repaints while the turn is still running.

### Changed

- Retry transient provider failures automatically with backoff instead of
  surfacing them as immediate turn errors.
- Update runtime dependencies, including `commander` 15, `openai` 7, and the
  latest `@assistant-ui/react-ink` packages.

### Fixed

- Floor the displayed cache hit rate so append-heavy turns never show a false
  100%.
- Bound the TUI live region below the viewport height to protect the prompt
  frame from being pushed out of view.

## [1.5.1] - 2026-07-29

### Changed

- Keep settled TUI history outside recurring live renders and reuse prepared
  Markdown highlighting, reducing redraw work during long interactive sessions.
- Stop repainting the TUI once per second solely to update a running elapsed-time
  counter; completed turns still show their final duration.

### Fixed

- Restore the visible history tail after closing `/view`, `/memory`, `/resume`,
  and other temporary TUI panels instead of leaving a mostly blank viewport.
- Keep the `/resume` picker bound to the session that opened it, preventing stale
  picker state from affecting a newly activated session.

## [1.5.0] - 2026-07-27

### Added

- Add optional global Memory for the interactive TUI. When configured, Tinker
  extracts durable facts from completed turns, stores them locally, and exposes
  relevant memories to the agent through `MemorySearch`.
- Add a read-only `/memory` browser for reviewing the memories stored in the
  current global Memory database.
- Show live elapsed time in the TUI footer while a turn is running.

### Changed

- Compact and retire context toward 30% input utilization instead of 60%, leaving
  more headroom for continued work after automatic or manual maintenance.

### Fixed

- Let the Tinker Chrome MCP server exit promptly when its client closes stdin,
  avoiding the shutdown timeout during ordinary CLI exit.

## [1.4.0] - 2026-07-24

### Added

- Add stable `tinker --help`, `tinker --version`, and `tinker help run` command
  surfaces with explicit usage errors and exit codes.
- Let one-shot runs read an exact Prompt from explicit stdin or a UTF-8 text file,
  with bounded input and strict encoding validation.

### Changed

- Require `tinker run` to receive exactly one shell-quoted Prompt argument,
  `--stdin`, or `--file <path>`. The former unquoted variadic form is no longer
  joined automatically; quote a short Prompt or use stdin/file input instead.

## [1.3.0] - 2026-07-22

### Added

- Recover automatically when an OpenAI-compatible provider completes a response
  with reasoning only and no final answer or tool call: Tinker retries that exact
  request once without adding the invalid response to session history.

## [1.2.1] - 2026-07-22

### Fixed

- Ignore unrecognized top-level Agent Skill frontmatter fields while continuing to
  validate Tinker's supported fields, so harmless extensions such as `version` no
  longer prevent the CLI from starting. Unknown fields remain available in the
  original `SKILL.md` content when the skill is activated.

## [1.2.0] - 2026-07-21

### Added

- Ship Bun 1.3.14 as an npm dependency and launch it through the installed `tinker`
  command, so users no longer need a system-wide Bun installation.
- Ship a verified platform-specific ripgrep binary for Grep and workspace file
  discovery instead of requiring a system-wide `rg` installation.
- License the project under Apache License 2.0 and preserve the original Infinite
  Context architecture attribution in `NOTICE`.
- Add CI, release-package verification, community health files, and an npm trusted
  publishing workflow with provenance.

### Changed

- Require Node.js 20 or later for the npm-installed launcher.
- Limit npm package contents to runtime source, license and attribution material,
  and required bundled dependencies.

## [1.1.0] - 2026-07-21

### Added

- First formal npm release under the `tinker-agent` package name with the `tinker`
  executable.

[Unreleased]: https://github.com/ishowshao/tinker/compare/v3.3.0...HEAD
[3.3.0]: https://github.com/ishowshao/tinker/releases/tag/v3.3.0
[3.2.0]: https://github.com/ishowshao/tinker/releases/tag/v3.2.0
[3.1.0]: https://github.com/ishowshao/tinker/releases/tag/v3.1.0
[3.0.0]: https://github.com/ishowshao/tinker/releases/tag/v3.0.0
[2.13.0]: https://github.com/ishowshao/tinker/releases/tag/v2.13.0
[2.12.0]: https://github.com/ishowshao/tinker/releases/tag/v2.12.0
[2.11.0]: https://github.com/ishowshao/tinker/releases/tag/v2.11.0
[2.10.0]: https://github.com/ishowshao/tinker/releases/tag/v2.10.0
[2.9.0]: https://github.com/ishowshao/tinker/releases/tag/v2.9.0
[2.8.0]: https://github.com/ishowshao/tinker/releases/tag/v2.8.0
[2.7.0]: https://github.com/ishowshao/tinker/releases/tag/v2.7.0
[2.6.0]: https://github.com/ishowshao/tinker/releases/tag/v2.6.0
[2.5.0]: https://github.com/ishowshao/tinker/releases/tag/v2.5.0
[2.4.0]: https://github.com/ishowshao/tinker/releases/tag/v2.4.0
[2.3.0]: https://github.com/ishowshao/tinker/releases/tag/v2.3.0
[2.2.0]: https://github.com/ishowshao/tinker/releases/tag/v2.2.0
[2.1.0]: https://github.com/ishowshao/tinker/releases/tag/v2.1.0
[2.0.0]: https://github.com/ishowshao/tinker/releases/tag/v2.0.0
[1.11.0]: https://github.com/ishowshao/tinker/releases/tag/v1.11.0
[1.10.1]: https://github.com/ishowshao/tinker/releases/tag/v1.10.1
[1.9.0]: https://github.com/ishowshao/tinker/releases/tag/v1.9.0
[1.8.0]: https://github.com/ishowshao/tinker/releases/tag/v1.8.0
[1.7.0]: https://github.com/ishowshao/tinker/releases/tag/v1.7.0
[1.6.0]: https://github.com/ishowshao/tinker/releases/tag/v1.6.0
[1.5.1]: https://github.com/ishowshao/tinker/releases/tag/v1.5.1
[1.5.0]: https://github.com/ishowshao/tinker/releases/tag/v1.5.0
[1.4.0]: https://github.com/ishowshao/tinker/releases/tag/v1.4.0
[1.3.0]: https://github.com/ishowshao/tinker/releases/tag/v1.3.0
[1.2.1]: https://github.com/ishowshao/tinker/releases/tag/v1.2.1
[1.2.0]: https://github.com/ishowshao/tinker/releases/tag/v1.2.0
[1.1.0]: https://www.npmjs.com/package/tinker-agent/v/1.1.0
