import { Choice } from '@/features/shared/Choice'
import { Button as UiButton, TextArea as UiTextArea } from '@heroui/react'
import OrderContact from './OrderContact'
import { useEffect, useState } from 'react'
import { api } from '../../panel-api'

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
    'request-return': 'Send courier back to branch',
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
    refundedMinor: number
    paymentFailure: string | null
    amountMinor: number
    currency: string
    refundStatus: string | null
    trip: string | null
    collectedPackages: number
    packageCount: number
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
        row.trip === 'RETURNING' && 'Return requested',
        row.trip === 'RETURNED' &&
            row.payment === 'paid' &&
            'Returned - review payment',
        row.trip === 'ACCEPTED' &&
            row.collectedPackages > 0 &&
            'Partial pickup',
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
    if (row.mine && row.trip === 'ACCEPTED' && !row.collectedPackages)
        actions.push('replace')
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
            {row.packageCount > 1 && (
                <p>
                    Packages collected: {row.collectedPackages} /{' '}
                    {row.packageCount}
                </p>
            )}
            {row.paymentFailure && (
                <p>Payment attempt failed - {row.paymentFailure}</p>
            )}
            {row.refundedMinor > 0 && (
                <p>
                    Refunded - {(row.refundedMinor / 100).toFixed(2)}{' '}
                    {row.currency}
                </p>
            )}
            {row.refundStatus && <p>Refund · {row.refundStatus}</p>}
            {row.payment === 'paid' &&
                !row.refundStatus &&
                ['waiting', 'matching', 'delivered', 'cancelled'].includes(
                    row.state,
                ) && (
                    <UiButton
                        data-yp-control=""
                        type="button"
                        isDisabled={busy}
                        onPress={async () => {
                            const remaining =
                                row.amountMinor - row.refundedMinor
                            const max = (remaining / 100).toFixed(2)
                            const value =
                                row.state === 'delivered'
                                    ? window
                                          .prompt(
                                              'Refund amount in ' +
                                                  row.currency +
                                                  ' (maximum ' +
                                                  max +
                                                  ')',
                                              max,
                                          )
                                          ?.trim()
                                          .replace(',', '.')
                                    : max
                            if (value === undefined) return
                            const amountMinor = Math.round(Number(value) * 100)
                            if (
                                !/^\d+(?:\.\d{1,2})?$/.test(value) ||
                                amountMinor < 1 ||
                                amountMinor > remaining
                            ) {
                                fail(
                                    'Enter a positive amount up to ' +
                                        max +
                                        ' ' +
                                        row.currency,
                                )
                                return
                            }
                            const note = window
                                .prompt('Reason for refund')
                                ?.trim()
                            if (
                                !note ||
                                note.length < 3 ||
                                !window.confirm(
                                    'Refund ' +
                                        (amountMinor / 100).toFixed(2) +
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
                                        amountMinor,
                                        expectedRefundedMinor:
                                            row.refundedMinor,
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
                        {row.state === 'delivered'
                            ? 'Request refund'
                            : 'Request full refund'}
                    </UiButton>
                )}
            {row.supportId && (
                <UiButton
                    data-yp-control=""
                    className="minor"
                    type="button"
                    onPress={() => openThread(row.supportId!)}
                >
                    Customer chat · {row.supportState}
                </UiButton>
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
                            <UiTextArea
                                data-yp-control=""
                                maxLength={500}
                                value={reason}
                                onChange={(e) => setReason(e.target.value)}
                            />
                        </label>
                        {actions.map((action) => (
                            <UiButton
                                data-yp-control=""
                                key={action}
                                type="button"
                                className={
                                    action === 'replace' ||
                                    action === 'request-return'
                                        ? ''
                                        : 'minor'
                                }
                                isDisabled={reason.trim().length < 3}
                                onPress={() => void act(action)}
                            >
                                {labels[action]}
                            </UiButton>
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
        <section className="yp-card">
            <h2>Order operations · {visible?.length ?? '…'}</h2>
            {health && (
                <section aria-label="Dispatch health">
                    <div className="metrics">
                        <div>
                            Matching<strong>{health.matching}</strong>
                        </div>
                        <div>
                            Waitlisted<strong>{health.waiting}</strong>
                        </div>
                        <div>
                            Due<strong>{health.due}</strong>
                        </div>
                        <div>
                            Open refunds<strong>{health.openRefunds}</strong>
                        </div>
                    </div>
                    <p>Oldest delay · {health.lagSeconds}s</p>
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
            <div className="yp-bar">
                <Choice
                    value={zone}
                    onChange={(selectedValue) => filter(selectedValue)}
                    label="Region"
                    options={[
                        { id: '', label: 'All regions' },
                        ...(zone && !zones.has(zone)
                            ? [{ id: zone, label: 'No active orders here' }]
                            : []),
                        ...Array.from(zones, ([id, name]) => ({
                            id: id,
                            label: name,
                        })),
                    ]}
                />
                <Choice
                    value={issue}
                    onChange={(selectedValue) => choose(selectedValue)}
                    label="Filter"
                    options={[
                        { id: '', label: 'All orders' },
                        ...[
                            'Mine',
                            'Customer request',
                            'Team request',
                            'Delayed',
                            'No courier',
                            'Payment pending',
                            'Delivery issue',
                            'Return requested',
                        ].map((x) => ({ id: x, label: x })),
                    ]}
                />
                <UiButton
                    data-yp-control=""
                    type="button"
                    className="minor"
                    onClick={refresh}
                >
                    Refresh
                </UiButton>
            </div>
            {error && (
                <p role="alert">Could not refresh. Data may be outdated.</p>
            )}
            {visible?.length === 0 && (
                <p className="yp-empty">No matching orders.</p>
            )}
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
