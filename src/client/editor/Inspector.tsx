import { useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react'
import { typeInfo } from '../../shared/catalog'
import { COLOR_SLOTS, DEFAULT_COLOR, DEFAULT_THEME, HEX_COLOR, THEMES, pipeColors } from '../../shared/themes'
import { endpointLabel, TIERS, type Connection } from '../../shared/model'
import { innerSide, projectConnection } from '../../shared/projection'
import type { ConnectionPatch } from '../../shared/ops'
import { Icon } from '../Icon'
import { requestDelete, send } from '../scene/interactions'
import { useExplorer } from '../store'
import { Options, TextField, type Option } from './Fields'

function Colors({ value, mixed, blend, pick }: { mixed: boolean; value?: string; blend?: ReturnType<typeof pipeColors>; pick: (value: string | null) => void }) {
  const theme = useExplorer(s => s.model.theme ?? DEFAULT_THEME)
  const options: Option[] = COLOR_SLOTS.map((slot, i) => ({
    label: `Theme color ${i + 1}`, checked: !mixed && value === slot,
    className: 'sw', body: <i />, style: { '--c': THEMES[theme].colors[slot] } as CSSProperties,
    choose: () => pick(slot),
  }))
  options.unshift({
    label: blend ? 'Blend endpoint colors' : 'Neutral', checked: !mixed && value === undefined,
    className: blend ? 'sw blend' : 'sw', body: <i />, choose: () => pick(null),
    style: blend ? { '--a': blend.fromColor, '--b': blend.toColor } as CSSProperties : { '--c': DEFAULT_COLOR } as CSSProperties,
  })
  const literal = !mixed && value && HEX_COLOR.test(value) ? value : ''
  return <div className="wide colorrow"><Options label="Color" className="swatches" options={options} />
    <input key={mixed ? 'mixed' : value ?? 'default'} className="hex-color" aria-label="Custom hex color"
      title="Fixed color (#RRGGBB)" placeholder="#RRGGBB" defaultValue={literal} spellCheck={false}
      pattern={HEX_COLOR.source} maxLength={7} onFocus={e => e.target.select()}
      onKeyDown={e => {
        if (e.key === 'Escape') { e.currentTarget.value = literal; e.currentTarget.blur() }
        if (e.key === 'Enter' && e.currentTarget.reportValidity()) e.currentTarget.blur()
      }}
      onBlur={e => {
        const hex = e.currentTarget.value
        if (hex === literal) return
        if (!hex || HEX_COLOR.test(hex)) pick(hex || null)
        else { e.currentTarget.value = literal; useExplorer.getState().toast('error', 'Use a six-digit hex color, such as #39dbe9') }
      }} />
    <button className="row del verb" onClick={requestDelete}>Delete</button></div>
}

const arrows = { forward: 'd-fwd', backward: 'd-back', both: 'd-both' } as const
const trafficFields = ['frequency', 'thickness', 'speed'] as const

function ConnectionSummary({ conn }: { conn: Connection }) {
  const model = useExplorer(s => s.model)
  const { direction, traffic } = conn
  const encryption = traffic?.encrypted
  return <div className="panel sheet conn summary">
    <div className="summary-title">
      <strong>{conn.name}</strong>
      {direction !== 'none' && <span role="img" aria-label={direction} title={direction}><Icon name={arrows[direction]} /></span>}
      {encryption !== undefined && <span role="img" aria-label={encryption ? 'Encrypted' : 'Unencrypted'} title={encryption ? 'Encrypted' : 'Unencrypted'}>
        <Icon name={encryption ? 'lock' : 'unlock'} /></span>}
    </div>
    {(['from', 'to'] as const).map(side =>
      <div key={side} className="prop end"><span className="label">{side}</span><span className="end-name">{endpointLabel(model, conn[side])}</span></div>)}
    {trafficFields.map(key => {
      const tier = traffic?.[key]
      return tier && <div key={key} className="prop"><span className="label">{key}</span>
        <div className="meter" role="img" aria-label={tier} title={tier}>
          {TIERS.map((level, i) => <span key={level} className={i <= TIERS.indexOf(tier) ? 'on' : ''}><i /></span>)}
        </div>
      </div>
    })}
  </div>
}

function ConnectionCard({ connections }: { connections: Connection[] }) {
  const conn = connections[0]
  const model = useExplorer(s => s.model)
  const patch = (patch: ConnectionPatch) => send({ type: 'updateConnections', ids: connections.map(c => c.id), patch })
  const encrypted = [true, false].map(v => {
    const checked = connections.every(c => c.traffic?.encrypted === v)
    return { label: v ? 'Encrypted' : 'Unencrypted', checked, className: 'opt', body: <Icon name={v ? 'lock' : 'unlock'} />,
      choose: () => patch({ traffic: { encrypted: checked ? null : v } }) }
  })
  return <div className="panel sheet conn">
    {connections.length === 1 && <TextField value={conn.name} onCommit={name => patch({ name })} />}
    <div className="dirrow wide"><Options label="Direction" className="opts full" options={(['forward','backward','both'] as const).map(direction => {
      const checked = connections.every(c => c.direction === direction)
      return { label: direction, checked, className: 'opt', body: <Icon name={arrows[direction]} />, choose: () => patch({ direction: checked ? 'none' : direction }) }
    })} /><Options label="Encrypted" className="opts enc phone-only" options={encrypted} /></div>
    {trafficFields.map(key => {
      const value = connections.every(c => c.traffic?.[key] === conn.traffic?.[key]) ? conn.traffic?.[key] : undefined
      return <div className="prop" key={key}><span className="label">{key}</span><Options label={key} className="meter" options={TIERS.map((tier,i) => ({
        label: tier, checked: value === tier, body: <i />, className: value && i <= TIERS.indexOf(value) ? 'on' : '',
        choose: () => patch({ traffic: { [key]: tier === value ? null : tier } }),
      }))} /></div>
    })}
    <div className="prop desktop-only"><span className="label">Encrypted</span><Options label="Encrypted" className="opts" options={encrypted} /></div>
    <Colors key={connections.map(c => c.id).join(',')} value={conn.color} mixed={connections.some(c => c.color !== conn.color)}
      blend={pipeColors({ ...conn, color: undefined }, model)} pick={color => patch({ color })} />
  </div>
}

function Stack({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  const last = useRef<ReactNode>(null)
  const [leaving, setLeaving] = useState(false)
  useLayoutEffect(() => {
    if (children) {
      last.current = children
      setLeaving(false)
    } else if (last.current) {
      setLeaving(true)
      const timer = setTimeout(() => { last.current = null; setLeaving(false) }, 90)
      return () => clearTimeout(timer)
    }
  }, [children])
  const shown = !!children || leaving
  useLayoutEffect(() => {
    const el = ref.current
    const frame = el?.closest<HTMLElement>('.editor,.viewer,.home-frame')
    if (!frame || !el) return
    const measure = () => frame.style.setProperty('--sheet-height', el.offsetHeight + 'px')
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => { observer.disconnect(); frame.style.removeProperty('--sheet-height') }
  }, [shown])
  return shown ? <section ref={ref} className="stack" aria-label="Selection" data-leaving={leaving} inert={leaving}>{children || last.current}</section> : null
}

// The read-only view's only component action. The home frame shows it in its header instead of the stack.
export function EnterSelected({ className = 'cta' }: { className?: string }) {
  const id = useExplorer(s => !s.editable && s.mode.kind === 'select' && s.model.components[s.selection.components[0]] ? s.selection.components[0] : null)
  if (!id) return null
  return <button className={className} aria-keyshortcuts="Enter" onClick={() => useExplorer.getState().director?.enter(id)}>Enter <Icon name="enter" /></button>
}

export function Inspector({ enterInHeader = false }: { enterInHeader?: boolean }) {
  const world = useExplorer(s => s.world)
  const selection = useExplorer(s => s.selection)
  const model = useExplorer(s => s.model)
  const editable = useExplorer(s => s.editable)
  const mode = useExplorer(s => s.mode)
  if (mode.kind !== 'select') return <Stack><button className="cta armed" onClick={() => useExplorer.setState({ mode: { kind: 'select' } })}>Cancel</button></Stack>
  const components = selection.components.map(id => model.components[id]).filter(Boolean)
  const connections = (selection.connections ?? []).map(id => model.connections[id]).filter(Boolean)
  const c = components[0]
  if (!c && !connections.length) return <Stack>{null}</Stack>
  if (!editable && connections.length) return <Stack><ConnectionSummary conn={connections[0]} /></Stack>
  const grouped = c?.replicaGroupId && components.every(item => item.replicaGroupId === c.replicaGroupId)
    && Object.values(model.components).filter(item => item.replicaGroupId === c.replicaGroupId).length === components.length
  const bulk = components.length > 1
  const target = { ids: components.map(c => c.id) }
  const enter = () => useExplorer.getState().director?.enter(c.id)
  const connect = () => useExplorer.setState({ mode: { kind: 'connect', from: target.ids } })
  return <Stack>
    {!editable ? !enterInHeader && <EnterSelected /> :
      connections.length ? <>
        {connections.length === 1 && innerSide(projectConnection(model, world, connections[0])) &&
          <button className="cta" aria-keyshortcuts="C" onClick={() => useExplorer.setState({ mode: { kind: 'connect', strandId: connections[0].id }, hover: null })}>Connect</button>}
        <ConnectionCard connections={connections} />
      </> : <>
        <div className="actions">
          {bulk ? <button className="cta" aria-keyshortcuts="G" onClick={() => send({ type: grouped ? 'ungroupReplicas' : 'groupReplicas', ids: target.ids })}>{grouped ? 'Ungroup' : 'Group'}</button> : null}
          <button className={bulk ? 'btn' : 'cta'} aria-keyshortcuts="C" onClick={connect}>Connect</button>
          {!bulk && <button className="btn" aria-keyshortcuts="Enter" onClick={enter}>Enter <Icon name="enter" /></button>}
        </div>
        <div className="panel sheet">
          {!bulk && <TextField value={c.name} onCommit={name => send({ type: 'updateComponents', target, patch: { name } })} />}
          <button className={'row type' + (bulk ? ' wide' : '')} aria-label="Type" aria-keyshortcuts="T" onClick={() => useExplorer.setState({ changeTypeIds: target.ids })}>
            {components.every(k => k.type === c.type) ? typeInfo(c.type).label : 'Type'}<span className="end"><Icon name="down" /></span></button>
          <Colors key={target.ids.join(',')} value={c.color} mixed={components.some(item => item.color !== c.color)} pick={color => send({ type: 'updateComponents', target, patch: { color } })} />
        </div>
      </>}
  </Stack>
}
