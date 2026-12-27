import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { api } from './panel-api'
type Shift = {
    id: string
    branchId: string
    branchName: string
    status: string
    canCheckIn:boolean
    startsAt: string
    endsAt: string
    version: number
    transferMinutes: number
    capacity: number
    checkedIn?: string
    checkedOut?: string
}
type Code = { qr: string; pin: string; action: string; expiresAt: string }
function local(value?: string) {
    if (!value) return ''
    const d = new Date(value)
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16)
}
export default function ShiftPlanner({
    url,
    token,
    branches,
}: {
    url: string
    token: string
    branches: { id: string; name: string }[]
}) {
    const [items, setItems] = useState<Shift[]>([])
    const [editing, edit] = useState<Shift>()
    const [error, setError] = useState('')
    const [revision, reload] = useState(0)
    const [code, show] = useState<Code>()
    const [busy, setBusy] = useState(false)
    useEffect(() => {
        let alive = true
        const refresh = () =>
            api<Shift[]>(url, token)
                .then((rows) => {
                    if (alive) setItems(rows)
                })
                .catch(() => {
                    if (alive) setError('Could not load shifts.')
                })
        void refresh()
        const timer = setInterval(refresh, 20000)
        return () => {
            alive = false
            clearInterval(timer)
        }
    }, [url, token, revision])
    useEffect(() => {
        if (!code) return
        const timer = setTimeout(
            () => show(undefined),
            Math.max(0, Date.parse(code.expiresAt) - Date.now()),
        )
        return () => clearTimeout(timer)
    }, [code])
    async function send(path: string, body: object) {
        setBusy(true)
        setError('')
        show(undefined)
        try {
            const result = await api<Code>(url + path, token, body)
            if (result.qr) show(result)
            else edit(undefined)
        } catch {
            setError(
                'Check the shift window, travel time and fleet membership, then refresh.',
            )
        } finally {
            setBusy(false)
            reload((n) => n + 1)
        }
    }
    return (
        <fieldset disabled={busy}>
            <div className="yp-bar">
                <h3>Shifts</h3>
                <button className="minor" onClick={() => reload((v) => v + 1)}>
                    Refresh shifts
                </button>
            </div>
            {error && <p role="alert">{error}</p>}
            {code && (
                <article>
                    <p>
                        {code.action} · Valid until{' '}
                        {new Date(code.expiresAt).toLocaleTimeString()}
                    </p>
                    <QRCodeSVG value={code.qr} size={160} marginSize={4} />
                    <h2>PIN {code.pin}</h2>
                    <button className="minor" onClick={() => show(undefined)}>
                        Hide code
                    </button>
                </article>
            )}
            {items.map((s) => (
                <article key={s.id}>
                    <b>
                        {s.branchName} · {s.status}
                    </b>
                    <p>
                        {new Date(s.startsAt).toLocaleString()} –{' '}
                        {new Date(s.endsAt).toLocaleString()}
                    </p>
                    <small>
                        {s.capacity} pizzas · {s.transferMinutes} min travel
                        before shift
                    </small>
                    {s.checkedIn && (
                        <p>In · {new Date(s.checkedIn).toLocaleString()}</p>
                    )}
                    {s.checkedOut && (
                        <p>Out · {new Date(s.checkedOut).toLocaleString()}</p>
                    )}
                    {['PLANNED', 'ACTIVE'].includes(s.status) && (
                        <button
                            disabled={
                                s.status === 'PLANNED' &&
                                !s.canCheckIn
                            }
                            onClick={() =>
                                void send('/' + s.id + '/code', {
                                    expectedVersion: s.version,
                                })
                            }
                        >
                            Show{' '}
                            {s.status === 'ACTIVE' ? 'check-out' : 'check-in'}{' '}
                            code
                        </button>
                    )}
                    {s.status === 'PLANNED' && (
                        <button className="minor" onClick={() => edit(s)}>
                            Change or cancel
                        </button>
                    )}
                </article>
            ))}
            <form
                key={editing?.id ?? 'new'}
                onSubmit={(e) => {
                    e.preventDefault()
                    const data = new FormData(e.currentTarget)
                    const reason = String(data.get('reason'))
                    if (
                        editing &&
                        (e.nativeEvent as SubmitEvent).submitter?.getAttribute(
                            'value',
                        ) === 'cancel'
                    ) {
                        void send('/' + editing.id + '/cancel', {
                            expectedVersion: editing.version,
                            reason,
                        })
                        return
                    }
                    void send(editing ? '/' + editing.id + '/reschedule' : '', {
                        branchId: data.get('branch'),
                        startsAt: new Date(
                            String(data.get('start')),
                        ).toISOString(),
                        endsAt: new Date(String(data.get('end'))).toISOString(),
                        transferMinutes: Number(data.get('travel')),
                        capacity: Number(data.get('capacity')),
                        reason,
                        expectedVersion: editing?.version,
                    })
                }}
            >
                <h3>{editing ? 'Change shift' : 'Plan a shift'}</h3>
                <label>
                    Kitchen
                    <select
                        required
                        name="branch"
                        defaultValue={editing?.branchId}
                    >
                        {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                                {b.name}
                            </option>
                        ))}
                    </select>
                </label>
                <small>
                    Times in {Intl.DateTimeFormat().resolvedOptions().timeZone}
                </small>
                <label>
                    Start
                    <input
                        name="start"
                        type="datetime-local"
                        required
                        defaultValue={local(editing?.startsAt)}
                    />
                </label>
                <label>
                    End
                    <input
                        name="end"
                        type="datetime-local"
                        required
                        defaultValue={local(editing?.endsAt)}
                    />
                </label>
                <label>
                    Travel from previous kitchen (min)
                    <input
                        required
                        type="number"
                        min={1}
                        max={480}
                        name="travel"
                        defaultValue={editing?.transferMinutes}
                    />
                </label>
                <label>
                    Carrying capacity (pizzas)
                    <input
                        required
                        type="number"
                        name="capacity"
                        min={1}
                        max={100}
                        defaultValue={editing?.capacity}
                    />
                </label>
                <label>
                    Reason
                    <input name="reason" required maxLength={500} />
                </label>
                <button>{editing ? 'Save changes' : 'Schedule'}</button>
                {editing && (
                    <>
                        <button className="minor" value="cancel">
                            Cancel shift
                        </button>
                        <button
                            type="button"
                            className="minor"
                            onClick={() => edit(undefined)}
                        >
                            Discard edits
                        </button>
                    </>
                )}
            </form>
        </fieldset>
    )
}
