# Countdown

[中文](#中文)

Adds a countdown control to the DeepSeek Harness composer tool row, beside the
permission and model controls. It is installed as a DSH bundle.

## Conversation countdown

- Click the alarm-clock **Timer** control in the composer row. Type a duration
  such as `90`, `5m`, or `1h30m`, or pick one of the one-click presets.
- The control shows the remaining time while the timer is running. At zero the
  harness cancels the active turn, including any running tool call, and clears
  the queued inbox. The session itself remains available for later messages.
- The countdown belongs to the current or next working period. When the current
  turn ends (completed, stopped, or failed), the countdown ends automatically.
  If no turn is running at zero, nothing is interrupted and the UI simply
  returns to rest. It never carries over to interrupt a later turn.
- While a countdown is active, its task and total duration are included in the
  model's runtime context. This is normal prompt context, not inbox input, so it
  cannot reopen a closing response or keep a turn alive just to deliver a
  notice; it also cannot affect a request that is already streaming. Replacing
  the timer changes the duration in that context; cancelling it or reaching
  zero removes the context from the next model request.
- The model can call `countdown_status` at any time to read whether the
  countdown is running, its elapsed and remaining time, and its total duration.
  There are no automatic quarter-time notices, so the timer never creates a
  reminder turn by itself. Each status check is a model-chosen tool call and
  adds one tool step.
- The slash command `/countdown <duration>` starts a timer and
  `/countdown stop` stops it. A new countdown replaces the old one.
- The timer options show which action will happen: starting while a timer is
  running replaces it, and cancelling the timer never stops the current AI
  response.
- The last chosen tier is remembered and reused automatically for later turns
  in that session: choosing 30 seconds means later turns start with 30 seconds
  without another selection; choosing **No timer** (or cancelling) means later
  turns have no countdown. A new session starts with no timer.
- While the AI is idle, choosing a duration arms the countdown without starting
  it. The panel shows a Ready state; the countdown begins at DSH's own turn
  start when the next message is sent. Choosing a duration while the AI is
  already running starts the limit immediately.
- Replacing or cancelling a countdown adds no inbox input, so neither action can
  extend the current turn. The panel updates immediately, and the model sees
  the new state through its next runtime-context snapshot or
  `countdown_status`.

## Per-tool countdown

The model can call `tool_countdown` with action `arm` before a tool call that
may run too long or never terminate. The limit starts only when the next
matching tool call starts, applies once, and is discarded when that turn ends.
When it expires, only that tool call is cancelled; the model receives an error
result and continues the same turn.

- `tool` optionally restricts the deadline to one tool name, for example
  `bash` or `pwsh`. Without it, the deadline applies to the next tool call other
  than `tool_countdown` or `countdown_status`.
- The model should arm the limit in one step and invoke the target tool in a
  later step, not in the same parallel tool batch.
- `action: "cancel"` clears an armed limit that has not applied yet.
- This relies on the tool honoring its cancellation signal. The built-in bash
  and pwsh tools do; a tool or child process that ignores cancellation can
  outlive the deadline.

## Notes

- The conversation countdown is stored in the session command log, so an
  unexpired countdown is restored when its live agent is recreated. The
  per-tool limit is process-local and lasts only for the current turn.
- A restored countdown is again included in the model's runtime context while
  it remains active; the model can call `countdown_status` to read remaining
  time.
- The plugin registers the `/countdown` command, the `countdown_status` status
  tool, the `tool_countdown` tool, a `tools/execute` timeout wrapper, and the
  `countdown` session projection. It reads no files and sends no data
  elsewhere.
- Turning the plugin off removes the timer control, the command, both tools, the
  timer deadline wrapper, and the runtime-context entry. Previously admitted
  runtime-context snapshots remain in the session history.

## 中文

本插件在 DSH 输入栏的工具行中加入倒计时入口，位置与权限、模型选择等控件同一行。

### 对话倒计时

- 点击输入栏中的闹钟 **计时** 控件，输入 `90`、`5m`、`1h30m` 等时长，或一键选择预设。
- 倒计时进行时控件显示剩余时间。归零时 DSH 会中断当前回合（包括正在运行的工具调用），并清空排队中的输入；会话仍然保留，可继续发送消息。
- 倒计时属于当前或下一次工作时段：当前回合结束时（完成、停止或失败）倒计时会自动结束；如果归零时没有回合在运行，则不会中断任何内容，界面只回到未计时状态。已结束回合的倒计时不会延续去打断之后的回合。
- 倒计时进行期间，计时任务和总时长会包含在模型的运行上下文中。它是正常的提示上下文，不是收件箱输入，因此不能为了送达提示而重新打开正在收尾的回复或让当前回合继续；也无法影响已经开始流式生成的请求。替换倒计时会改变上下文中的时长；取消计时或计时归零后，下一个模型请求将不再包含该上下文。
- 模型可以随时调用 `countdown_status` 查询倒计时是否在运行、已用时间、剩余时间和总时长。插件不再在 1/4、1/2、3/4 时自动注入提示，因此计时器不会自动制造提醒回合；每次状态查询都是模型主动发起的一次工具调用，会增加一个工具步骤。
- 也可以使用命令 `/countdown <时长>` 启动，使用 `/countdown stop` 停止。新的倒计时会替换旧倒计时。
- 计时面板会标明当前动作：运行中开始新计时会替换旧计时；“取消计时”只取消计时，不会中止正在进行的 AI 回复。
- 上一次选择的档位会被记住，并在该会话的后续回合自动复用：选择 30 秒后，后续回合无需再次选择就会自动使用 30 秒；选择“不计时”（或取消计时）后，后续回合不再计时。新会话初始为不计时。
- AI 空闲时选择时长只会准备倒计时，不会立刻开始；面板会显示“待发”，在你发送下一条消息、DSH 回合开始时才启动。AI 正在回答时选择时长则立即开始计时。
- 替换或取消倒计时都不会写入收件箱输入，因此不会让当前回合变长。面板会立即更新；模型可通过下一次运行上下文快照或 `countdown_status` 读到新状态。

### 工具调用倒计时

模型可以在运行可能过久或死循环的工具调用前，调用 `tool_countdown` 的 `arm` 动作。
时限从下一个匹配的工具调用真正开始时才计时，只生效一次，并在回合结束时丢弃。
到期后只取消那一次工具调用，模型收到错误结果后可以继续同一回合。

- `tool` 可选，用于限定某个工具名（如 `bash`、`pwsh`）；省略时作用于除 `tool_countdown`、`countdown_status` 外的下一次工具调用。
- 模型应先在单独一步中设置时限，再在后续一步调用目标工具，不要和工具调用放在同一并行批次中。
- `action: "cancel"` 可清除尚未生效的时限。
- 该功能依赖工具响应取消信号。内置的 bash、pwsh 工具会响应；忽略取消信号的工具或子进程可能超过时限继续运行。

### 说明

- 对话倒计时记录在会话命令日志中，因此未到期的倒计时会在对应活动代理重新创建时恢复。工具调用时限是进程内状态，只在当前回合有效。
- 恢复的倒计时在保持活动期间会重新包含在模型运行上下文中；模型可以调用 `countdown_status` 读取剩余时间。
- 插件注册 `/countdown` 命令、`countdown_status` 查询工具、`tool_countdown` 工具、`tools/execute` 超时包装，以及 `countdown` 会话投影。它不读取文件，也不向外部发送数据。
- 关闭插件会移除倒计时控件、命令、两个工具、超时包装和运行上下文条目；已经写入会话历史的运行上下文快照会保留。
