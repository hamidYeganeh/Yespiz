import OrderContact from './OrderContact'
import { useEffect, useState } from 'react'
import { api } from './panel-api'
const root = 'admin/operations/orders'
type DispatchHealth = {
    heartbeatAt: string | null
    lastSuccessAt: string | null
    failures: number
    waiting: number
    matching: number
    due: number
    lagSeconds: number
    openRefunds: number
}
const labels = {
    claim: 'Take case',
    release: 'Release case',
    note: 'Add note',
    replace: 'Remove courier and reoffer',
    'request-return': 'Request return',
}
type Action = keyof typeof labels
type Row = {
    kitchenWaiting: boolean
    courierWaiting: boolean
    supportId: string | null
    supportState: string | null
    reference: string
    zoneId: string | null
    zone: string | null
    city: string | null
    kitchen: string
    state: string
    payment: string
    amountMinor: number
    currency: string
    refundStatus: string | null
    trip: string | null
    promisedAt: string | null
    delayMinutes: number
    delayed: boolean
    noCourier: boolean
    paymentPending: boolean
    version: number
    mine: boolean
    available: boolean
    owner: string | null
    history: {
        agent: string | null
        action: Action
        at: string
        reason: string
    }[]
}
function flags(row: Row) {
    return [
        row.supportState === 'OPEN' && 'Customer request',
        (row.kitchenWaiting || row.courierWaiting) && 'Team request',
        row.delayed && 'Delayed',
        row.noCourier && 'No courier',
        row.paymentPending && 'Payment pending',
        row.trip === 'EXCEPTION' && 'Delivery issue',
        row.history.some((e) => e.action === 'request-return') &&
            'Return requested',
    ].filter(Boolean)
}
function Case({
    row,
    openThread,
    token,
    refresh,
}: {
    openThread: (id: string) => void
    row: Row
    token: string
    refresh: () => void
}) {
    const [reason, setReason] = useState('')
    const [busy, wait] = useState(false)
    const [error, fail] = useState('')
    async function act(action: Action) {
        if (
            (action === 'replace' || action === 'request-return') &&
            !window.confirm(labels[action] + ' · ' + row.reference + '?')
        )
            return
        wait(true)
        try {
            await api(root + '/' + row.reference + '/actions', token, {
                action,
                reason: reason.trim(),
                expectedVersion: row.version,
            })
            setReason('')
            fail('')
            refresh()
        } catch {
            fail(
                'Could not confirm the action. Refresh and check the history before retrying.',
            )
        } finally {
            wait(false)
        }
    }
    const actions: Action[] = row.available
        ? ['claim']
        : row.mine
          ? ['note', 'release']
          : []
    if (row.mine && row.trip === 'ACCEPTED') actions.push('replace')
    if (
        row.mine &&
        ['PICKED_UP', 'EXCEPTION'].includes(row.trip ?? '') &&
        !flags(row).includes('Return requested')
    )
        actions.push('request-return')
    return (
        <article>
            <strong>
                #{row.reference.slice(2, 10).toUpperCase()} · {row.kitchen}
            </strong>
            <p>
                {row.city} · {row.zone} · {row.state} ·{' '}
                {row.trip ?? row.payment}
            </p>
            {row.refundStatus && <p>Refund · {row.refundStatus}</p>}
            {row.payment === 'paid' &&
                !row.refundStatus &&
                ['waiting', 'matching', 'delivered', 'cancelled'].includes(
                    row.state,
                ) && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                            const note = window
                                .prompt('Reason for full refund')
                                ?.trim()
                            if (
                                !note ||
                                note.length < 3 ||
                                !window.confirm(
                                    'Refund ' +
                                        (row.amountMinor / 100).toFixed(2) +
                                        ' ' +
                                        row.currency +
                                        ' for ' +
                                        row.reference +
                                        '?',
                                )
                            )
                                return
                            wait(true)
                            try {
                                await api(
                                    'admin/orders/' +
                                        row.reference +
                                        '/refunds',
                                    token,
                                    {
                                        amountMinor: row.amountMinor,
                                        reason: note,
                                    },
                                )
                                refresh()
                            } catch {
                                fail(
                                    'Refund not confirmed. Refresh the case before retrying.',
                                )
                            } finally {
                                wait(false)
                            }
                        }}
                    >
                        Request full refund
                    </button>
                )}
            {row.supportId && (
                <button
                    className="minor"
                    type="button"
                    onClick={() => openThread(row.supportId!)}
                >
                    Customer chat · {row.supportState}
                </button>
            )}
            {row.payment === 'paid' &&
                ['confirmed', 'preparing', 'ready'].includes(row.state) && (
                    <OrderContact
                        label="Kitchen chat"
                        token={token}
                        path={root + '/' + row.reference + '/contacts/kitchen'}
                        waiting={row.kitchenWaiting}
                        canWrite={row.mine}
                    />
                )}
            {['ACCEPTED', 'PICKED_UP', 'EXCEPTION'].includes(
                row.trip ?? '',
            ) && (
                <OrderContact
                    label="Courier chat"
                    token={token}
                    path={root + '/' + row.reference + '/contacts/courier'}
                    waiting={row.courierWaiting}
                    canWrite={row.mine}
                />
            )}
            {row.promisedAt && (
                <p>
                    Original ETA · {new Date(row.promisedAt).toLocaleString()}{' '}
                    {row.delayMinutes > 0 && ' + ' + row.delayMinutes + ' min'}
                </p>
            )}
            <b>{flags(row).join(' · ')}</b>
            <details>
                <summary>
                    {row.available
                        ? 'Unassigned'
                        : row.mine
                          ? 'Your case'
                          : row.owner || 'Assigned'}{' '}
                    · {row.history.length} events
                </summary>
                <ol>
                    {row.history.map((e, i) => (
                        <li key={i}>
                            <small>
                                {new Date(e.at).toLocaleString()} · {e.agent}
                            </small>
                            <p>
                                {labels[e.action]} · {e.reason}
                            </p>
                        </li>
                    ))}
                </ol>
                {actions.length > 0 && (
                    <fieldset disabled={busy}>
                        <label>
                            Internal note or reason
                            <textarea
                                maxLength={500}
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                            />
                        </label>
                        {actions.map((action) => (
                            <button
                                type="button"
                                className={
                                    action === 'replace' ||
                                    action === 'request-return'
                                        ? ''
                                        : 'minor'
                                }
                                key={action}
                                disabled={reason.trim().length < 3}
                                onClick={() => void act(action)}
                            >
                                {labels[action]}
                            </button>
                        ))}
                    </fieldset>
                )}
                {error && <p role="alert">{error}</p>}
            </details>
        </article>
    )
}
export default function Operations({
    token,
    openThread,
}: {
    token: string
    openThread: (id: string) => void
}) {
    const [rows, set] = useState<Row[]>()
    const [health, setHealth] = useState<DispatchHealth>()
    const [zone, filter] = useState('')
    const [issue, choose] = useState('')
    const [revision, reload] = useState(0)
    const [error, fail] = useState(false)
    const refresh = () => reload((n) => n + 1)
    useEffect(() => {
        let live = true,
            timer: number
        async function load() {
            try {
                const [result, worker] = await Promise.all([
                    api<Row[]>(root, token),
                    api<DispatchHealth>(
                        'admin/operations/dispatch',
                        token,
                    ).catch(() => undefined),
                ])
                if (live) {
                    set(result)
                    setHealth(worker)
                    fail(false)
                }
            } catch {
                if (live) fail(true)
            } finally {
                if (live) timer = window.setTimeout(load, 30000)
            }
        }
        void load()
        return () => {
            live = false
            clearTimeout(timer)
        }
    }, [revision, token])
    const zones = new Map(
        rows?.map((r) => [
            r.zoneId ?? 'unknown',
            r.zone ? r.city + ' · ' + r.zone : 'Unknown zone',
        ]),
    )
    const visible = rows?.filter(
        (r) =>
            (!zone || (r.zoneId ?? 'unknown') === zone) &&
            (!issue || (issue === 'Mine' ? r.mine : flags(r).includes(issue))),
    )
    return (
        <section>
            <h2>Order operations · {visible?.length ?? '…'}</h2>
            {health && (
                <section aria-label="Dispatch health">
                    <strong>
                        Dispatch · {health.matching} matching · {health.waiting}{' '}
                        waitlisted
                    </strong>
                    <p>
                        {health.due} due · Oldest delay {health.lagSeconds}s ·{' '}
                        {health.openRefunds} open refunds
                    </p>
                    <p>
                        Scheduled worker ·{' '}
                        {health.heartbeatAt
                            ? new Date(health.heartbeatAt).toLocaleString()
                            : 'No scheduled run recorded'}{' '}
                        · {health.failures} total errors
                    </p>
                    {(health.lagSeconds > 60 ||
                        (health.heartbeatAt &&
                            Date.now() - Date.parse(health.heartbeatAt) >
                                120000)) && (
                        <p role="alert">
                            Dispatch may be delayed. Check the scheduled worker
                            and database.
                        </p>
                    )}
                </section>
            )}
            <label>
                Region
                <select value={zone} onChange={(e) => filter(e.target.value)}>
                    <option value="">All regions</option>
                    {zone && !zones.has(zone) && (
                        <option value={zone}>No active orders here</option>
                    )}
                    {Array.from(zones, ([id, name]) => (
                        <option key={id} value={id}>
                            {name}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                Filter
                <select value={issue} onChange={(e) => choose(e.target.value)}>
                    <option value="">All orders</option>
                    {[
                        'Mine',
                        'Customer request',
                        'Team request',
                        'Delayed',
                        'No courier',
                        'Payment pending',
                        'Delivery issue',
                        'Return requested',
                    ].map((x) => (
                        <option key={x}>{x}</option>
                    ))}
                </select>
            </label>
            <button className="minor" onClick={refresh}>
                Refresh
            </button>
            {error && (
                <p role="alert">Could not refresh. Data may be outdated.</p>
            )}
            {visible?.length === 0 && <p>No matching orders.</p>}
            {visible?.map((row) => (
                <Case
                    key={row.reference}
                    row={row}
                    openThread={openThread}
                    token={token}
                    refresh={refresh}
                />
            ))}
        </section>
    )
}
