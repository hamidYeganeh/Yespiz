import OrderContact from './OrderContact'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { api } from './panel-api'
type Ticket = {
    menuRevision: number
    packageId?: string
    supportWaiting: boolean
    reference: string
    version: number
    status: 'confirmed' | 'preparing' | 'ready'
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
function PackageLabel({ ticket }: { ticket: Ticket }) {
    const [printing, setPrinting] = useState(false)
    return (
        <>
            <button
                type="button"
                className="minor"
                onClick={() => {
                    flushSync(() => setPrinting(true))
                    try {
                        window.print()
                    } finally {
                        setPrinting(false)
                    }
                }}
            >
                Print package label
            </button>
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
                        <p>Package · {ticket.packageId}</p>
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
    async function change(ticket: Ticket, action: string, minutes?: number) {
        setBusy(true)
        setError('')
        try {
            await api(route + '/' + ticket.reference + '/' + action, token, {
                expectedVersion: ticket.version,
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
        <fieldset disabled={busy}>
            <div className="yp-bar">
                <h2>Kitchen queue · {visible?.length ?? '…'}</h2>
                <select
                    aria-label="Kitchen"
                    value={kitchens.has(branch) ? branch : ''}
                    onChange={(e) => select(e.target.value)}
                >
                    <option value="">All kitchens</option>
                    {[...kitchens].map(([id, name]) => (
                        <option key={id} value={id}>
                            {name}
                        </option>
                    ))}
                </select>
                <button
                    className="minor"
                    onClick={() => {
                        setError('')
                        reload((n) => n + 1)
                    }}
                >
                    Refresh queue
                </button>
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
                    <button
                        type="button"
                        className="minor"
                        onClick={() => setNotice('')}
                    >
                        Dismiss
                    </button>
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
                                    }[o.status]
                                }
                            </h3>
                            <OrderContact
                                token={token}
                                label="Yespiz support"
                                path={route + '/' + o.reference + '/support'}
                                waiting={o.supportWaiting}
                            />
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
                            {o.lines.map((line, i) => (
                                <Recipe key={i} line={line} />
                            ))}
                            {o.packageId && <PackageLabel ticket={o} />}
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
                                            <button
                                                onClick={() =>
                                                    void change(o, 'reoffer')
                                                }
                                            >
                                                Send new offer
                                            </button>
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
                                        token={token}
                                        reference={o.reference}
                                    />
                                )}
                            {o.status !== 'ready' && (
                                <>
                                    <button
                                        disabled={
                                            !!o.scheduledAt &&
                                            Date.parse(o.scheduledAt) >
                                                Date.now()
                                        }
                                        onClick={() =>
                                            void change(
                                                o,
                                                o.status === 'confirmed'
                                                    ? 'start'
                                                    : 'ready',
                                            )
                                        }
                                    >
                                        {o.status === 'confirmed'
                                            ? 'Start preparation'
                                            : 'Mark ready'}
                                    </button>
                                    <form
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
                                            <input
                                                type="number"
                                                name="delay"
                                                required
                                                min={1}
                                                max={180}
                                                defaultValue={5}
                                            />
                                        </label>
                                        <button className="minor">
                                            Update ETA
                                        </button>
                                    </form>
                                </>
                            )}
                        </article>
                    ))}
            </div>
        </fieldset>
    )
}
function PickupCode({
    token,
    reference,
}: {
    token: string
    reference: string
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
            <button
                onClick={async () => {
                    try {
                        set(
                            await api(
                                route + '/' + reference + '/pickup-code',
                                token,
                                {},
                            ),
                        )
                        fail(false)
                    } catch {
                        fail(true)
                    }
                }}
            >
                Generate pickup code
            </button>
            {error && (
                <p role="alert">Refresh the queue and check the assignment.</p>
            )}
            {code && (
                <>
                    <QRCodeSVG value={code.qr} size={160} marginSize={4} />
                    <h3>PIN {code.pin}</h3>
                    <p>
                        Give the assigned courier the entire order. Code expires
                        at {new Date(code.expiresAt).toLocaleTimeString()}.
                    </p>
                </>
            )}
        </div>
    )
}
