window.__ModuleLoader__.load({
  id: '@local/dsh-countdown',
  factory(require) {
    const React = require('react')
    const {
      useCallback,
      useEffect,
      useId,
      useRef,
      useState,
    } = React
    const h = React.createElement

    const NS = 'countdown'
    const MIN_DURATION_MS = 1_000
    const MAX_DURATION_MS = 24 * 60 * 60 * 1000
    const PRESETS = [
      { id: 'off', seconds: null, key: 'preset.off' },
      { id: '30s', seconds: 30, key: 'preset.30s' },
      { id: '1m', seconds: 60, key: 'preset.1m' },
      { id: '3m', seconds: 180, key: 'preset.3m' },
      { id: '5m', seconds: 300, key: 'preset.5m' },
      { id: '10m', seconds: 600, key: 'preset.10m' },
      { id: '15m', seconds: 900, key: 'preset.15m' },
      { id: '30m', seconds: 1800, key: 'preset.30m' },
      { id: '1h', seconds: 3600, key: 'preset.1h' },
    ]

    const ZH = {
      'trigger.label': '计时',
      'trigger.aria': '打开倒计时选项',
      'trigger.ariaRunning': '倒计时正在运行，打开选项',
      'trigger.armed': '待发 {time}',
      'trigger.ariaArmed': '倒计时已准备，发送消息后开始；打开选项',
      'panel.title': '倒计时',
      'panel.aria': '倒计时选项',
      'status.remaining': '剩余 {time}',
      'status.armed': '发送消息后开始',
      'action.cancel': '取消计时',
      'action.cancelHint': '取消计时并设为不计时；不会中止当前回复。',
      'input.label': '自定义时长（数字按秒）',
      'input.placeholder': '90、5m、1h30m',
      'input.submit': '开始',
      'input.submit.replace': '替换',
      'input.submit.busy': '处理中…',
      'quick.title': '快速选择',
      'quick.title.running': '替换为',
      'preset.off': '不计时',
      'preset.30s': '30 秒',
      'preset.1m': '1 分钟',
      'preset.3m': '3 分钟',
      'preset.5m': '5 分钟',
      'preset.10m': '10 分钟',
      'preset.15m': '15 分钟',
      'preset.30m': '30 分钟',
      'preset.1h': '1 小时',
      'hint': '所选档位会被记住并自动用于后续回合；若 AI 暂未运行，会在发送下一条消息时开始。归零时中断正在运行的回合。',
      'error.empty': '请输入时长。',
      'error.invalid': '请输入 1 秒到 24 小时之间的时长，例如 90、5m 或 1h30m。',
      'error.commandFailed': '倒计时操作失败：{message}',
      'announce.started': '倒计时已设置',
      'announce.stopped': '倒计时已取消，设为不计时',
      'announce.finished': '倒计时结束',
    }

    const EN = {
      'trigger.label': 'Timer',
      'trigger.aria': 'Open countdown options',
      'trigger.ariaRunning': 'Countdown running, open options',
      'trigger.armed': 'Ready {time}',
      'trigger.ariaArmed': 'Countdown ready, starts when you send a message; open options',
      'panel.title': 'Countdown',
      'panel.aria': 'Countdown options',
      'status.remaining': '{time} remaining',
      'status.armed': 'Starts when you send a message',
      'action.cancel': 'Cancel timer',
      'action.cancelHint': 'Cancels the timer and remembers no timer for later turns; it does not stop the current response.',
      'input.label': 'Custom duration (plain number = seconds)',
      'input.placeholder': '90, 5m, 1h30m',
      'input.submit': 'Start',
      'input.submit.replace': 'Replace',
      'input.submit.busy': 'Working…',
      'quick.title': 'Quick picks',
      'quick.title.running': 'Replace with',
      'preset.off': 'No timer',
      'preset.30s': '30 seconds',
      'preset.1m': '1 minute',
      'preset.3m': '3 minutes',
      'preset.5m': '5 minutes',
      'preset.10m': '10 minutes',
      'preset.15m': '15 minutes',
      'preset.30m': '30 minutes',
      'preset.1h': '1 hour',
      'hint': 'The chosen tier is remembered and reused for later turns; if the AI is idle, it starts when you send your next message. At zero, the running turn is interrupted.',
      'error.empty': 'Enter a duration.',
      'error.invalid': 'Enter a duration from 1 second to 24 hours, for example 90, 5m, or 1h30m.',
      'error.commandFailed': 'Countdown failed: {message}',
      'announce.started': 'Countdown set',
      'announce.stopped': 'Countdown cleared; no timer for later turns',
      'announce.finished': 'Countdown finished',
    }

    const CSS = `
.dsh-cd-root {
  display: inline-flex;
  align-items: center;
  min-width: 0;
}
.dsh-cd-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.dsh-cd-trigger {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 4px;
  height: 28px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}
.dsh-cd-trigger-label {
  font-variant-numeric: tabular-nums;
}
.dsh-cd-trigger[data-active="true"] {
  color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary));
  background: var(--dsw-alias-state-business-tertiary, color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 10%, transparent));
}
.dsh-cd-trigger:disabled {
  opacity: 0.55;
  cursor: default;
}
.dsh-cd-trigger:focus-visible,
.dsh-cd-option:focus-visible,
.dsh-cd-cancel:focus-visible,
.dsh-cd-start:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)));
}
.dsh-cd-icon {
  display: block;
  flex: 0 0 auto;
}
.dsh-cd-panel {
  position: fixed;
  z-index: 1100;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 310px;
  max-width: calc(100vw - 24px);
  max-height: 460px;
  padding: 12px;
  border: 0;
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-specific-menu, var(--dsw-alias-bg-overlay));
  backdrop-filter: var(--dsw-menu-backdrop-filter, none);
  --dsw-elevation-stroke-color: var(--dsw-alias-border-l1);
  box-shadow: var(--dsw-elevation-prominent, 0 10px 30px color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent));
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
  overflow-y: auto;
  overscroll-behavior: contain;
  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2, var(--dsw-alias-scrollbar-bg-l1));
  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2, var(--dsw-alias-scrollbar-hover-l1));
}
.dsh-cd-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 20px;
}
.dsh-cd-title {
  font-weight: 600;
}
.dsh-cd-status {
  color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary));
  font-variant-numeric: tabular-nums;
  font-weight: 500;
}
.dsh-cd-cancel {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.dsh-cd-cancel-hint {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-cd-cancel:disabled,
.dsh-cd-start:disabled,
.dsh-cd-option:disabled {
  opacity: 0.55;
  cursor: default;
}
.dsh-cd-form {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.dsh-cd-label {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-cd-input-row {
  display: flex;
  align-items: stretch;
  gap: 6px;
}
.dsh-cd-input {
  box-sizing: border-box;
  flex: 1 1 auto;
  min-width: 0;
  height: 36px;
  padding: 0 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-sm, 8px);
  outline: none;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
}
.dsh-cd-input::placeholder {
  color: var(--dsw-alias-label-secondary);
  opacity: 0.8;
}
.dsh-cd-input:focus {
  border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary));
  box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)));
}
.dsh-cd-input:disabled {
  opacity: 0.6;
}
.dsh-cd-start {
  flex: 0 0 auto;
  height: 36px;
  padding: 0 12px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 8px);
  background: var(--dsw-alias-brand-primary);
  color: var(--dsw-alias-bg-base);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.dsh-cd-quick-title {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-cd-quick {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 -4px;
  padding: 0 4px;
}
.dsh-cd-option {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  gap: 8px;
  width: 100%;
  height: 34px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm, 8px);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 20px;
  text-align: left;
  cursor: pointer;
}
.dsh-cd-option-icon {
  color: var(--dsw-alias-label-secondary);
}
.dsh-cd-hint {
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
.dsh-cd-error {
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 18px;
  word-break: break-word;
}
@media (hover: hover) {
  .dsh-cd-trigger:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent));
  }
  .dsh-cd-trigger[data-active="true"]:hover:not(:disabled) {
    background: color-mix(in srgb, var(--dsw-alias-state-business-tertiary, transparent), var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 6%);
  }
  .dsh-cd-cancel:hover:not(:disabled),
  .dsh-cd-option:hover:not(:disabled) {
    background: var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, var(--dsw-alias-label-primary) 7%, transparent));
  }
  .dsh-cd-start:hover:not(:disabled) {
    background: color-mix(in srgb, var(--dsw-alias-brand-primary) 86%, var(--dsw-alias-bg-base));
  }
}
@container (max-width: 460px) {
  .dsh-cd-trigger[data-active="false"] {
    padding: 0 6px;
  }
  .dsh-cd-trigger[data-active="false"] .dsh-cd-trigger-label {
    display: none;
  }
}
`

    function parseDurationInput(raw) {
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

    function normalizeDurationInput(raw) {
      const durationMs = parseDurationInput(raw)
      return durationMs !== null && durationMs >= MIN_DURATION_MS && durationMs <= MAX_DURATION_MS
        ? durationMs
        : null
    }

    function formatRemaining(ms) {
      const total = Math.max(0, Math.ceil(ms / 1000))
      const hours = Math.floor(total / 3600)
      const minutes = Math.floor((total % 3600) / 60)
      const seconds = total % 60
      const pad = value => String(value).padStart(2, '0')
      return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${pad(minutes)}:${pad(seconds)}`
    }

    function AlarmIcon(props) {
      const className = props.className === undefined
        ? 'dsh-cd-icon'
        : `dsh-cd-icon ${props.className}`
      return h(
        'svg',
        {
          className,
          width: 16,
          height: 16,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          focusable: 'false',
        },
        h('circle', { cx: 12, cy: 13, r: 8 }),
        h('path', { d: 'M5 3 2 6' }),
        h('path', { d: 'm22 6-3-3' }),
        h('path', { d: 'M6.38 18.7 4 21' }),
        h('path', { d: 'M17.64 18.67 20 21' }),
        h('path', { d: 'M12 9v4l2 2' }),
      )
    }

    function HistoryIcon(props) {
      const className = props.className === undefined
        ? 'dsh-cd-icon'
        : `dsh-cd-icon ${props.className}`
      return h(
        'svg',
        {
          className,
          width: 14,
          height: 14,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.8,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          focusable: 'false',
        },
        h('circle', { cx: 12, cy: 12, r: 8 }),
        h('path', { d: 'M12 7.5V12l3 1.8' }),
      )
    }

    function CloseIcon(props) {
      const className = props.className === undefined
        ? 'dsh-cd-icon'
        : `dsh-cd-icon ${props.className}`
      return h(
        'svg',
        {
          className,
          width: 14,
          height: 14,
          viewBox: '0 0 16 16',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinecap: 'round',
          'aria-hidden': true,
          focusable: 'false',
        },
        h('path', { d: 'M4 4l8 8M12 4l-8 8' }),
      )
    }

    function CountdownSeat(props) {
      const {
        useProjection,
        useDocumentPortal,
        useMobile,
        runCountdown,
        t,
      } = props
      const Portal = useDocumentPortal()
      const mobile = useMobile()
      const active = useProjection('countdown')
      const armed = active !== null && active !== undefined && active.armed === true
        && typeof active.durationMs === 'number' && active.durationMs > 0
      const armedDurationMs = armed ? active.durationMs : null
      const activeStartedAt = !armed && active !== null && active !== undefined && typeof active.startedAt === 'number'
        ? active.startedAt
        : null
      const activeDurationMs = !armed && active !== null && active !== undefined && typeof active.durationMs === 'number' && active.durationMs > 0
        ? active.durationMs
        : null
      const endsAt = activeStartedAt !== null && activeDurationMs !== null
        ? activeStartedAt + activeDurationMs
        : null

      const [now, setNow] = useState(() => Date.now())
      const [open, setOpen] = useState(false)
      const [input, setInput] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState(null)
      const [announcement, setAnnouncement] = useState('')
      const [position, setPosition] = useState({
        left: 12,
        top: null,
        bottom: 72,
        maxHeight: 460,
        placement: 'top',
      })
      const triggerRef = useRef(null)
      const panelRef = useRef(null)
      const inputRef = useRef(null)
      const aliveRef = useRef(true)
      const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
      const panelId = `dsh-cd-panel-${uid}`
      const inputId = `dsh-cd-input-${uid}`

      useEffect(() => {
        aliveRef.current = true
        return () => {
          aliveRef.current = false
        }
      }, [])

      useEffect(() => {
        if (endsAt === null) return undefined
        let interval
        const finish = () => {
          window.clearInterval(interval)
          setNow(Date.now())
          setAnnouncement(t('announce.finished'))
        }
        const tick = () => {
          const current = Date.now()
          setNow(current)
          if (current >= endsAt) finish()
        }
        interval = window.setInterval(tick, 250)
        tick()
        return () => window.clearInterval(interval)
      }, [endsAt, t])

      const updatePosition = useCallback(() => {
        const trigger = triggerRef.current
        if (trigger === null) return
        const rect = trigger.getBoundingClientRect()
        const viewportWidth = window.innerWidth
        const viewportHeight = window.innerHeight
        const panelWidth = 310
        const edge = 12
        const gap = 8
        const above = rect.top - gap - edge
        const below = viewportHeight - rect.bottom - gap - edge
        const placement = above >= 220 || above >= below ? 'top' : 'bottom'
        const available = placement === 'top' ? above : below
        const maxHeight = Math.max(140, Math.min(460, available))
        const left = Math.min(
          Math.max(edge, rect.left),
          Math.max(edge, viewportWidth - panelWidth - edge),
        )
        const next = placement === 'top'
          ? {
            left,
            top: null,
            bottom: Math.max(edge, viewportHeight - rect.top + gap),
            maxHeight,
            placement,
          }
          : {
            left,
            top: Math.max(edge, rect.bottom + gap),
            maxHeight,
            placement,
          }
        setPosition(previous => (
          previous.left === next.left
          && previous.top === next.top
          && previous.bottom === next.bottom
          && previous.maxHeight === next.maxHeight
          && previous.placement === next.placement
            ? previous
            : next
        ))
      }, [])

      useEffect(() => {
        if (!open) return undefined
        updatePosition()
        window.addEventListener('resize', updatePosition)
        window.addEventListener('scroll', updatePosition, true)
        return () => {
          window.removeEventListener('resize', updatePosition)
          window.removeEventListener('scroll', updatePosition, true)
        }
      }, [open, updatePosition])

      useEffect(() => {
        if (!open) return undefined
        const onPointerDown = event => {
          const target = event.target
          if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return
          setOpen(false)
        }
        document.addEventListener('pointerdown', onPointerDown, true)
        return () => document.removeEventListener('pointerdown', onPointerDown, true)
      }, [open])

      useEffect(() => {
        if (!open || mobile) return undefined
        const timer = window.setTimeout(() => inputRef.current?.focus(), 0)
        return () => window.clearTimeout(timer)
      }, [open, mobile])

      const closeAndFocusTrigger = useCallback(() => {
        setOpen(false)
        triggerRef.current?.focus()
      }, [])

      const onPortalKeyDown = useCallback(event => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        closeAndFocusTrigger()
      }, [closeAndFocusTrigger])

      const run = useCallback((line, kind) => {
        setError(null)
        setBusy(true)
        void Promise.resolve()
          .then(() => runCountdown(line))
          .then(() => {
            if (!aliveRef.current) return
            setAnnouncement(t(kind === 'stop' ? 'announce.stopped' : 'announce.started'))
            closeAndFocusTrigger()
            setInput('')
          }, reason => {
            if (!aliveRef.current) return
            const message = reason instanceof Error ? reason.message : String(reason)
            setError(t('error.commandFailed', { message }))
          })
          .finally(() => {
            if (aliveRef.current) setBusy(false)
          })
      }, [closeAndFocusTrigger, runCountdown, t])

      const toggle = () => {
        if (!open) setError(null)
        setOpen(value => !value)
      }

      const changeInput = event => {
        setInput(event.target.value)
        if (error !== null) setError(null)
      }

      const submit = event => {
        event.preventDefault()
        if (busy) return
        const value = input.trim()
        if (value === '') {
          setError(t('error.empty'))
          return
        }
        const durationMs = normalizeDurationInput(value)
        if (durationMs === null) {
          setError(t('error.invalid'))
          return
        }
        run(`/countdown ${String(durationMs / 1000)}`, 'start')
      }

      const choosePreset = seconds => {
        if (busy) return
        if (seconds === null) {
          run('/countdown stop', 'stop')
          return
        }
        run(`/countdown ${seconds}`, 'start')
      }

      const stop = () => {
        if (busy) return
        run('/countdown stop', 'stop')
      }

      const remainingMs = endsAt === null ? 0 : Math.max(0, endsAt - now)
      const running = remainingMs > 0
      const remainingText = formatRemaining(remainingMs)
      const armedText = armedDurationMs === null ? '' : formatRemaining(armedDurationMs)
      const hasTimer = running || armed
      const triggerLabel = running
        ? remainingText
        : armed
          ? t('trigger.armed', { time: armedText })
          : t('trigger.label')
      const triggerAria = running
        ? t('trigger.ariaRunning')
        : armed
          ? t('trigger.ariaArmed')
          : t('trigger.aria')
      const panelStyle = position.placement === 'top'
        ? { left: position.left, top: null, bottom: position.bottom, maxHeight: position.maxHeight }
        : { left: position.left, top: position.top, bottom: null, maxHeight: position.maxHeight }
      const submitLabel = busy
        ? t('input.submit.busy')
        : hasTimer
          ? t('input.submit.replace')
          : t('input.submit')
      const quickTitle = hasTimer ? t('quick.title.running') : t('quick.title')

      const trigger = h(
        'button',
        {
          ref: triggerRef,
          type: 'button',
          className: 'dsh-cd-trigger',
          'data-active': hasTimer ? 'true' : 'false',
          'aria-label': triggerAria,
          'aria-haspopup': 'dialog',
          'aria-expanded': open,
          'aria-controls': open ? panelId : undefined,
          title: triggerAria,
          onClick: toggle,
        },
        h(AlarmIcon),
        h('span', { className: 'dsh-cd-trigger-label', 'aria-hidden': true }, triggerLabel),
      )

      const panel = open
        ? h(
          Portal,
          { onKeyDown: onPortalKeyDown },
          h(
            'div',
            {
              ref: panelRef,
              id: panelId,
              className: 'dsh-cd-panel',
              role: 'dialog',
              'aria-label': t('panel.aria'),
              'aria-busy': busy,
              style: panelStyle,
            },
            h(
              'div',
              { className: 'dsh-cd-header' },
              h('span', { className: 'dsh-cd-title' }, t('panel.title')),
              running
                ? h('span', { className: 'dsh-cd-status' }, t('status.remaining', { time: remainingText }))
                : armed
                  ? h('span', { className: 'dsh-cd-status' }, t('status.armed'))
                : null,
            ),
            hasTimer
              ? h(
                React.Fragment,
                null,
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-cd-cancel',
                    disabled: busy,
                    onClick: stop,
                  },
                  h(CloseIcon),
                  t('action.cancel'),
                ),
                h('div', { className: 'dsh-cd-cancel-hint' }, t('action.cancelHint')),
              )
              : null,
            h(
              'form',
              { className: 'dsh-cd-form', onSubmit: submit },
              h('label', { className: 'dsh-cd-label', htmlFor: inputId }, t('input.label')),
              h(
                'div',
                { className: 'dsh-cd-input-row' },
                h('input', {
                  id: inputId,
                  ref: inputRef,
                  className: 'dsh-cd-input',
                  type: 'text',
                  inputMode: 'text',
                  autoComplete: 'off',
                  autoCapitalize: 'off',
                  spellCheck: false,
                  placeholder: t('input.placeholder'),
                  value: input,
                  disabled: busy,
                  onChange: changeInput,
                }),
                h(
                  'button',
                  {
                    type: 'submit',
                    className: 'dsh-cd-start',
                    disabled: busy || input.trim() === '',
                    'aria-busy': busy,
                  },
                  submitLabel,
                ),
              ),
            ),
            error !== null
              ? h('div', { className: 'dsh-cd-error', role: 'alert' }, error)
              : null,
            h('div', { className: 'dsh-cd-quick-title' }, quickTitle),
            h(
              'div',
              {
                className: 'dsh-cd-quick',
                role: 'group',
                'aria-label': quickTitle,
                'aria-busy': busy,
              },
              PRESETS.map(preset => h(
                'button',
                {
                  key: preset.id,
                  type: 'button',
                  className: 'dsh-cd-option',
                  disabled: busy,
                  onClick: () => choosePreset(preset.seconds),
                },
                h(preset.seconds === null ? CloseIcon : HistoryIcon, { className: 'dsh-cd-option-icon' }),
                h('span', null, t(preset.key)),
              )),
            ),
            h('div', { className: 'dsh-cd-hint' }, t('hint')),
          ),
        )
        : null

      return h(
        React.Fragment,
        null,
        h('style', null, CSS),
        h(
          'span',
          { className: 'dsh-cd-root' },
          trigger,
          panel,
          h(
            'span',
            {
              className: 'dsh-cd-sr-only',
              role: 'status',
              'aria-live': 'polite',
              'aria-atomic': 'true',
            },
            announcement,
          ),
        ),
      )
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-countdown: dictionaries')
      ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
        name: 'conversation.input.left',
        id: 'dsh-countdown',
        order: 100,
        locale: NS,
        inject: sessionId => ({
          runCountdown: async line => {
            const response = await ctx.remote.commands.execute(sessionId, line, [])
            if (!response.ok) {
              throw new Error(response.error?.message ?? 'Countdown command failed')
            }
            if (response.value === undefined) {
              throw new Error('The /countdown command is not available.')
            }
            if (response.value.result.kind === 'error') {
              throw new Error(response.value.result.text || 'Countdown command failed')
            }
            return response.value.result.text ?? null
          },
        }),
      }, CountdownSeat))
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.commands'],
      apply,
    }
  },
})
