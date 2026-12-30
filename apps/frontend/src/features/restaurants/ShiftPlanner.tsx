import { Choice } from '@/features/shared/Choice'
import {
    Button as UiButton,
    Form as UiForm,
    Input as UiInput,
} from '@heroui/react'
import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { api } from '../../panel-api'

type Shift = {
    id: string
    branchId: string
    branchName: string
    status: string
    canCheckIn: boolean
    startsAt: string
    endsAt: string
    version: number
    transferMinutes: number
    capacity: number
    deliveredCount: number
    returnedCount: number
    declinedCount: number
    incidentCount: number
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
                <UiButton
                    data-yp-control=""
                    type="button"
                    className="minor"
                    onPress={() => reload((v) => v + 1)}
                >
                    Refresh shifts
                </UiButton>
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
                    <UiButton
                        data-yp-control=""
                        type="button"
                        className="minor"
                        onPress={() => show(undefined)}
                    >
                        Hide code
                    </UiButton>
                </article>
            )}
            {items.map((s) => (
                <article key={s.id}>
                    {s.checkedIn && (
                        <p>
                            Delivered {s.deliveredCount} / Returned{' '}
                            {s.returnedCount} / Declined {s.declinedCount} /
                            Incidents {s.incidentCount}
                        </p>
                    )}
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
                        <UiButton
                            data-yp-control=""
                            type="button"
                            isDisabled={s.status === 'PLANNED' && !s.canCheckIn}
                            onPress={() =>
                                void send('/' + s.id + '/code', {
                                    expectedVersion: s.version,
                                })
                            }
                        >
                            Show{' '}
                            {s.status === 'ACTIVE' ? 'check-out' : 'check-in'}{' '}
                            code
                        </UiButton>
                    )}
                    {s.status === 'PLANNED' && (
                        <UiButton
                            data-yp-control=""
                            type="button"
                            className="minor"
                            onPress={() => edit(s)}
                        >
                            Change or cancel
                        </UiButton>
                    )}
                </article>
            ))}
            <UiForm
                data-yp-control=""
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
                <Choice
                    required
                    name="branch"
                    defaultValue={editing?.branchId}
                    label="Kitchen"
                    options={[
                        ...branches.map((b) => ({ id: b.id, label: b.name })),
                    ]}
                />
                <small>
                    Times in {Intl.DateTimeFormat().resolvedOptions().timeZone}
                </small>
                <label>
                    Start
                    <UiInput
                        data-yp-control=""
                        required
                        name="start"
                        type="datetime-local"
                        defaultValue={local(editing?.startsAt)}
                    />
                </label>
                <label>
                    End
                    <UiInput
                        data-yp-control=""
                        required
                        name="end"
                        type="datetime-local"
                        defaultValue={local(editing?.endsAt)}
                    />
                </label>
                <label>
                    Travel from previous kitchen (min)
                    <UiInput
                        data-yp-control=""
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
                    <UiInput
                        data-yp-control=""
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
                    <UiInput
                        data-yp-control=""
                        required
                        name="reason"
                        maxLength={500}
                    />
                </label>
                <UiButton data-yp-control="" type="submit">
                    {editing ? 'Save changes' : 'Schedule'}
                </UiButton>
                {editing && (
                    <>
                        <UiButton
                            data-yp-control=""
                            type="submit"
                            className="minor"
                            value="cancel"
                        >
                            Cancel shift
                        </UiButton>
                        <UiButton
                            data-yp-control=""
                            type="button"
                            className="minor"
                            onPress={() => edit(undefined)}
                        >
                            Discard edits
                        </UiButton>
                    </>
                )}
            </UiForm>
        </fieldset>
    )
}
