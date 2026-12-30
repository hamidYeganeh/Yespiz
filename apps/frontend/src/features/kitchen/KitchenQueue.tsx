import { Choice } from '@/features/shared/Choice'
import {
    Input as UiInput,
    Button as UiButton,
    Form as UiForm,
} from '@heroui/react'
import { Inspection } from '../management/Delivery'
import OrderContact from '../orders/OrderContact'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { api } from '../../panel-api'

type Ticket = {
    menuRevision: number
    packageId?: string
    packageIds: string[]
    nextPackageId?: string
    supportWaiting: boolean
    reference: string
    version: number
    status: 'confirmed' | 'preparing' | 'ready' | 'returning'
    promisedAt: string
    scheduledAt?: string
    branchId: string
    branchName: string
    tripStatus?: string
    offerUntil?: string
    offerExpired: boolean
    declines: number
    simulated: boolean
    lines: {
        name: string
        size?: string
        quantity: number
        allergens: string[]
        instructions: { key: string; change: number }[]
        crossContact: string
    }[]
}
const route = 'business/orders'
const time = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
        dateStyle: 'short',
        timeStyle: 'short',
    })
function Recipe({ line }: { line: Ticket['lines'][number] }) {
    const standard = line.instructions.filter((x) => !x.change)
    const describe = (key: string) =>
        key
            .replace(/([a-z])([A-Z])/g, '$1 $2')
            .replace(/^./, (s) => s.toUpperCase())
    return (
        <div className="yp-recipe">
            <strong>
                {line.quantity} × {line.name} {line.size}
            </strong>
            {!!standard.length && (
                <p>{standard.map((x) => describe(x.key)).join(' · ')}</p>
            )}
            {line.instructions
                .filter((x) => x.change)
                .map(({ key, change }) => (
                    <p key={key}>
                        <b>
                            {change === -2
                                ? 'Remove'
                                : change === -1
                                  ? 'Half portion'
                                  : 'Add × ' + change}
                        </b>{' '}
                        · {describe(key)}
                    </p>
                ))}
            {!!line.allergens.length && (
                <p>Allergens · {line.allergens.join(', ')}</p>
            )}
            {line.crossContact && <p>Cross-contact · {line.crossContact}</p>}
        </div>
    )
}
function Packing({
    token,
    ticket,
    confirm,
}: {
    token: string
    ticket: Ticket
    confirm: (count: number) => void
}) {
    const [count, setCount] = useState(1)
    const max = Math.min(
        100,
        ticket.lines.reduce((sum, line) => sum + line.quantity, 0),
    )
    const [checked, setChecked] = useState<boolean[]>([])
    return (
        <fieldset>
            <legend>Check each packed item</legend>
            <Inspection token={token} reference={ticket.reference} />
            {max > 1 && (
                <Choice
                    value={count}
                    onChange={(selectedValue) =>
                        setCount(Number(selectedValue))
                    }
                    label="Number of packages"
                    options={[
                        ...Array.from({ length: max }, (_, i) => ({
                            id: i + 1,
                            label: i + 1,
                        })),
                    ]}
                />
            )}
            {ticket.lines.map((line, i) => (
                <label key={i} style={{ display: 'block' }}>
                    <UiInput
                        data-yp-control=""
                        type="checkbox"
                        checked={!!checked[i]}
                        onChange={(e) => {
                            const next = [...checked]
                            next[i] = e.target.checked
                            setChecked(next)
                        }}
                    />{' '}
                    Packed {line.quantity} x {line.name} {line.size} (line{' '}
                    {i + 1})
                </label>
            ))}
            <UiButton
                data-yp-control=""
                type="button"
                isDisabled={
                    !ticket.lines.length ||
                    !ticket.lines.every((_, i) => checked[i])
                }
                onPress={() => confirm(count)}
            >
                Mark ready
            </UiButton>
        </fieldset>
    )
}
function PackageLabel({ ticket, index }: { ticket: Ticket; index: number }) {
    const [printing, setPrinting] = useState(false)
    return (
        <>
            <UiButton
                data-yp-control=""
                type="button"
                className="minor"
                onPress={() => {
                    flushSync(() => setPrinting(true))
                    try {
                        window.print()
                    } finally {
                        setPrinting(false)
                    }
                }}
            >
                Print package label
                {ticket.packageIds.length > 1
                    ? ' ' + (index + 1) + ' / ' + ticket.packageIds.length
                    : ''}
            </UiButton>
            {printing &&
                createPortal(
                    <div className="yp-package-label">
                        <h2>Yespiz {ticket.simulated ? '· Demo' : ''}</h2>
                        <strong>
                            #{ticket.reference.slice(2, 10).toUpperCase()}
                        </strong>
                        <p>Delivery by {time(ticket.promisedAt)}</p>
                        {ticket.lines.map((line, i) => (
                            <Recipe key={i} line={line} />
                        ))}
                        <p>Package · {ticket.packageIds[index]}</p>
                        {ticket.packageIds.length > 1 && (
                            <p>
                                Package {index + 1} of{' '}
                                {ticket.packageIds.length} - full order shown
                                above
                            </p>
                        )}
                        <p>Menu revision · {ticket.menuRevision}</p>
                    </div>,
                    document.body,
                )}
        </>
    )
}
export default function KitchenQueue({ token }: { token: string }) {
    const [orders, setOrders] = useState<Ticket[]>()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [revision, reload] = useState(0)
    const [branch, select] = useState('')
    const [offline, setOffline] = useState(false)
    const [now, setNow] = useState(Date.now)
    const last = useRef<Set<string> | null>(null)
    const [notice, setNotice] = useState('')
    const [known, setKnown] = useState(new Map<string, string>())
    useEffect(() => {
        const clock = window.setInterval(() => setNow(Date.now()), 10000)
        const recover = () => reload((n) => n + 1)
        const disconnected = () => {
            setOffline(true)
            recover()
        }
        window.addEventListener('kitchen-accepted', recover)
        window.addEventListener('online', recover)
        window.addEventListener('focus', recover)
        window.addEventListener('offline', disconnected)
        return () => {
            window.clearInterval(clock)
            window.removeEventListener('online', recover)
            window.removeEventListener('focus', recover)
            window.removeEventListener('offline', disconnected)
            window.removeEventListener('kitchen-accepted', recover)
        }
    }, [])
    useEffect(() => {
        let active = true,
            timer: number
        async function refresh() {
            let retry = 2000
            try {
                const data = await api<Ticket[]>(route, token)
                if (!navigator.onLine) throw Error('offline')
                retry = 15000
                if (active) {
                    const incoming = data.filter(
                        (o) => last.current && !last.current.has(o.reference),
                    )
                    last.current = new Set(data.map((o) => o.reference))
                    if (incoming.length)
                        setNotice(
                            'New tickets · ' +
                                incoming
                                    .map(
                                        (o) =>
                                            o.branchName +
                                            ' #' +
                                            o.reference
                                                .slice(2, 10)
                                                .toUpperCase(),
                                    )
                                    .join(', '),
                        )
                    setKnown(
                        (previous) =>
                            new Map([
                                ...previous,
                                ...data.map(
                                    (o) => [o.branchId, o.branchName] as const,
                                ),
                            ]),
                    )
                    setOrders(data)
                    setOffline(false)
                    setNow(Date.now())
                }
            } catch {
                if (active) setOffline(true)
            } finally {
                if (active) timer = window.setTimeout(refresh, retry)
            }
        }
        void refresh()
        return () => {
            active = false
            window.clearTimeout(timer)
        }
    }, [token, revision])
    async function change(
        ticket: Ticket,
        action: string,
        minutes?: number,
        packageCount?: number,
    ) {
        setBusy(true)
        setError('')
        try {
            await api(route + '/' + ticket.reference + '/' + action, token, {
                expectedVersion: ticket.version,
                packageCount,
                packedQuantities:
                    action === 'ready'
                        ? ticket.lines.map((line) => line.quantity)
                        : undefined,
                minutes,
            })
        } catch {
            setError(
                'The order could not be updated. Check its current status before retrying.',
            )
        } finally {
            setBusy(false)
            reload((n) => n + 1)
        }
    }
    const kitchens = known
    const visible = orders?.filter((o) => !branch || branch === o.branchId)
    return (
        <fieldset className="yp-queue" disabled={busy}>
            <div className="yp-bar">
                <h2>Kitchen queue · {visible?.length ?? '…'}</h2>
                <Choice
                    aria-label="Kitchen"
                    value={kitchens.has(branch) ? branch : ''}
                    onChange={(selectedValue) => select(selectedValue)}
                    options={[
                        { id: '', label: 'All kitchens' },
                        ...[...kitchens].map(([id, name]) => ({
                            id: id,
                            label: name,
                        })),
                    ]}
                />
                <UiButton
                    data-yp-control=""
                    type="button"
                    className="minor"
                    onPress={() => {
                        setError('')
                        reload((n) => n + 1)
                    }}
                >
                    Refresh queue
                </UiButton>
            </div>
            {offline && (
                <p role="alert">
                    Queue unavailable. Reconnect or refresh before preparing
                    orders.
                </p>
            )}
            {notice && (
                <p role="status">
                    {notice}{' '}
                    <UiButton
                        data-yp-control=""
                        type="button"
                        className="minor"
                        onPress={() => setNotice('')}
                    >
                        Dismiss
                    </UiButton>
                </p>
            )}
            {error && <p role="alert">{error}</p>}
            {visible?.length === 0 && <p>No open tickets.</p>}
            <div className="yp-grid">
                {!offline &&
                    visible?.map((o) => (
                        <article key={o.reference}>
                            <small>
                                {o.branchName} · #
                                {o.reference.slice(2, 10).toUpperCase()}
                                {o.simulated ? ' · Demo' : ''}
                            </small>
                            <h3>
                                {
                                    {
                                        confirmed: 'Queued',
                                        preparing: 'Preparing',
                                        ready: 'Ready for pickup',
                                        returning: 'Return to kitchen',
                                    }[o.status]
                                }
                            </h3>
                            {o.scheduledAt && (
                                <p>Start at {time(o.scheduledAt)}</p>
                            )}
                            <p>Delivery by {time(o.promisedAt)}</p>
                            <p>
                                {Math.abs(
                                    Math.ceil(
                                        (Date.parse(o.promisedAt) - now) /
                                            60000,
                                    ),
                                )}{' '}
                                min{' '}
                                {Date.parse(o.promisedAt) < now
                                    ? 'overdue'
                                    : 'until delivery'}
                            </p>
                            {o.status === 'confirmed' && (
                                <UiButton
                                    data-yp-control=""
                                    type="button"
                                    isDisabled={!!o.scheduledAt && Date.parse(o.scheduledAt) > Date.now()}
                                    onPress={() => void change(o, 'start')}
                                >
                                    Start preparation
                                </UiButton>
                            )}
                            {o.lines.map((line, i) => (
                                <Recipe key={i} line={line} />
                            ))}
                            <OrderContact
                                token={token}
                                label="Yespiz support"
                                path={route + '/' + o.reference + '/support'}
                                waiting={o.supportWaiting}
                            />
                            {o.packageIds.map((id, index) => (
                                <PackageLabel
                                    key={id}
                                    index={index}
                                    ticket={o}
                                />
                            ))}
                            {o.tripStatus && (
                                <p>
                                    Courier ·{' '}
                                    {o.tripStatus === 'OFFERED'
                                        ? 'Awaiting acceptance'
                                        : 'Assigned'}
                                </p>
                            )}
                            {o.tripStatus === 'OFFERED' && (
                                <div>
                                    {o.declines > 0 && (
                                        <p role="alert">
                                            Declined by {o.declines} courier(s)
                                        </p>
                                    )}
                                    {o.offerExpired ? (
                                        <>
                                            <p role="alert">
                                                No courier accepted in time.
                                            </p>
                                            <UiButton
                                                data-yp-control=""
                                                type="button"
                                                onPress={() =>
                                                    void change(o, 'reoffer')
                                                }
                                            >
                                                Send new offer
                                            </UiButton>
                                        </>
                                    ) : (
                                        o.offerUntil && (
                                            <p>
                                                Offer expires ·{' '}
                                                {time(o.offerUntil)}
                                            </p>
                                        )
                                    )}
                                </div>
                            )}
                            {o.status === 'ready' &&
                                o.tripStatus === 'ACCEPTED' && (
                                    <PickupCode
                                        key={o.nextPackageId}
                                        packageId={o.nextPackageId}
                                        multiple={o.packageIds.length > 1}
                                        token={token}
                                        reference={o.reference}
                                    />
                                )}
                            {o.status === 'returning' && (
                                <PickupCode
                                    returning
                                    token={token}
                                    reference={o.reference}
                                />
                            )}
                            {o.status !== 'ready' &&
                                o.status !== 'returning' && (
                                    <>
                                        {o.status === 'preparing' && (
                                            <Packing
                                                key={o.version}
                                                token={token}
                                                ticket={o}
                                                confirm={(count) =>
                                                    void change(
                                                        o,
                                                        'ready',
                                                        undefined,
                                                        count,
                                                    )
                                                }
                                            />
                                        )}
                                        <UiForm
                                            data-yp-control=""
                                            onSubmit={(e) => {
                                                e.preventDefault()
                                                void change(
                                                    o,
                                                    'delay',
                                                    Number(
                                                        new FormData(
                                                            e.currentTarget,
                                                        ).get('delay'),
                                                    ),
                                                )
                                            }}
                                        >
                                            <label>
                                                Delay in minutes
                                                <UiInput
                                                    data-yp-control=""
                                                    required
                                                    type="number"
                                                    name="delay"
                                                    min={1}
                                                    max={180}
                                                    defaultValue={5}
                                                />
                                            </label>
                                            <UiButton
                                                data-yp-control=""
                                                type="submit"
                                                className="minor"
                                            >
                                                Update ETA
                                            </UiButton>
                                        </UiForm>
                                    </>
                                )}
                        </article>
                    ))}
            </div>
        </fieldset>
    )
}
function PickupCode({
    returning,
    packageId,
    multiple,
    token,
    reference,
}: {
    token: string
    reference: string
    returning?: boolean
    multiple?: boolean
    packageId?: string
}) {
    const [code, set] = useState<{
        pin: string
        qr: string
        expiresAt: string
    }>()
    const [error, fail] = useState(false)
    useEffect(() => {
        if (!code) return
        const timer = setTimeout(
            () => set(undefined),
            Math.max(0, Date.parse(code.expiresAt) - Date.now()),
        )
        return () => clearTimeout(timer)
    }, [code])
    return (
        <div>
            <UiButton
                data-yp-control=""
                type="button"
                onPress={async () => {
                    try {
                        set(
                            await api(
                                route +
                                    '/' +
                                    reference +
                                    (returning
                                        ? '/return-code'
                                        : '/pickup-code'),
                                token,
                                { packageId },
                            ),
                        )
                        fail(false)
                    } catch {
                        fail(true)
                    }
                }}
            >
                {returning
                    ? 'Confirm all packages received and generate return PIN'
                    : 'Generate pickup code'}
            </UiButton>
            {error && (
                <p role="alert">Refresh the queue and check the assignment.</p>
            )}
            {code && (
                <>
                    <QRCodeSVG value={code.qr} size={160} marginSize={4} />
                    <h3>PIN {code.pin}</h3>
                    <p>
                        {returning
                            ? 'Give this PIN only after checking all returned packages.'
                            : multiple
                              ? 'Hand over package ' +
                                packageId +
                                ' only. Refresh the queue after pickup.'
                              : 'Give the assigned courier the entire order.'}{' '}
                        Code expires at{' '}
                        {new Date(code.expiresAt).toLocaleTimeString()}.
                    </p>
                </>
            )}
        </div>
    )
}
