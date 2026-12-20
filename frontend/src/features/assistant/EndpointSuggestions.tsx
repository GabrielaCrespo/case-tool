import { useState } from 'react'
import type { ReactNode } from 'react'
import type { ChatMessage, EndpointDecision, SuggestedEndpoint } from '../../api/types'
import { CheckIcon, CloseIcon, ServerIcon } from '../../components/icons'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { cn } from '../../lib/cn'
import { useChatStore } from '../../store/chat'

/**
 * Los endpoints que la IA del chat recomienda para el backend generado.
 *
 * Llegan dentro de su respuesta, como tarjetas: cualquiera del equipo los
 * acepta o los rechaza, y todos ven quién lo hizo. Antes de decidir, «Ver
 * flujo» enseña cómo va a funcionar: el diagrama de secuencia de la petición
 * por las capas del backend, los parámetros, la consulta y las respuestas.
 * Los aceptados se generan en el backend (CU07) y entran en su colección de
 * Postman.
 */
export function EndpointSuggestions({ message }: { message: ChatMessage }) {
  const endpoints = message.proposed_actions?.endpoints ?? []
  const [open, setOpen] = useState<string | null>(null)

  if (endpoints.length === 0) return null
  const shown = endpoints.find((endpoint) => endpoint.id === open) ?? null

  return (
    <div className="mt-1.5 rounded-[3px] border border-signal-200 bg-white px-2.5 py-2">
      <p className="flex items-center gap-1.5 text-[12px] font-semibold text-ink-800">
        <ServerIcon className="size-3.5 text-signal-600" />
        Endpoints sugeridos para el backend
      </p>
      <ul className="mt-1.5 flex flex-col gap-2">
        {endpoints.map((endpoint) => (
          <EndpointCard
            key={endpoint.id}
            messageId={message.id}
            endpoint={endpoint}
            onShowFlow={() => setOpen(endpoint.id)}
          />
        ))}
      </ul>
      <p className="mt-2 text-[11.5px] leading-snug text-ink-500">
        Los aceptados se generan en el backend y aparecen en su colección de Postman.
      </p>

      {shown && (
        <EndpointFlowModal messageId={message.id} endpoint={shown} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}

function useDecision(messageId: string, endpointId: string) {
  const decideEndpoint = useChatStore((state) => state.decideEndpoint)
  const [busy, setBusy] = useState<EndpointDecision | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function decide(decision: EndpointDecision) {
    setBusy(decision)
    setError(null)
    const failure = await decideEndpoint(messageId, endpointId, decision)
    setBusy(null)
    if (failure) setError(failure)
  }

  return { busy, error, decide }
}

function MethodPath({ endpoint, className }: { endpoint: SuggestedEndpoint; className?: string }) {
  return (
    <p className={cn('flex min-w-0 items-center gap-1.5', className)}>
      <span className="shrink-0 rounded-[2px] bg-success-100 px-1 py-px font-mono text-[10.5px] font-semibold text-success-700">
        {endpoint.detail.method}
      </span>
      <code className="min-w-0 truncate font-mono text-[12px] text-ink-800" title={endpoint.detail.path}>
        {endpoint.detail.path}
      </code>
    </p>
  )
}

function StatusLine({ endpoint }: { endpoint: SuggestedEndpoint }) {
  if (endpoint.status === 'PENDING') return null
  const by = endpoint.decided_by?.full_name
  return (
    <p
      className={cn(
        'flex items-center gap-1 text-[11.5px] font-medium',
        endpoint.status === 'ACCEPTED' ? 'text-success-700' : 'text-ink-500',
      )}
    >
      {endpoint.status === 'ACCEPTED' ? <CheckIcon className="size-3.5" /> : <CloseIcon className="size-3.5" />}
      {endpoint.status === 'ACCEPTED' ? 'Aceptado' : 'Rechazado'}
      {by ? ` por ${by}` : ''}
    </p>
  )
}

function EndpointCard({
  messageId,
  endpoint,
  onShowFlow,
}: {
  messageId: string
  endpoint: SuggestedEndpoint
  onShowFlow: () => void
}) {
  const { busy, error, decide } = useDecision(messageId, endpoint.id)
  const rejected = endpoint.status === 'REJECTED'

  return (
    <li
      className={cn(
        'rounded-[3px] border px-2 py-1.5',
        endpoint.status === 'ACCEPTED'
          ? 'border-success-600/40 bg-success-100/40'
          : rejected
            ? 'border-ink-200 bg-ink-50'
            : 'border-ink-200',
      )}
    >
      <MethodPath endpoint={endpoint} className={rejected ? 'opacity-60' : undefined} />
      <p className={cn('mt-0.5 text-[12.5px] font-medium', rejected ? 'text-ink-400 line-through' : 'text-ink-900')}>
        {endpoint.detail.title}
      </p>
      {endpoint.detail.purpose && !rejected && (
        <p className="mt-0.5 text-[12px] leading-snug text-ink-600">{endpoint.detail.purpose}</p>
      )}

      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <Button size="sm" onClick={onShowFlow}>
          Ver flujo
        </Button>
        {endpoint.status === 'PENDING' ? (
          <>
            <Button
              size="sm"
              variant="primary"
              loading={busy === 'ACCEPTED'}
              disabled={busy !== null}
              onClick={() => void decide('ACCEPTED')}
            >
              Aceptar
            </Button>
            <Button
              size="sm"
              loading={busy === 'REJECTED'}
              disabled={busy !== null}
              onClick={() => void decide('REJECTED')}
            >
              Rechazar
            </Button>
          </>
        ) : (
          <>
            <StatusLine endpoint={endpoint} />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void decide('PENDING')}
              className="text-[11.5px] text-ink-500 underline-offset-2 hover:text-ink-800 hover:underline disabled:opacity-50"
            >
              Deshacer
            </button>
          </>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-1 text-[12px] leading-snug text-danger-700">
          {error}
        </p>
      )}
    </li>
  )
}

// ------------------------------------------------------------- Ver flujo

function EndpointFlowModal({
  messageId,
  endpoint,
  onClose,
}: {
  messageId: string
  endpoint: SuggestedEndpoint
  onClose: () => void
}) {
  const { busy, error, decide } = useDecision(messageId, endpoint.id)
  const { detail } = endpoint

  return (
    <Modal
      open
      wide
      title={detail.title}
      description="Cómo va a funcionar este endpoint en el backend generado."
      onClose={onClose}
      footer={
        <>
          {error && <p className="mr-auto self-center text-[12px] text-danger-700">{error}</p>}
          <Button variant="secondary" onClick={onClose}>
            Cerrar
          </Button>
          {endpoint.status !== 'REJECTED' && (
            <Button
              loading={busy === 'REJECTED'}
              disabled={busy !== null}
              onClick={() => void decide('REJECTED')}
            >
              Rechazar
            </Button>
          )}
          {endpoint.status !== 'ACCEPTED' && (
            <Button
              variant="primary"
              loading={busy === 'ACCEPTED'}
              disabled={busy !== null}
              onClick={() => void decide('ACCEPTED')}
            >
              Aceptar
            </Button>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-1.5">
          <MethodPath endpoint={endpoint} className="text-[13px]" />
          <p className="text-[13px] leading-relaxed text-ink-700">{detail.description}</p>
          {detail.purpose && (
            <p className="rounded-[3px] border border-signal-100 bg-signal-50 px-2.5 py-1.5 text-[12.5px] leading-snug text-ink-800">
              <span className="font-semibold">Por qué lo sugiere la IA: </span>
              {detail.purpose}
            </p>
          )}
          <StatusLine endpoint={endpoint} />
        </section>

        <Section title="Diagrama de secuencia">
          <SequenceDiagram participants={detail.participants} steps={detail.steps} />
        </Section>

        <div className="grid gap-5 md:grid-cols-2">
          <Section title="Parámetros">
            {detail.params.length === 0 ? (
              <p className="text-[12.5px] text-ink-500">No recibe parámetros.</p>
            ) : (
              <table className="w-full border-collapse text-left text-[12.5px]">
                <thead>
                  <tr className="text-[11.5px] text-ink-500">
                    <th className="py-1 font-medium">Nombre</th>
                    <th className="py-1 font-medium">En</th>
                    <th className="py-1 font-medium">Tipo</th>
                    <th className="py-1 font-medium">Ejemplo</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.params.map((param) => (
                    <tr key={param.name} className="border-t border-ink-100">
                      <td className="py-1 font-mono text-ink-900">{param.name}</td>
                      <td className="py-1 text-ink-600">{param.where === 'path' ? 'ruta' : 'query'}</td>
                      <td className="py-1 text-ink-600">{param.type}</td>
                      <td className="py-1 font-mono text-ink-700">{param.example}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <p className="mt-2 text-[11.5px] text-ink-500">Para probarlo:</p>
            <Code>{`GET {{base_url}}${detail.example_url}`}</Code>
          </Section>

          <Section title="Respuestas">
            <ul className="flex flex-col gap-2">
              {detail.responses.map((response) => (
                <li key={response.status}>
                  <p className="text-[12.5px] text-ink-800">
                    <span
                      className={cn(
                        'mr-1.5 rounded-[2px] px-1 font-mono text-[11px] font-semibold',
                        response.status < 300 ? 'bg-success-100 text-success-700' : 'bg-pending-100 text-pending-700',
                      )}
                    >
                      {response.status}
                    </span>
                    {response.description}
                  </p>
                  {response.example && <Code>{response.example}</Code>}
                </li>
              ))}
            </ul>
          </Section>
        </div>

        <Section title="Qué se genera en cada capa">
          <dl className="flex flex-col gap-2 text-[12.5px]">
            <Layer name={detail.layers.controller} role="Controlador" code={detail.java.controller} />
            <Layer name={detail.layers.service} role="Servicio" code={detail.java.service} />
            <Layer name={detail.layers.repository} role="Repositorio" code={detail.java.repository} />
          </dl>
          {detail.jpql && (
            <>
              <p className="mt-3 text-[11.5px] text-ink-500">Consulta JPQL del repositorio</p>
              <Code>{detail.jpql}</Code>
            </>
          )}
          <p className="mt-3 text-[11.5px] text-ink-500">SQL que llega a PostgreSQL</p>
          <Code>{detail.sql}</Code>
        </Section>
      </div>
    </Modal>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-ink-500 uppercase">{title}</h3>
      {children}
    </section>
  )
}

function Code({ children }: { children: string }) {
  return (
    <pre className="scrollbar-thin mt-1 overflow-x-auto rounded-[3px] border border-ink-200 bg-ink-50 px-2.5 py-1.5 font-mono text-[11.5px] leading-relaxed whitespace-pre text-ink-800">
      {children}
    </pre>
  )
}

function Layer({ name, role, code }: { name: string; role: string; code: string }) {
  return (
    <div>
      <dt className="text-ink-600">
        <span className="font-semibold text-ink-800">{name}</span> · {role}
      </dt>
      <dd>
        <Code>{code}</Code>
      </dd>
    </div>
  )
}

// ------------------------------------------------- diagrama de secuencia

const COLUMN = 168
const HEAD = 44
const ROW = 40
const MARGIN = 16

/**
 * El diagrama de secuencia UML de la petición: una línea de vida por
 * participante, las llamadas con flecha llena y las vueltas discontinuas, y
 * una barra de activación mientras cada capa tiene el control.
 */
function SequenceDiagram({
  participants,
  steps,
}: {
  participants: string[]
  steps: SuggestedEndpoint['detail']['steps']
}) {
  const width = MARGIN * 2 + COLUMN * participants.length
  const height = HEAD + 24 + steps.length * ROW + 16
  const x = (index: number) => MARGIN + COLUMN * index + COLUMN / 2
  const y = (index: number) => HEAD + 30 + index * ROW

  // Activación: desde la primera llamada que recibe hasta la última vuelta que da.
  const activations = participants
    .map((_, index) => {
      const start = steps.findIndex((step) => step.to === index && !step.reply)
      const end = steps.findLastIndex((step) => step.from === index && step.reply)
      return start >= 0 && end >= start ? { index, start, end } : null
    })
    .filter((bar) => bar !== null)

  return (
    <div className="scrollbar-thin overflow-x-auto rounded-[3px] border border-ink-200 bg-white">
      <svg
        role="img"
        aria-label="Diagrama de secuencia del endpoint"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="block"
      >
        <defs>
          <marker id="seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="var(--color-ink-700)" />
          </marker>
          <marker id="seq-open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10" fill="none" stroke="var(--color-ink-500)" strokeWidth="1.5" />
          </marker>
        </defs>

        {participants.map((name, index) => (
          <g key={name}>
            <line
              x1={x(index)}
              x2={x(index)}
              y1={HEAD}
              y2={height - 8}
              stroke="var(--color-ink-300)"
              strokeDasharray="4 4"
            />
            <rect
              x={x(index) - COLUMN / 2 + 8}
              y={8}
              width={COLUMN - 16}
              height={HEAD - 8}
              rx={3}
              fill={index === 0 || index === participants.length - 1 ? 'var(--color-ink-50)' : 'var(--color-signal-50)'}
              stroke={index === 0 || index === participants.length - 1 ? 'var(--color-ink-300)' : 'var(--color-signal-200)'}
            />
            <text
              x={x(index)}
              y={8 + (HEAD - 8) / 2 + 4}
              textAnchor="middle"
              fontSize="11.5"
              fontWeight="600"
              fill="var(--color-ink-900)"
            >
              {fit(name, COLUMN - 24, 6.6)}
            </text>
          </g>
        ))}

        {activations.map((bar) => (
          <rect
            key={bar.index}
            x={x(bar.index) - 5}
            y={y(bar.start) - 4}
            width={10}
            height={y(bar.end) - y(bar.start) + 8}
            fill="var(--color-signal-100)"
            stroke="var(--color-signal-500)"
          />
        ))}

        {steps.map((step, index) => {
          const from = x(step.from)
          const to = x(step.to)
          const left = Math.min(from, to)
          const span = Math.abs(to - from)
          const offset = step.from < step.to ? 5 : -5
          return (
            <g key={index}>
              <title>{step.label}</title>
              <line
                x1={from + offset}
                x2={to - offset}
                y1={y(index)}
                y2={y(index)}
                stroke={step.reply ? 'var(--color-ink-500)' : 'var(--color-ink-700)'}
                strokeWidth={1.3}
                strokeDasharray={step.reply ? '5 4' : undefined}
                markerEnd={step.reply ? 'url(#seq-open)' : 'url(#seq-arrow)'}
              />
              <text
                x={left + span / 2}
                y={y(index) - 6}
                textAnchor="middle"
                fontSize="11"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                fill={step.reply ? 'var(--color-ink-500)' : 'var(--color-ink-800)'}
              >
                {`${index + 1}. ${fit(step.label, span - 8, 6.4)}`}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/** Recorta un texto para que quepa en `width` píxeles; el completo va en el <title>. */
function fit(text: string, width: number, charWidth: number): string {
  const max = Math.max(6, Math.floor(width / charWidth) - 3)
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}
