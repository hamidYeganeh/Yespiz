import { useDecision } from '../shared/DecisionDialog'
import { Input as UiInput, Button as UiButton, Form as UiForm } from "@heroui/react";
import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../../panel-api'

type Period = { start: string; end: string }
type Schedule = { weekly: Period[][]; exceptions: Record<string, Period[]> }
type Branch = {
    id: string
    name: string
    capacity?: { total: number; free: number; used: number }
    timezone: string
    schedule: Schedule | null
    travelMinutes: number
    prepMinutes: number | null
    paused: boolean
    adminPaused: boolean
    version: number
}
type Stock = {
    itemId: string
    name: string
    extras: string[]
    available: boolean
    remaining: number | null
    pausedUntil: string | null
    disabledExtras: string[]
    version: number
    needsReview: boolean
}
type Ingredient = { key: string; portions: number | null; version: number }
type Inventory = { items: Stock[]; revision: number; ingredients: Ingredient[] }
const days = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
]
export function Ovens({ initial }: { initial?: { capacity: number }[] }) {
    const [sizes, setSizes] = useState(
        (initial ?? []).map((o) => String(o.capacity)),
    )
    const [count, setCount] = useState(initial ? String(initial.length) : '')
    const n = Number(count)
    return (
        <fieldset>
            <label>
                Number of ovens
                <UiInput data-yp-control=""
                    required
                    type="number"
                    name="ovenCount"
                    min={1}
                    max={100}
                    value={count}
                    onChange={(e) => setCount(e.target.value)}
                />
            </label>
            {Array.from({ length: Math.min(100, n) }, (_, i) => (
                <label key={i}>
                    Oven {i + 1} capacity
                    <UiInput data-yp-control=""
                        required
                        type="number"
                        min={1}
                        max={10000}
                        name={'oven' + i}
                        value={sizes[i] ?? ''}
                        onChange={(e) => {
                            const next = [...sizes]
                            next[i] = e.target.value
                            setSizes(next)
                        }}
                    />
                </label>
            ))}
            {n > 0 && (
                <p>
                    Total capacity ·{' '}
                    {sizes
                        .slice(0, n)
                        .reduce((sum, value) => sum + Number(value), 0)}
                </p>
            )}
        </fieldset>
    )
}

function Periods({
    value,
    change,
}: {
    value: Period[]
    change: (v: Period[]) => void
}) {
    return (
        <div>
            {value.map((p, i) => (
                <div key={i} className="yp-bar">
                    <label>
                        From
                        <UiInput data-yp-control=""
                            required
                            type="time"
                            value={p.start}
                            onChange={(e) =>
                                change(
                                    value.map((x, j) =>
                                        i === j
                                            ? { ...x, start: e.target.value }
                                            : x,
                                    ),
                                )
                            }
                        />
                    </label>
                    <label>
                        Until
                        <UiInput data-yp-control=""
                            required
                            type="text"
                            pattern="([01][0-9]|2[0-3]):[0-5][0-9]|24:00"
                            placeholder="HH:mm"
                            value={p.end}
                            onChange={(e) =>
                                change(
                                    value.map((x, j) =>
                                        i === j
                                            ? { ...x, end: e.target.value }
                                            : x,
                                    ),
                                )
                            }
                        />
                    </label>
                    <UiButton data-yp-control=""
                        type="button"
                        className="minor"
                        onPress={() => change(value.filter((_, j) => j !== i))}
                    >
                        Remove
                    </UiButton>
                </div>
            ))}
            {!value.length && <span>Closed · </span>}
            <UiButton data-yp-control=""
                type="button"
                className="minor"
                onPress={() => change([...value, { start: '', end: '' }])}
            >
                Add interval
            </UiButton>
        </div>
    )
}

function Hours({
    branch,
    admin,
    save,
}: {
    branch: Branch
    admin: boolean
    save: (body: object) => void
}) {
    const [weekly, setWeekly] = useState<Period[][]>(
        branch.schedule?.weekly ?? days.map(() => []),
    )
    const [exceptions, setExceptions] = useState<Record<string, Period[]>>(
        branch.schedule?.exceptions ?? {},
    )
    const [date, setDate] = useState('')
    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        save({
            expectedVersion: branch.version,
            reason: form.get('reason'),
            paused: admin ? !branch.adminPaused : form.has('paused'),
            ...(admin
                ? {}
                : {
                      travelMinutes: Number(form.get('travel')),
                      prepMinutes: Number(form.get('prep')),
                      schedule: { weekly, exceptions },
                  }),
        })
    }
    return (
        <UiForm data-yp-control="" onSubmit={submit}>
            <p>
                {branch.timezone} ·{' '}
                {branch.adminPaused
                    ? 'Paused by admin'
                    : branch.paused
                      ? 'Paused by restaurant'
                      : 'Using scheduled hours'}
            </p>
            {branch.capacity && (
                <p>
                    Oven capacity · {branch.capacity.free} of{' '}
                    {branch.capacity.total} free
                </p>
            )}
            {!admin && (
                <>
                    <label>
                        Estimated delivery after preparation (minutes)
                        <UiInput data-yp-control=""
                            required
                            type="number"
                            name="travel"
                            min="1"
                            max="240"
                            defaultValue={branch.travelMinutes}
                        />
                    </label>
                    <label>
                        Preparation time (minutes)
                        <UiInput data-yp-control=""
                            required
                            type="number"
                            name="prep"
                            min="1"
                            max="1440"
                            defaultValue={branch.prepMinutes ?? ''}
                        />
                    </label>
                    <label>
                        <UiInput data-yp-control=""
                            type="checkbox"
                            name="paused"
                            defaultChecked={branch.paused}
                        />{' '}
                        Pause new orders
                    </label>
                    <p>
                        Use 24:00 for midnight. An earlier end time means the
                        following day.
                    </p>
                    {days.map((day, i) => (
                        <details key={day}>
                            <summary>
                                {day} ·{' '}
                                {weekly[i]
                                    .map((p) => p.start + '–' + p.end)
                                    .join(', ') || 'Closed'}
                            </summary>
                            <Periods
                                value={weekly[i]}
                                change={(periods) =>
                                    setWeekly(
                                        weekly.map((p, j) =>
                                            j === i ? periods : p,
                                        ),
                                    )
                                }
                            />
                        </details>
                    ))}
                    <h3>Holiday exceptions</h3>
                    <label>
                        Date
                        <UiInput data-yp-control=""
                            type="date"
                            value={date}
                            onChange={(e) => setDate(e.target.value)}
                        />
                    </label>
                    <UiButton data-yp-control=""
                        type="button"
                        isDisabled={!date || Object.hasOwn(exceptions, date)}
                        className="minor"
                        onPress={() => {
                            setExceptions({ ...exceptions, [date]: [] })
                            setDate('')
                        }}
                    >
                        Add exception
                    </UiButton>
                    {Object.keys(exceptions)
                        .sort()
                        .map((key) => (
                            <div key={key}>
                                <b>{key}</b>
                                <Periods
                                    value={exceptions[key]}
                                    change={(value) =>
                                        setExceptions({
                                            ...exceptions,
                                            [key]: value,
                                        })
                                    }
                                />
                                <UiButton data-yp-control=""
                                    type="button"
                                    className="minor"
                                    onPress={() => {
                                        const next = { ...exceptions }
                                        delete next[key]
                                        setExceptions(next)
                                    }}
                                >
                                    Use regular hours
                                </UiButton>
                            </div>
                        ))}
                </>
            )}
            <label>
                Reason
                <UiInput data-yp-control="" required name="reason" maxLength={500} />
            </label>
            <UiButton data-yp-control="" type="submit">
                {admin
                    ? branch.adminPaused
                        ? 'Lift admin pause'
                        : 'Pause this branch'
                    : 'Save hours'}
            </UiButton>
        </UiForm>
    )
}

function Products({ branch, token }: { branch: string; token: string }) {
    const [stock, setStock] = useState<Inventory>()
    const [error, setError] = useState('')
    const [busy, setBusy] = useState(false)
    async function load() {
        try {
            setStock(
                await api<Inventory>(
                    'business/availability?branchId=' + branch,
                    token,
                ),
            )
            setError('')
        } catch {
            setError('Cannot load inventory.')
        }
    }
    async function saveIngredient(
        e: FormEvent<HTMLFormElement>,
        item: Ingredient,
    ) {
        e.preventDefault()
        const amount = new FormData(e.currentTarget).get('portions')
        setBusy(true)
        try {
            await api(
                'business/availability/ingredients',
                token,
                {
                    branchId: branch,
                    ingredient: item.key,
                    revision: stock?.revision,
                    expectedVersion: item.version,
                    portions: amount === '' ? null : Number(amount),
                },
                'PATCH',
            )
            await load()
        } catch {
            setError(
                'Stock may have changed. Refresh inventory before trying again.',
            )
        } finally {
            setBusy(false)
        }
    }
    async function save(e: FormEvent<HTMLFormElement>, item: Stock) {
        e.preventDefault()
        const data = new FormData(e.currentTarget)
        setBusy(true)
        try {
            const pause = Number(data.get('pause'))
            await api(
                'business/availability',
                token,
                {
                    branchId: branch,
                    itemId: item.itemId,
                    revision: stock?.revision,
                    expectedVersion: item.version,
                    available: data.has('available'),
                    remaining:
                        data.get('remaining') === ''
                            ? null
                            : Number(data.get('remaining')),
                    disabledExtras: data.getAll('disabled'),
                    pausedUntil: data.has('resume')
                        ? null
                        : pause
                          ? new Date(Date.now() + pause * 60000).toISOString()
                          : item.pausedUntil,
                },
                'PATCH',
            )
            await load()
        } catch {
            setError(
                'Check the current menu and stock version. Refresh before trying again.',
            )
        } finally {
            setBusy(false)
        }
    }
    return (
        <fieldset disabled={busy}>
            <UiButton data-yp-control="" type="button" className="minor" onPress={() => void load()}>
                {stock ? 'Refresh inventory' : 'Load inventory'}
            </UiButton>
            {error && <p role="alert">{error}</p>}
            {stock && !stock.items.length && <p>No published products yet.</p>}
            {stock && stock.ingredients.length > 0 && (
                <details>
                    <summary>Shared ingredient stock</summary>
                    <p>
                        Use standard portions, in steps of half a portion. Leave
                        blank for untracked stock. Zero blocks recipes that need
                        this ingredient.
                    </p>
                    {stock.ingredients.map((item) => (
                        <UiForm data-yp-control=""
                            key={item.key + ':' + item.version}
                            onSubmit={(e) => void saveIngredient(e, item)}
                        >
                            <label>
                                {item.key}
                                <UiInput data-yp-control=""
                                    name="portions"
                                    type="number"
                                    step="0.5"
                                    min="0"
                                    max="1000000"
                                    placeholder="Untracked"
                                    defaultValue={item.portions ?? ''}
                                />
                            </label>
                            <UiButton data-yp-control="" type="submit">Save portions</UiButton>
                        </UiForm>
                    ))}
                </details>
            )}
            {stock?.items.map((item) => (
                <details
                    key={
                        item.itemId + '-' + item.version + '-' + stock.revision
                    }
                >
                    <summary>
                        {item.name} ·{' '}
                        {item.needsReview
                            ? 'Review required'
                            : !item.available
                              ? 'Off'
                              : item.remaining === 0
                                ? 'Sold out'
                                : item.pausedUntil &&
                                    Date.parse(item.pausedUntil) > Date.now()
                                  ? 'Paused'
                                  : 'Enabled'}
                    </summary>
                    <UiForm data-yp-control="" onSubmit={(e) => void save(e, item)}>
                        <label>
                            <UiInput data-yp-control=""
                                name="available"
                                type="checkbox"
                                defaultChecked={item.available}
                            />{' '}
                            Available for menu revision {stock.revision}
                        </label>
                        <label>
                            Remaining units (blank for unlimited)
                            <UiInput data-yp-control=""
                                type="number"
                                min="0"
                                max="1000000"
                                name="remaining"
                                defaultValue={item.remaining ?? ''}
                            />
                        </label>
                        <label>
                            Pause for minutes
                            <UiInput data-yp-control=""
                                type="number"
                                name="pause"
                                min="1"
                                max="10080"
                            />
                        </label>
                        {item.pausedUntil && (
                            <label>
                                <UiInput data-yp-control="" type="checkbox" name="resume" /> Clear
                                pause ending{' '}
                                {new Date(item.pausedUntil).toLocaleString()}
                            </label>
                        )}
                        {!!item.extras.length && <b>Unavailable extras</b>}
                        {item.extras.map((key) => (
                            <label key={key}>
                                <UiInput data-yp-control=""
                                    name="disabled"
                                    type="checkbox"
                                    value={key}
                                    defaultChecked={item.disabledExtras.includes(
                                        key,
                                    )}
                                />
                                {key}
                            </label>
                        ))}
                        <UiButton data-yp-control="" type="submit">Save product</UiButton>
                    </UiForm>
                </details>
            ))}
        </fieldset>
    )
}
type Coverage = {
    version: number
    zones: { id: string; name: string; eligible: boolean; linked: boolean }[]
}

export function BranchZones({
    branchId,
    token,
}: {
    branchId: string
    token: string
}) {
    const decision = useDecision()
    const path = 'admin/resources/branches/' + branchId + '/zones'
    const [data, setData] = useState<Coverage>()
    const [revision, reload] = useState(0)
    const [saving, setSaving] = useState(false)
    const [message, setMessage] = useState('')
    const [error, setError] = useState('')
    useEffect(() => {
        let active = true
        api<Coverage>(path, token)
            .then((result) => {
                if (active) {
                    setData(result)
                    setError('')
                }
            })
            .catch(() => {
                if (active)
                    setError('Could not load coverage. Refresh to try again.')
            })
        return () => {
            active = false
        }
    }, [path, token, revision])
    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!data || saving) return
        const zoneIds = new FormData(event.currentTarget)
            .getAll('zones')
            .map(String)
        const removed = data.zones.filter(
            (z) => z.linked && !zoneIds.includes(z.id),
        )
        if (
            removed.length &&
            !(await decision.confirm('Remove coverage',
                'Remove ' +
                    removed.map((z) => z.name).join(', ') +
                    '? Unpaid reservations for these areas at this kitchen will expire.',
            ))
        )
            return
        setSaving(true)
        setError('')
        setMessage('')
        try {
            await api(
                path,
                token,
                { zoneIds, expectedVersion: data.version },
                'PUT',
            )
            setData(undefined)
            setMessage('Coverage saved.')
            reload((v) => v + 1)
        } catch (e) {
            setError(
                e instanceof Error && e.message === '409'
                    ? 'Coverage changed. Refresh before editing.'
                    : 'Check the selected areas and refresh coverage.',
            )
        } finally {
            setSaving(false)
        }
    }
    return (
        <fieldset disabled={saving}>
            <h3>Delivery areas</h3>
            {error && <p role="alert">{error}</p>}
            {message && <p role="status">{message}</p>}
            {data ? (
                data.zones.length ? (
                    <UiForm data-yp-control="" key={revision} onSubmit={save}>
                        {data.zones.map((z) => (
                            <label key={z.id}>
                                <UiInput data-yp-control=""
                                    type="checkbox"
                                    name="zones"
                                    value={z.id}
                                    defaultChecked={z.linked}
                                />
                                {z.name}
                                {!z.eligible ? ' · Not currently eligible' : ''}
                            </label>
                        ))}
                        <p>
                            Leave all areas unchecked to stop new orders for
                            this kitchen.
                        </p>
                        <UiButton data-yp-control="" type="submit">Save coverage</UiButton>
                    </UiForm>
                ) : (
                    <p>No active delivery areas match this kitchen.</p>
                )
            ) : (
                !error && <p>Loading coverage…</p>
            )}
            <UiButton data-yp-control=""
                type="button"
                className="minor"
                onPress={() => {
                    setData(undefined)
                    setError('')
                    setMessage('')
                    reload((v) => v + 1)
                }}
            >
                Refresh coverage
            </UiButton>
        </fieldset>
    )
}

export function BranchSettings({
    url,
    token,
    admin,
}: {
    url: string
    token: string
    admin: boolean
}) {
    const [branches, setBranches] = useState<Branch[]>()
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    async function load() {
        try {
            setBranches(await api<Branch[]>(url + '/branches/hours', token))
            setError('')
        } catch {
            setError('Unable to load branches.')
        }
    }
    async function save(id: string, body: object) {
        setBusy(true)
        try {
            await api(
                url + '/branches/' + id + (admin ? '/pause' : '/hours'),
                token,
                body,
                'PUT',
            )
            await load()
        } catch {
            setError(
                'Check the hours and refresh if another user has edited them.',
            )
        } finally {
            setBusy(false)
        }
    }
    return (
        <fieldset disabled={busy}>
            <UiButton data-yp-control="" className="minor" type="button" onPress={() => void load()}>
                {branches ? 'Refresh branches' : 'Branch settings'}
            </UiButton>
            {error && <p role="alert">{error}</p>}
            {branches && !branches.length && <p>No registered branches.</p>}
            {branches?.map((b) => (
                <details key={b.id}>
                    <summary>
                        {b.name} ·{' '}
                        {b.adminPaused
                            ? 'Admin pause'
                            : b.paused
                              ? 'Paused'
                              : 'Scheduled'}
                    </summary>
                    <Hours
                        key={b.version}
                        branch={b}
                        admin={admin}
                        save={(body) => void save(b.id, body)}
                    />
                    {admin && <BranchZones branchId={b.id} token={token} />}
                    {!admin && <Products branch={b.id} token={token} />}
                </details>
            ))}
        </fieldset>
    )
}
