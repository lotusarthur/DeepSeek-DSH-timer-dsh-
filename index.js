/**
 * Countdown: host half.
 *
 * The conversation countdown is driven by `/countdown <duration>` and exposed
 * to the Client through the `countdown` session projection. While active its
 * task and total duration are part of the model's runtime context; it is never
 * queued as inbox input, so it cannot keep a closing response alive just to
 * deliver a notice. The model reads current state through `countdown_status`
 * instead of receiving periodic reminders. At zero it cancels the active turn.
 * `tool_countdown` arms a one-shot cooperative deadline for the next matching
 * tool dispatch, so a runaway program can be stopped without ending the turn.
 * `subagent_countdown` lets a live parent arm that same wall-clock limit for
 * one running direct child. At zero only the child's turn is cancelled, and
 * the child runtime reports the timeout back to the parent.
 * A conversation countdown ends on its own when the Agent finishes the current
 * turn; it never carries over to interrupt a later turn.
 */
import { randomUUID } from 'node:crypto'

export const name = 'dsh-countdown'
export const inject = ['agents', 'tools', 'sessionProjections']

const COMMAND_NAME = 'countdown'
const PROJECTION_KEY = 'countdown'
const TOOL_NAME = 'tool_countdown'
const STATUS_TOOL_NAME = 'countdown_status'
const COUNTDOWN_TOOL_NAMES = new Set([TOOL_NAME, STATUS_TOOL_NAME])
const CONTEXT_NAME = 'countdown:conversation'
const TOOL_COUNTDOWN_CODE = 'TOOL_COUNTDOWN'
const MIN_DURATION_MS = 1_000
const MAX_DURATION_MS = 24 * 60 * 60 * 1000
const MAX_TOOL_SECONDS = 24 * 60 * 60
const SUBAGENT_TIMEOUT_TOOL_NAME = 'subagent_countdown'

const TOOL_DESCRIPTION = [
  'Arm or clear a time limit for a tool call.',
  "Use action 'arm' immediately before running a tool that may take too long or never terminate, such as a script with an infinite loop.",
  'Call this tool in its own step, then call the target tool in the next step; do not put both calls in the same parallel tool batch.',
  'The limit starts when the next matching tool call starts, applies once, and is discarded when the turn ends.',
  'Pass tool to protect a specific tool; otherwise the next call of any tool other than tool_countdown or countdown_status consumes the limit.',
  'If that call runs longer than the limit, it is interrupted and you regain control to continue the turn.',
  "Use action 'cancel' to clear a limit that has not applied yet. Tools or background processes that ignore cancellation are not guaranteed to stop.",
].join(' ')

const TOOL_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    action: {
      type: 'string',
      enum: ['arm', 'cancel'],
      description: "Action to perform. Defaults to 'arm'.",
    },
    seconds: {
      type: 'number',
      description: "Positive number of seconds, from 1 to 86400. Required when action is 'arm'.",
    },
    tool: {
      type: 'string',
      description: 'Optional tool name to limit, for example "bash" or "pwsh". If omitted, the limit applies to the next tool call other than tool_countdown and countdown_status.',
    },
  },
}

const TOOL_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'seconds', 'tool', 'message'],
  properties: {
    status: { type: 'string', enum: ['armed', 'cleared', 'none'] },
    seconds: { type: 'number' },
    tool: { type: 'string' },
    message: { type: 'string' },
  },
}

const STATUS_TOOL_DESCRIPTION = [
  'Read the active countdown for this conversation, whether the user or a parent agent set it.',
  'Returns whether it is running, elapsed and remaining time, and the total duration.',
  'Call this when the remaining time actually affects your plan, for example before long-running work. Do not call it merely to repeat the total duration that is already in your runtime context.',
  'The countdown ends when the current turn ends and does not carry over to a later turn.',
  'This read-only tool cannot start, extend, shorten, or stop the countdown.',
].join(' ')

const STATUS_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'remainingSeconds', 'totalSeconds', 'elapsedSeconds', 'message'],
  properties: {
    status: { type: 'string', enum: ['inactive', 'running', 'expired'] },
    remainingSeconds: { type: 'number' },
    totalSeconds: { type: 'number' },
    elapsedSeconds: { type: 'number' },
    message: { type: 'string' },
  },
}

const SUBAGENT_TOOL_DESCRIPTION = [
  'Arm or cancel a hard wall-clock limit for one running direct subagent\'s current turn.',
  'Call it after starting the subagent, using the agent name returned by subagent or list_agents.',
  'At zero, the harness interrupts only that subagent\'s turn, and the subagent runtime reports the timeout to the parent.',
  'The limit starts when this tool arms it and is cleared when the subagent turn ends; it never carries over to a later turn.',
  'Only the live direct parent can control the limit. It does not affect the caller or its other subagents.',
].join(' ')

const SUBAGENT_TOOL_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  required: ['action', 'agent'],
  properties: {
    action: {
      type: 'string',
      enum: ['arm', 'cancel'],
      description: 'Arm a new limit, or cancel the one currently armed for this subagent.',
    },
    agent: {
      type: 'string',
      description: 'Full name of a direct subagent in the caller\'s tree, such as "worker-a", or its Session id.',
    },
    seconds: {
      type: 'number',
      description: 'Required when action is "arm". Positive seconds from 1 to 86400; for example, 240 gives the subagent four minutes.',
    },
  },
}

const SUBAGENT_TOOL_OUTPUT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['status', 'agent', 'seconds', 'message'],
  properties: {
    status: { type: 'string', enum: ['armed', 'cancelled', 'none'] },
    agent: { type: 'string' },
    seconds: { type: 'number' },
    message: { type: 'string' },
  },
}

/**
 * Parse a human-entered duration into milliseconds.
 * Plain numbers are seconds; `mm:ss`, `h:mm:ss`, and `1h30m`, `5m`, `90s`
 * forms are accepted, including the Chinese unit words 小时/分钟/秒.
 *
 * @param {unknown} raw - user-entered duration.
 * @returns {number | null} milliseconds, or null when the text is not a duration.
 */
export function parseDurationInput(raw) {
  if (typeof raw !== 'string') return null
  let value = raw.trim().toLowerCase().replace(/[\s_]+/g, '').replace(/：/g, ':')
  if (value === '') return null
  value = value
    .replace(/小时/g, 'h')
    .replace(/分钟/g, 'm')
    .replace(/分/g, 'm')
    .replace(/秒钟/g, 's')
    .replace(/秒/g, 's')

  const clock = /^(?:(\d+):)?(\d{1,2}):(\d{1,2})$/.exec(value)
  if (clock !== null) {
    const hours = clock[1] === undefined ? 0 : Number(clock[1])
    const minutes = Number(clock[2])
    const seconds = Number(clock[3])
    if (minutes >= 60 || seconds >= 60) return null
    const total = (hours * 3600 + minutes * 60 + seconds) * 1000
    return Number.isFinite(total) && total >= 0 ? total : null
  }

  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const seconds = Number(value)
    return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null
  }

  const units = { h: 3600, m: 60, s: 1 }
  const pattern = /(\d+(?:\.\d+)?)(h|m|s)/g
  let cursor = 0
  let totalSeconds = 0
  let matched = false
  let match
  while ((match = pattern.exec(value)) !== null) {
    if (match.index !== cursor) return null
    cursor += match[0].length
    totalSeconds += Number(match[1]) * units[match[2]]
    matched = true
  }
  if (!matched || cursor !== value.length) return null
  const total = Math.round(totalSeconds * 1000)
  return Number.isFinite(total) ? total : null
}

/**
 * Turn the `/countdown` command's raw input into an action.
 * @param {unknown} raw - command raw input.
 * @returns {{ action: 'start', durationMs: number } | { action: 'stop' } | null} parsed action.
 */
export function normalizeChatCommand(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const action = trimmed.toLowerCase()
  if (action === 'stop') return { action: 'stop' }
  const durationMs = parseDurationInput(trimmed)
  if (durationMs === null || durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) return null
  return { action: 'start', durationMs }
}

/**
 * Render a remaining duration as `mm:ss` or `h:mm:ss`.
 * @param {number} ms - milliseconds.
 * @returns {string} compact clock text.
 */
export function formatCountdown(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = value => String(value).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
}

function secondsText(ms) {
  const seconds = ms / 1000
  return Number.isInteger(seconds) ? String(seconds) : String(Number(seconds.toFixed(3)))
}

function countdownContextText(durationMs, setter = 'user') {
  const seconds = secondsText(durationMs)
  if (setter === 'subagent') {
    return `Subagent countdown: your parent agent set a ${formatCountdown(durationMs)} (${seconds} second${seconds === '1' ? '' : 's'}) limit for this turn. At zero, the harness will interrupt your turn. This limit applies only to this turn and does not carry over to a later turn. Call ${STATUS_TOOL_NAME} when the remaining time affects your plan; no periodic reminders are sent.`
  }
  return `Conversation countdown: the user set a ${formatCountdown(durationMs)} (${seconds} second${seconds === '1' ? '' : 's'}) limit. This is the current countdown and replaces any earlier one. At zero, the harness will interrupt the current turn if it is still running. The countdown ends when the current turn ends and does not carry over to a later turn. Call ${STATUS_TOOL_NAME} when the remaining time affects your plan; no periodic reminders are sent.`
}

/**
 * Describe a conversation countdown's state and remaining time.
 * @param {{ durationMs: number, startedAt: number } | null | undefined} active - current countdown, if any.
 * @param {number} [now] - current time in milliseconds.
 * @returns {{ status: 'inactive' | 'running' | 'expired', remainingSeconds: number, totalSeconds: number, elapsedSeconds: number, message: string }} status view.
 */
export function countdownStatus(active, now = Date.now()) {
  if (active === null || active === undefined) {
    return {
      status: 'inactive',
      remainingSeconds: 0,
      totalSeconds: 0,
      elapsedSeconds: 0,
      message: 'No conversation countdown is active.',
    }
  }
  const totalMs = active.durationMs
  const startedAt = active.startedAt
  if (typeof totalMs !== 'number' || typeof startedAt !== 'number' || !Number.isFinite(totalMs)
    || !Number.isFinite(startedAt) || totalMs <= 0) {
    return {
      status: 'inactive',
      remainingSeconds: 0,
      totalSeconds: 0,
      elapsedSeconds: 0,
      message: 'No conversation countdown is active.',
    }
  }
  const eta = startedAt + totalMs
  const remainingMs = Math.max(0, eta - now)
  const elapsedMs = Math.max(0, Math.min(totalMs, now - startedAt))
  const totalSeconds = Math.ceil(totalMs / 1000)
  const remainingSeconds = Math.ceil(remainingMs / 1000)
  const elapsedSeconds = Math.floor(elapsedMs / 1000)
  if (remainingMs <= 0) {
    return {
      status: 'expired',
      remainingSeconds: 0,
      totalSeconds,
      elapsedSeconds: totalSeconds,
      message: 'The conversation countdown has reached zero.',
    }
  }
  const percent = Math.min(100, Math.floor((elapsedMs / totalMs) * 100))
  return {
    status: 'running',
    remainingSeconds,
    totalSeconds,
    elapsedSeconds,
    message: `Conversation countdown: ${formatCountdown(remainingMs)} remaining of ${formatCountdown(totalMs)} (${percent}% elapsed). If the current turn is still running at zero, the harness will interrupt it.`,
  }
}

function toolCountdownResult(armed) {
  const target = armed.tool === undefined ? 'the tool call' : armed.tool
  const message = `Tool countdown expired: ${target} was interrupted after ${armed.seconds} seconds.`
  return {
    content: [{ type: 'text', text: `Error: ${message}` }],
    isError: true,
    error: {
      message,
      info: { name: 'ToolCountdownError', code: TOOL_COUNTDOWN_CODE },
    },
  }
}

/** Session projection folded from `/countdown` command events. */
export const countdownProjection = {
  key: PROJECTION_KEY,
  stateVersion: 4,
  stateSchema: { parse: value => value },
  init: () => ({ preference: null, active: null, inTurn: false, pending: {} }),
  apply(state, event) {
    if (event.type === 'turn/start') {
      if (state.preference !== null && state.preference !== undefined) {
        return {
          ...state,
          inTurn: true,
          active: { durationMs: state.preference, startedAt: event.time },
        }
      }
      if (state.inTurn === true) return state
      return { ...state, inTurn: true, active: null }
    }
    if (event.type === 'turn/end') {
      if (state.inTurn !== true && (state.active === null || state.active === undefined)) return state
      return { ...state, inTurn: false, active: null }
    }
    if (event.type === 'command/run' && event.data?.name === COMMAND_NAME) {
      const action = normalizeChatCommand(event.data.args ?? '')
      if (action === null) return state
      const pending = state.pending ?? {}
      return { ...state, pending: { ...pending, [event.data.commandId]: action } }
    }
    if (event.type === 'command/done') {
      const pending = state.pending ?? {}
      const action = pending[event.data.commandId]
      if (action === undefined) return state
      const nextPending = { ...pending }
      delete nextPending[event.data.commandId]
      if (event.data.kind !== 'success') return { ...state, pending: nextPending }
      if (action.action === 'stop') {
        return { ...state, pending: nextPending, active: null, preference: null }
      }
      const preference = action.durationMs
      if (state.inTurn === true) {
        return {
          ...state,
          pending: nextPending,
          preference,
          active: { durationMs: preference, startedAt: event.time },
        }
      }
      return {
        ...state,
        pending: nextPending,
        preference,
        active: null,
      }
    }
    return state
  },
  wire: {
    viewSchema: { parse: value => value },
    view: state => state.active !== null && state.active !== undefined
      ? state.active
      : state.preference !== null && state.preference !== undefined
        ? { durationMs: state.preference, armed: true }
        : null,
  },
}

/**
 * Install the timer command, timer/status tools, per-tool deadline wrapper,
 * runtime-context entry, and the Client-visible countdown projection.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - host plugin context.
 */
export async function apply(ctx) {
  const projection = await ctx.sessionProjections.register(countdownProjection)

  /** @type {Map<string, { durationMs: number, startedAt: number, endsAt: number, timeout: ReturnType<typeof setTimeout>, source: 'conversation' | 'subagent', ownerSessionId?: string, agentName?: string }>} */
  const chatTimers = new Map()
  /** @type {Map<string, { seconds: number, durationMs: number, tool: string | undefined, armedAt: number }>} */
  const armedToolCountdowns = new Map()
  /** @type {Set<() => void>} */
  const activeToolDeadlines = new Set()
  let disposed = false

  const warn = (message, error) => {
    try {
      ctx.logger?.warn?.(`dsh-countdown: ${message}`, error)
    } catch {
      // Logging must never break timer cleanup or cancellation.
    }
  }

  function clearChatTimer(sessionId) {
    const entry = chatTimers.get(sessionId)
    if (entry === undefined) return
    chatTimers.delete(sessionId)
    clearTimeout(entry.timeout)
  }

  function onExpire(sessionId, entry) {
    if (disposed || chatTimers.get(sessionId) !== entry) return
    chatTimers.delete(sessionId)
    clearTimeout(entry.timeout)
    const agent = ctx.agents.get(sessionId)
    if (agent === undefined || agent.status !== 'running') return
    try {
      // Default cancellation clears pending inbox work and aborts the active
      // turn or tool call. This is the "force stop" the countdown promises.
      agent.cancel({ kind: 'hook', reason: 'countdown elapsed' })
    } catch (error) {
      warn('could not interrupt the active turn', error)
      return
    }
    if (entry.source === 'subagent') notifySubagentTimeout(sessionId, entry)
  }

  function notifySubagentTimeout(sessionId, entry) {
    const parent = entry.ownerSessionId === undefined ? undefined : ctx.agents.get(entry.ownerSessionId)
    if (parent === undefined) return
    const name = entry.agentName ?? sessionId
    const limit = formatCountdown(entry.durationMs)
    const summary = `Subagent ${name} timed out after ${limit}.`
    const message = {
      id: randomUUID(),
      role: 'user',
      content: [{
        type: 'text',
        text: `Subagent timeout: ${name} did not finish within its ${limit} countdown limit. Its current turn was interrupted; the task is not complete.`,
      }],
      source: {
        kind: 'subagent-timeout',
        form: 'notice',
        summary,
        senderSessionId: sessionId,
        stopReason: 'aborted',
      },
    }
    try {
      // Steer a busy parent at its next step; wake an idle parent as a new turn.
      if (parent.status === 'running') parent.steer(message)
      else parent.followup(message)
    } catch (error) {
      warn('could not notify the subagent parent about the timeout', error)
    }
  }

  function scheduleChatTimer(sessionId, durationMs, startedAt, source = 'conversation', ownerSessionId, agentName) {
    const now = Date.now()
    const endsAt = startedAt + durationMs
    if (!Number.isFinite(durationMs) || durationMs < MIN_DURATION_MS || durationMs > MAX_DURATION_MS) return null
    if (!Number.isFinite(startedAt) || endsAt <= now) return null
    if (chatTimers.has(sessionId)) clearChatTimer(sessionId)

    const entry = {
      durationMs,
      startedAt,
      endsAt,
      timeout: undefined,
      source,
      ownerSessionId,
      agentName,
    }
    entry.timeout = setTimeout(() => onExpire(sessionId, entry), endsAt - now)
    chatTimers.set(sessionId, entry)
    return entry
  }

  function restoreChatTimer(sessionId) {
    if (disposed || chatTimers.has(sessionId)) return
    const agent = ctx.agents.get(sessionId)
    if (agent === undefined) return
    let state
    try {
      state = projection.stateOf(agent.session)
    } catch (error) {
      warn('could not read the countdown projection', error)
      return
    }
    const active = state?.active
    if (active !== null && active !== undefined) {
      if (typeof active.startedAt !== 'number' || typeof active.durationMs !== 'number') return
      scheduleChatTimer(sessionId, active.durationMs, active.startedAt)
      return
    }
  }

  // Runtime context reaches the next model request without queuing inbox input,
  // so it cannot keep a closing response/turn alive just to deliver a notice.
  ctx.inject(['systemPrompt'], (promptCtx) => {
    promptCtx.systemPrompt.context({
      name: CONTEXT_NAME,
      order: 125,
      required: true,
      interpolate: false,
      text: ({ agent }) => {
        if (agent === undefined) return ''
        const timer = chatTimers.get(agent.session.id)
        return timer === undefined ? '' : countdownContextText(timer.durationMs, timer.source === 'subagent' ? 'subagent' : 'user')
      },
    })
  })

  ctx.inject(['commands'], (commandCtx) => {
    commandCtx.commands.register({
      name: COMMAND_NAME,
      description: 'Start or stop a conversation countdown',
      input: { hint: '[<duration>|stop]' },
      handler: ({ agent, rawInput }) => {
        const command = normalizeChatCommand(rawInput)
        if (command === null) {
          return {
            kind: 'error',
            text: 'Usage: /countdown <seconds|5m|1h30m> or /countdown stop. Accepted range: 1 second to 24 hours.',
          }
        }
        if (command.action === 'stop') {
          clearChatTimer(agent.session.id)
          return { kind: 'success', text: 'Countdown stopped.' }
        }
        if (agent.status === 'running') {
          const entry = scheduleChatTimer(agent.session.id, command.durationMs, Date.now())
          if (entry === null) return { kind: 'error', text: 'Countdown could not be started.' }
          return {
            kind: 'success',
            text: `Countdown set for ${formatCountdown(command.durationMs)}. If the current turn is still running at zero, it will be interrupted.`,
          }
        }
        clearChatTimer(agent.session.id)
        return {
          kind: 'success',
          text: `Countdown set for ${formatCountdown(command.durationMs)}. It starts when you send the next message.`,
        }
      },
    })
  })

  const toolDefinition = {
    name: TOOL_NAME,
    host: 'independent',
    description: TOOL_DESCRIPTION,
    parameters: TOOL_PARAMETERS,
    output: {
      schema: TOOL_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new Error(`${TOOL_NAME} requires a calling agent`)
      if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        throw new Error(`${TOOL_NAME} arguments must be an object`)
      }
      const action = args.action === undefined ? 'arm' : args.action
      if (action === 'cancel') {
        const hadLimit = armedToolCountdowns.delete(agent.session.id)
        return {
          status: hadLimit ? 'cleared' : 'none',
          seconds: 0,
          tool: '',
          message: hadLimit ? 'Armed tool countdown cleared.' : 'No tool countdown was armed.',
        }
      }
      if (action !== 'arm') throw new Error(`${TOOL_NAME}: action must be "arm" or "cancel"`)
      const seconds = args.seconds
      if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 1 || seconds > MAX_TOOL_SECONDS) {
        throw new Error(`${TOOL_NAME}: seconds must be a number from 1 to ${MAX_TOOL_SECONDS}`)
      }
      let target = ''
      if (args.tool !== undefined) {
        if (typeof args.tool !== 'string' || args.tool.trim() === '') {
          throw new Error(`${TOOL_NAME}: tool must be a non-empty tool name when provided`)
        }
        target = args.tool.trim()
      }
      armedToolCountdowns.set(agent.session.id, {
        seconds,
        durationMs: Math.round(seconds * 1000),
        tool: target === '' ? undefined : target,
        armedAt: Date.now(),
      })
      return {
        status: 'armed',
        seconds,
        tool: target,
        message: `Tool countdown armed: the next ${target === '' ? 'tool call' : `call to ${target}`} will be interrupted after ${seconds} seconds. Call ${target === '' ? 'the tool to protect' : target} next.`,
      }
    },
  }
  ctx.effect(() => ctx.tools.register(toolDefinition), 'dsh-countdown: tool')

  const statusToolDefinition = {
    name: STATUS_TOOL_NAME,
    host: 'independent',
    description: STATUS_TOOL_DESCRIPTION,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {},
    },
    isConcurrencySafe: () => true,
    output: {
      schema: STATUS_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(_args, exec) {
      const agent = exec.agent
      if (agent === undefined) throw new Error(`${STATUS_TOOL_NAME} requires a calling agent`)
      const timer = chatTimers.get(agent.session.id)
      return countdownStatus(
        timer === undefined ? null : { durationMs: timer.durationMs, startedAt: timer.startedAt },
        Date.now(),
      )
    },
  }
  ctx.effect(() => ctx.tools.register(statusToolDefinition), 'dsh-countdown: status tool')

  const subagentToolDefinition = {
    name: SUBAGENT_TIMEOUT_TOOL_NAME,
    host: 'independent',
    description: SUBAGENT_TOOL_DESCRIPTION,
    parameters: SUBAGENT_TOOL_PARAMETERS,
    output: {
      schema: SUBAGENT_TOOL_OUTPUT_SCHEMA,
      render: (_args, value) => [{ type: 'text', text: value.message }],
    },
    async execute(args, exec) {
      const caller = exec.agent
      if (caller === undefined) throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME} requires a calling agent`)
      if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME} arguments must be an object`)
      }
      const action = args.action
      if (action !== 'arm' && action !== 'cancel') {
        throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME}: action must be "arm" or "cancel"`)
      }
      if (typeof args.agent !== 'string' || args.agent.trim() === '') {
        throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME}: agent must be a non-empty name or Session id`)
      }
      const subagents = ctx.get('subagents')
      if (subagents === undefined) {
        throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME} requires the subagent runtime`)
      }

      const reference = args.agent.trim()
      const targetId = await subagents.resolveName(caller, reference, exec.signal)
      if (targetId === caller.id) {
        throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME} cannot target the calling agent itself`)
      }
      // Resolve by name inside the tree, then authorize against the durable
      // catalog rather than accepting an arbitrary live Session id.
      const descendants = await subagents.listDescendants(caller.id, exec.signal)
      const directChild = descendants.some(row => row.kind === 'child' && row.id === targetId && row.depth === 1)
      if (!directChild) {
        throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME}: "${reference}" is not a direct subagent of the caller`)
      }

      if (action === 'cancel') {
        const active = chatTimers.get(targetId)
        if (active?.source !== 'subagent') {
          return {
            status: 'none',
            agent: reference,
            seconds: 0,
            message: `No parent-armed countdown is active for subagent ${reference}.`,
          }
        }
        clearChatTimer(targetId)
        return {
          status: 'cancelled',
          agent: reference,
          seconds: 0,
          message: `Subagent countdown cancelled for ${reference}; its running turn was not stopped.`,
        }
      }

      const target = ctx.agents.get(targetId)
      if (target === undefined || target.status !== 'running') {
        throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME}: subagent "${reference}" is not running`)
      }
      const seconds = args.seconds
      if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 1 || seconds > MAX_TOOL_SECONDS) {
        throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME}: seconds must be a number from 1 to ${MAX_TOOL_SECONDS}`)
      }
      const active = chatTimers.get(targetId)
      if (active !== undefined && active.source !== 'subagent') {
        throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME}: subagent "${reference}" has a user-controlled countdown; it was not replaced`)
      }
      const entry = scheduleChatTimer(
        targetId, Math.round(seconds * 1000), Date.now(), 'subagent', caller.id, reference,
      )
      if (entry === null) throw new Error(`${SUBAGENT_TIMEOUT_TOOL_NAME}: countdown could not be armed`)
      return {
        status: 'armed',
        agent: reference,
        seconds,
        message: `Subagent countdown armed for ${reference}: ${formatCountdown(entry.durationMs)} from now. If its current turn is still running at zero, only that subagent will be interrupted and its parent will receive a timeout notice.`,
      }
    },
  }
  ctx.inject(['subagents'], (subagentCtx) => {
    subagentCtx.effect(
      () => subagentCtx.tools.register(subagentToolDefinition),
      'dsh-countdown: subagent timeout tool',
    )
  })

  async function aroundTool(exec, next) {
    const agent = exec.agent
    if (agent === undefined) return next()
    const sessionId = agent.session.id
    const armed = armedToolCountdowns.get(sessionId)
    if (armed === undefined) return next()
    if (armed.tool === undefined && COUNTDOWN_TOOL_NAMES.has(exec.name)) return next()
    if (armed.tool !== undefined && armed.tool !== exec.name) return next()
    if (exec.signal.aborted) return next()

    armedToolCountdowns.delete(sessionId)
    const controller = new AbortController()
    const upstream = exec.signal
    const forwardAbort = () => {
      if (!controller.signal.aborted) controller.abort(upstream.reason)
    }
    if (upstream.aborted) forwardAbort()
    else upstream.addEventListener('abort', forwardAbort, { once: true })

    let expired = false
    const timeout = setTimeout(() => {
      expired = true
      controller.abort(new Error(`tool countdown expired after ${armed.seconds}s`))
    }, armed.durationMs)
    const release = () => {
      clearTimeout(timeout)
      upstream.removeEventListener('abort', forwardAbort)
      activeToolDeadlines.delete(release)
    }
    activeToolDeadlines.add(release)
    exec.signal = controller.signal

    try {
      const result = await next()
      return expired ? toolCountdownResult(armed) : result
    } catch (error) {
      if (expired) return toolCountdownResult(armed)
      throw error
    } finally {
      release()
      exec.signal = upstream
    }
  }

  ctx.on('tools/execute', aroundTool)
  ctx.on('session/event', (session, event) => {
    if (event.type === 'turn/start') {
      let state
      try {
        state = projection.stateOf(session)
      } catch (error) {
        warn('could not read the countdown preference', error)
        return
      }
      const preference = state?.preference
      if (typeof preference === 'number' && preference > 0) {
        scheduleChatTimer(session.id, preference, event.time)
      }
      return
    }
    if (event.type !== 'turn/end') return
    armedToolCountdowns.delete(session.id)
    clearChatTimer(session.id)
  })
  ctx.on('session/disposed', (session) => {
    clearChatTimer(session.id)
    armedToolCountdowns.delete(session.id)
  })
  ctx.on('agent/disposed', ({ agent }) => {
    armedToolCountdowns.delete(agent.id)
  })
  ctx.on('agent/created', ({ agent }) => {
    restoreChatTimer(agent.session.id)
  })

  ctx.effect(() => () => {
    disposed = true
    for (const sessionId of [...chatTimers.keys()]) clearChatTimer(sessionId)
    for (const release of [...activeToolDeadlines]) release()
    activeToolDeadlines.clear()
    armedToolCountdowns.clear()
  }, 'dsh-countdown: release timers')

  for (const agent of ctx.agents.list()) restoreChatTimer(agent.session.id)
}
