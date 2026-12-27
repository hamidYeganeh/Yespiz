import BoundaryEditor, { CompareAreas, type Shape } from './BoundaryEditor'
import { Fragment, useState, useEffect, type FormEvent } from 'react'
import { api } from './panel-api'
import { BranchSettings, BranchZones, Ovens } from './BranchSettings'
import ShiftPlanner from './ShiftPlanner'
import KitchenQueue from './KitchenQueue'
type City = {
    boundary?: Shape
    id: string
    cityId: string
    country?: string
    name: string
}
type Branch = { id: string; version: number; name: string }
type Row = Branch & {
    published?: boolean
    geometry?: Shape
    boundary?: Shape
    countryId?: string
    timezone?: string
    priority?: number
    policyId?: string
    iso2?: string
    currency?: string
    locales?: string[]
    defaultLocale?: string
    cityId: string
    status: string
    point: { lat: number; lng: number }
    line: string
    phone: string
    deliveryNotes?: string
    postalCode?: string
    ownerId?: string
    reason?: string
    ovens?: { capacity: number }[]
}
type Member = {
    id: string
    courierName: string
    status: string
    version: number
    branchIds: string[]
}
const locations = 'admin/resources/locations/',
    tabs = ['countries', 'cities', 'zones']
function fields(event: FormEvent<HTMLFormElement>) {
    return (
        event.preventDefault(),
        Object.fromEntries(
            [...new FormData(event.currentTarget)].map(([l, a]) => [
                l,
                String(a).trim(),
            ]),
        )
    )
}
function address(values: Record<string, string>) {
    return {
        name: values.name,
        line: values.line,
        cityId: values.cityId,
        point: {
            lat: Number(values.lat),
            lng: Number(values.lng),
        },
    }
}
function addressFields(cities: City[], item?: Row) {
    return (
        <Fragment>
            <label>
                {'Name'}
                <input name="name" required defaultValue={item?.name} />
            </label>
            <label>
                {'City'}
                <select required name="cityId" defaultValue={item?.cityId}>
                    <option value="">{'Select city'}</option>
                    {cities.map((a) => (
                        <option key={a.id || a.cityId} value={a.id || a.cityId}>
                            {a.name} {a.country}
                        </option>
                    ))}
                </select>
            </label>
            <label>
                {'Street address'}
                <input required name="line" defaultValue={item?.line} />
            </label>
            <div className="yp-grid">
                {['lat', 'lng'].map((a) => (
                    <label key={a}>
                        {a === 'lat' ? 'Latitude' : 'Longitude'}
                        <input
                            type="number"
                            step="any"
                            name={a}
                            required
                            defaultValue={item?.point[a as 'lat' | 'lng']}
                        />
                    </label>
                ))}
            </div>
        </Fragment>
    )
}
export default function Operations({
    token,
    admin,
    markets,
}: {
    token: string
    admin: boolean
    markets: boolean
}) {
    const [parentId, selectParent] = useState('')
    const [kind, setKind] = useState('countries'),
        [items, setItems] = useState<Row[]>([]),
        [parents, setParents] = useState<City[]>([]),
        [editing, edit] = useState<Row>(),
        [error, fail] = useState(''),
        [notice, notify] = useState(''),
        [busy, wait] = useState(false),
        [revision, reload] = useState(0),
        path = markets
            ? locations + kind
            : admin
              ? 'admin/resources/restaurants'
              : 'business/restaurants',
        parentPath = markets
            ? kind === 'countries'
                ? ''
                : locations + (kind === 'cities' ? 'countries' : 'cities')
            : (admin ? 'admin' : 'business') + '/resources/locations/cities'
    useEffect(() => {
        let w = true
        return (
            Promise.all([
                api<Row[]>(path, token),
                parentPath
                    ? api<City[]>(parentPath, token)
                    : Promise.resolve([]),
            ])
                .then(([R, k]) => {
                    w && (setItems(R), setParents(k))
                })
                .catch(() => {
                    w &&
                        fail(
                            'Could not load records. Refresh or sign in again.',
                        )
                }),
            () => {
                w = false
            }
        )
    }, [path, parentPath, token, revision])
    async function save(w: string, R: unknown, k = false) {
        ;(wait(true), fail(''), notify(''))
        try {
            if (markets && w.startsWith(path + '/')) {
                const [id, action] = w.slice(path.length + 1).split('/')
                const impact = await api<Impact>(
                    path + '/' + id + '/history',
                    token,
                )
                if (
                    impact.version !==
                    (R as { expectedVersion: number }).expectedVersion
                )
                    throw Error('409')
                const operation =
                    action === 'restore'
                        ? 'Restore as a draft'
                        : action || 'Save as a draft'
                if (
                    !window.confirm(
                        operation +
                            ' · ' +
                            impact.history[0].snapshot.name +
                            '?\nLinked branches: ' +
                            impact.branches +
                            '\nOpen orders at these branches: ' +
                            impact.openOrders,
                    )
                )
                    return
            }
            const M = await api<Row>(w, token, R, k ? 'PUT' : 'POST')
            return (
                notify('Saved · ' + M.name + ' · ' + M.id),
                edit(void 0),
                selectParent(''),
                reload((A) => A + 1),
                M
            )
        } catch (M) {
            fail(
                M instanceof Error && M.message === '409'
                    ? 'Check the version, approval state and overlaps with published or paused zones.'
                    : markets && M instanceof Error && M.message === '422'
                      ? 'Check the boundary, city limits and parent record.'
                      : 'Could not save. Check the fields and permissions.',
            )
        } finally {
            wait(false)
        }
    }
    function submit(w: FormEvent<HTMLFormElement>) {
        const R = fields(w)
        try {
            const k = markets
                ? kind === 'countries'
                    ? {
                          ...R,
                          locales: R.locales.split(',').map((M) => M.trim()),
                      }
                    : kind === 'zones'
                      ? {
                            ...R,
                            priority: Number(R.priority),
                            geometry: JSON.parse(R.geometry),
                        }
                      : { ...R, boundary: JSON.parse(R.boundary) }
                : {
                      ...address(R),
                      ovens: Array.from(
                          {
                              length: Number(R.ovenCount),
                          },
                          (M, A) => ({
                              capacity: Number(R['oven' + A]),
                          }),
                      ),
                      phone: R.phone,
                      postalCode: R.postalCode,
                      deliveryNotes: R.deliveryNotes,
                      ...(editing
                          ? {
                                expectedVersion: editing.version,
                            }
                          : {}),
                  }
            save(
                path + (editing ? '/' + editing.id : ''),
                markets && editing
                    ? { ...k, expectedVersion: editing.version }
                    : k,
                !!editing,
            )
        } catch {
            fail('Enter a GeoJSON Polygon or MultiPolygon geometry.')
        }
    }
    return (
        <fieldset disabled={busy}>
            {!admin && !markets && <KitchenQueue token={token} />}
            <div className="yp-bar">
                {markets &&
                    tabs.map((w) => (
                        <button
                            key={w}
                            className={kind === w ? '' : 'minor'}
                            onClick={() => {
                                ;(setItems([]),
                                    setParents([]),
                                    edit(undefined),
                                    selectParent(''),
                                    setKind(w),
                                    fail(''),
                                    notify(''))
                            }}
                        >
                            {w}
                        </button>
                    ))}
                <button
                    className="minor"
                    onClick={() => {
                        ;(fail(''), reload((w) => w + 1))
                    }}
                >
                    {'Refresh'}
                </button>
            </div>
            {error && <p role="alert">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            <div className="yp-grid">
                <div>
                    {items.map((w) => {
                        const R = path + '/' + w.id,
                            k = w.version,
                            M = markets
                                ? {
                                      DRAFT: ['validate'],
                                      READY:
                                          kind === 'zones' && !w.published
                                              ? ['publish-version']
                                              : ['activate'],
                                      ACTIVE: ['pause'],
                                      PAUSED: ['activate', 'archive'],
                                  }[
                                      w.status as
                                          | 'DRAFT'
                                          | 'ACTIVE'
                                          | 'READY'
                                          | 'PAUSED'
                                  ] || []
                                : w.status === 'PENDING' && admin
                                  ? ['approve', 'reject']
                                  : ['DRAFT', 'REJECTED'].includes(w.status) &&
                                      w.ownerId
                                    ? ['submit']
                                    : []
                        return (
                            <article key={w.id + w.version}>
                                <small>
                                    {w.status}
                                    {' · v'}
                                    {w.version}
                                </small>
                                <h2>{w.name}</h2>
                                {markets && (
                                    <MarketHistory
                                        token={token}
                                        row={w}
                                        url={R}
                                        restore={(version, reason) =>
                                            void save(R + '/restore', {
                                                version,
                                                reason,
                                                expectedVersion: w.version,
                                            })
                                        }
                                    />
                                )}
                                {markets &&
                                    ['READY', 'DRAFT', 'PAUSED'].includes(
                                        w.status,
                                    ) && (
                                        <button
                                            type="button"
                                            className="minor"
                                            onClick={() => {
                                                edit(w)
                                                selectParent(
                                                    w.cityId ??
                                                        w.countryId ??
                                                        '',
                                                )
                                            }}
                                        >
                                            Edit as draft
                                        </button>
                                    )}
                                {w.ovens && (
                                    <p>
                                        {w.ovens.length}
                                        {' ovens ·'}{' '}
                                        {w.ovens
                                            .map((A) => A.capacity)
                                            .join(' + ')}{' '}
                                        {'='}{' '}
                                        {w.ovens.reduce(
                                            (A, q) => A + q.capacity,
                                            0,
                                        )}
                                    </p>
                                )}
                                {!markets && w.status === 'APPROVED' && (
                                    <BranchSettings
                                        url={R}
                                        token={token}
                                        admin={admin}
                                    />
                                )}
                                <p>
                                    {w.line} {w.phone}
                                </p>
                                <small>{w.id}</small>
                                <p>{w.reason}</p>
                                {!markets && admin && !w.ownerId && (
                                    <form
                                        onSubmit={(A) =>
                                            void save(
                                                R + '/owner',
                                                {
                                                    ...fields(A),
                                                    expectedVersion: k,
                                                },
                                                true,
                                            )
                                        }
                                    >
                                        <label>
                                            {'Business account ID'}
                                            <input required name="userId" />
                                        </label>
                                        <label>
                                            {'Reason'}
                                            <input name="reason" required />
                                        </label>
                                        <button>{'Assign owner'}</button>
                                    </form>
                                )}
                                {!markets &&
                                    !admin &&
                                    ['DRAFT', 'REJECTED'].includes(
                                        w.status,
                                    ) && (
                                        <button
                                            className="minor"
                                            onClick={() => edit(w)}
                                        >
                                            {'Edit'}
                                        </button>
                                    )}
                                {!!M.length && (
                                    <form
                                        onSubmit={(A) => {
                                            const q = (
                                                    (
                                                        A.nativeEvent as SubmitEvent
                                                    )
                                                        .submitter as HTMLButtonElement
                                                ).value,
                                                B = fields(A)
                                            save(R + '/' + q, {
                                                expectedVersion: k,
                                                ...B,
                                                ...(q === 'publish-version'
                                                    ? {
                                                          version: k,
                                                      }
                                                    : {}),
                                            })
                                        }}
                                    >
                                        {M[0] !== 'submit' && (
                                            <label>
                                                {'Reason'}
                                                <input name="reason" required />
                                            </label>
                                        )}
                                        <div className="yp-bar">
                                            {M.map((A) => (
                                                <button key={A} value={A}>
                                                    {A}
                                                </button>
                                            ))}
                                        </div>
                                    </form>
                                )}
                                {!markets &&
                                    w.status === 'APPROVED' &&
                                    (admin ? (
                                        <BranchForm item={w} token={token} />
                                    ) : (
                                        <Fleet url={R} token={token} />
                                    ))}
                            </article>
                        )
                    })}
                    {!items.length && <p>{'No records to display.'}</p>}
                </div>
                <article>
                    <h2>
                        {editing
                            ? markets
                                ? 'Edit ' + editing.name
                                : 'Edit restaurant'
                            : markets
                              ? 'New ' +
                                {
                                    countries: 'country',
                                    cities: 'city',
                                    zones: 'zone',
                                }[kind as 'countries' | 'cities' | 'zones']
                              : 'New restaurant'}
                    </h2>
                    <form
                        key={kind + (editing?.id || '') + revision}
                        onSubmit={submit}
                    >
                        {markets ? (
                            <Fragment>
                                <label>
                                    {'Name'}
                                    <input
                                        required
                                        name="name"
                                        defaultValue={editing?.name}
                                    />
                                </label>
                                {editing && (
                                    <label>
                                        Edit reason
                                        <input
                                            required
                                            maxLength={1000}
                                            name="reason"
                                        />
                                    </label>
                                )}
                                {kind === 'countries' ? (
                                    <Fragment>
                                        {[
                                            'iso2',
                                            'currency',
                                            'locales',
                                            'defaultLocale',
                                        ].map((w, R) => (
                                            <label key={w}>
                                                {
                                                    [
                                                        'Country code',
                                                        'Currency',
                                                        'Languages, comma separated',
                                                        'Default language',
                                                    ][R]
                                                }
                                                <input
                                                    required
                                                    name={w}
                                                    defaultValue={
                                                        w === 'locales'
                                                            ? editing?.locales?.join(
                                                                  ', ',
                                                              )
                                                            : editing?.[
                                                                  w as
                                                                      | 'iso2'
                                                                      | 'currency'
                                                                      | 'defaultLocale'
                                                              ]
                                                    }
                                                    placeholder={
                                                        [
                                                            'AT',
                                                            'EUR',
                                                            'de, en',
                                                            'de',
                                                        ][R]
                                                    }
                                                />
                                            </label>
                                        ))}
                                    </Fragment>
                                ) : (
                                    <Fragment>
                                        <label>
                                            {kind === 'cities'
                                                ? 'Country'
                                                : 'City'}
                                            <select
                                                required
                                                value={parentId}
                                                onChange={(event) =>
                                                    selectParent(
                                                        event.target.value,
                                                    )
                                                }
                                                name={
                                                    kind === 'cities'
                                                        ? 'countryId'
                                                        : 'cityId'
                                                }
                                            >
                                                <option
                                                    value=""
                                                    disabled={!!editing}
                                                >
                                                    {'Select parent'}
                                                </option>
                                                {parents.map((w) => (
                                                    <option
                                                        key={w.id}
                                                        disabled={
                                                            !!editing &&
                                                            w.id !== parentId
                                                        }
                                                        value={w.id}
                                                    >
                                                        {w.name}
                                                    </option>
                                                ))}
                                            </select>
                                        </label>
                                        {kind === 'cities' ? (
                                            <>
                                                <label>
                                                    {'Time zone'}
                                                    <input
                                                        required
                                                        name="timezone"
                                                        defaultValue={
                                                            editing?.timezone
                                                        }
                                                        placeholder="Europe/Vienna"
                                                    />
                                                </label>
                                                <BoundaryEditor
                                                    name="boundary"
                                                    initial={editing?.boundary}
                                                />
                                            </>
                                        ) : (
                                            <Fragment>
                                                <label>
                                                    {'Priority'}
                                                    <input
                                                        type="number"
                                                        name="priority"
                                                        defaultValue={
                                                            editing?.priority
                                                        }
                                                        required
                                                    />
                                                </label>
                                                <label>
                                                    {'Policy ID'}
                                                    <input
                                                        name="policyId"
                                                        defaultValue={
                                                            editing?.policyId
                                                        }
                                                        required
                                                    />
                                                </label>
                                                <BoundaryEditor
                                                    name="geometry"
                                                    city={
                                                        parents.find(
                                                            (p) =>
                                                                p.id ===
                                                                parentId,
                                                        )?.boundary
                                                    }
                                                    initial={editing?.geometry}
                                                />
                                            </Fragment>
                                        )}
                                    </Fragment>
                                )}
                            </Fragment>
                        ) : (
                            <Fragment>
                                {addressFields(parents, editing)}
                                <Ovens initial={editing?.ovens} />
                                <label>
                                    {'Phone'}
                                    <input
                                        required
                                        type="tel"
                                        name="phone"
                                        defaultValue={editing?.phone}
                                        placeholder="+43…"
                                    />
                                </label>
                                <label>
                                    {'Postal code'}
                                    <input
                                        name="postalCode"
                                        defaultValue={editing?.postalCode}
                                    />
                                </label>
                                <label>
                                    {'Delivery notes'}
                                    <textarea
                                        name="deliveryNotes"
                                        defaultValue={editing?.deliveryNotes}
                                    />
                                </label>
                            </Fragment>
                        )}
                        <button>
                            {editing ? 'Save changes' : 'Create draft'}
                        </button>
                        {editing && (
                            <button
                                type="button"
                                className="minor"
                                onClick={() => {
                                    edit(undefined)
                                    selectParent('')
                                }}
                            >
                                {'Cancel'}
                            </button>
                        )}
                    </form>
                </article>
            </div>
        </fieldset>
    )
}
function BranchForm({ item, token }: { item: Row; token: string }) {
    const [branch, setBranch] = useState<Branch>(),
        [message, report] = useState('')
    return (
        <details>
            <summary>Register a branch</summary>
            {branch ? (
                <>
                    <BranchZones branchId={branch.id} token={token} />
                    <button
                        type="button"
                        className="minor"
                        onClick={() => {
                            setBranch(undefined)
                            report('')
                        }}
                    >
                        Register another branch
                    </button>
                </>
            ) : (
                <form
                    onSubmit={async (event) => {
                        const b = fields(event)
                        const form = event.currentTarget
                        const button = form.querySelector(
                            'button[type=submit]',
                        ) as HTMLButtonElement
                        button.disabled = true
                        try {
                            const result = await api<Branch>(
                                'admin/resources/restaurants/' +
                                    item.id +
                                    '/branches',
                                token,
                                {
                                    ...address(b),
                                    cityId: item.cityId,
                                    ovens: Array.from(
                                        { length: Number(b.ovenCount) },
                                        (_, i) => ({
                                            capacity: Number(b['oven' + i]),
                                        }),
                                    ),
                                },
                            )
                            setBranch(result)
                            report('Branch created · ' + result.name)
                        } catch {
                            report(
                                'Check the branch address and oven capacities.',
                            )
                        } finally {
                            button.disabled = false
                        }
                    }}
                >
                    <Fragment>
                        <Ovens initial={item.ovens} />
                        <label>
                            {'Branch name'}
                            <input name="name" required />
                        </label>
                        <label>
                            {'Street address'}
                            <input
                                name="line"
                                required
                                defaultValue={item.line}
                            />
                        </label>
                        <label>
                            {'Latitude'}
                            <input
                                required
                                name="lat"
                                type="number"
                                step="any"
                                defaultValue={item.point.lat}
                            />
                        </label>
                        <label>
                            {'Longitude'}
                            <input
                                required
                                name="lng"
                                type="number"
                                step="any"
                                defaultValue={item.point.lng}
                            />
                        </label>
                    </Fragment>
                    <button type="submit">Create branch</button>
                </form>
            )}
            <p role="status">{message}</p>
        </details>
    )
}
function Fleet({ url, token }: { url: string; token: string }) {
    const [branches, setBranches] = useState<Branch[]>([]),
        [members, setMembers] = useState<Member[]>([]),
        [error, fail] = useState('')
    async function refresh() {
        try {
            ;(setBranches(await api(url + '/branches', token)),
                setMembers(await api(url + '/couriers', token)),
                fail(''))
        } catch {
            fail('Unable to load fleet.')
        }
    }
    return (
        <details
            onToggle={(n) => {
                n.currentTarget.open && refresh()
            }}
        >
            <summary>{'Manage fleet'}</summary>
            {branches.length ? (
                <form
                    onSubmit={async (n) => {
                        const t = fields(n)
                        try {
                            if (
                                !(
                                    await api<Member[]>(
                                        url +
                                            '/couriers/search?query=' +
                                            encodeURIComponent(t.courierId),
                                        token,
                                    )
                                ).length
                            )
                                return fail('No approved courier with this ID.')
                            ;(await api(url + '/couriers/invitations', token, {
                                courierId: t.courierId,
                                branchIds: [t.branch],
                            }),
                                await refresh())
                        } catch {
                            fail(
                                'Check the courier ID, active branches and previous invitations.',
                            )
                        }
                    }}
                >
                    <label>
                        {'Courier ID'}
                        <input name="courierId" required />
                    </label>
                    <label>
                        {'Branch'}
                        <select name="branch">
                            {branches.map((n) => (
                                <option key={n.id} value={n.id}>
                                    {n.name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <button>{'Invite courier'}</button>
                </form>
            ) : (
                <p>{'No branches registered.'}</p>
            )}
            {error && <p role="alert">{error}</p>}
            {members.map((n) => (
                <div key={n.id}>
                    <p>
                        {n.courierName}
                        {' · '}
                        {n.status}
                    </p>
                    {n.status === 'ACTIVE' && (
                        <ShiftPlanner
                            url={url + '/couriers/' + n.id + '/shifts'}
                            token={token}
                            branches={branches.filter((t) =>
                                n.branchIds.includes(t.id),
                            )}
                        />
                    )}
                    {['INVITED', 'ACTIVE'].includes(n.status) && (
                        <form
                            onSubmit={async (t) => {
                                const r = fields(t)
                                try {
                                    ;(await api(
                                        url + '/couriers/' + n.id + '/suspend',
                                        token,
                                        {
                                            reason: r.reason,
                                            expectedVersion: n.version,
                                        },
                                    ),
                                        await refresh())
                                } catch {
                                    fail('Refresh and try again.')
                                }
                            }}
                        >
                            <label>
                                {'Reason'}
                                <input name="reason" required />
                            </label>
                            <button className="minor">{'Suspend'}</button>
                        </form>
                    )}
                </div>
            ))}
        </details>
    )
}
type Impact = {
    version: number
    branches: number
    openOrders: number
    history: {
        version: number
        action: string
        at: string
        reason: string | null
        snapshot: Row
    }[]
}
function MarketHistory({
    token,
    url,
    row,
    restore,
}: {
    token: string
    url: string
    row: Row
    restore: (version: number, reason: string) => void
}) {
    const [result, set] = useState<Impact>()
    const [error, fail] = useState(false)
    const [selected, select] = useState(0)
    const entry =
        result?.history.find((h) => h.version === selected) ??
        result?.history[1] ??
        result?.history[0]
    const shape = row.geometry ?? row.boundary
    const previous = entry?.snapshot.geometry ?? entry?.snapshot.boundary
    return (
        <details
            onToggle={async (e) => {
                if (!e.currentTarget.open) return
                try {
                    const response = await api<Impact>(url + '/history', token)
                    if (response.version !== row.version) throw Error()
                    set(response)
                    fail(false)
                } catch {
                    fail(true)
                    set(undefined)
                }
            }}
        >
            <summary>Impact and versions</summary>
            {error && (
                <p role="alert">
                    Could not load this version. Refresh the list.
                </p>
            )}
            {result && entry && (
                <>
                    <p>
                        {result.branches} linked branches · {result.openOrders}{' '}
                        open orders at these branches
                    </p>
                    <label>
                        Compare version
                        <select
                            value={entry.version}
                            onChange={(e) => select(Number(e.target.value))}
                        >
                            {result.history.map((h) => (
                                <option key={h.version} value={h.version}>
                                    v{h.version} · {h.action} ·{' '}
                                    {new Date(h.at).toLocaleString()}
                                </option>
                            ))}
                        </select>
                    </label>
                    <p>{entry.reason}</p>
                    {shape && previous && (
                        <CompareAreas current={shape} prior={previous} />
                    )}
                    <details>
                        <summary>Saved settings</summary>
                        <pre
                            style={{
                                whiteSpace: 'pre-wrap',
                                overflowWrap: 'anywhere',
                            }}
                        >
                            {JSON.stringify(entry.snapshot, null, 2)}
                        </pre>
                    </details>
                    {entry.version < row.version &&
                        !['ACTIVE', 'ARCHIVED'].includes(row.status) && (
                            <form
                                key={entry.version}
                                onSubmit={(e) => {
                                    e.preventDefault()
                                    restore(
                                        entry.version,
                                        String(
                                            new FormData(e.currentTarget).get(
                                                'reason',
                                            ),
                                        ),
                                    )
                                }}
                            >
                                <label>
                                    Reason for restore
                                    <input
                                        required
                                        name="reason"
                                        maxLength={1000}
                                    />
                                </label>
                                <button className="minor">
                                    Restore v{entry.version} as draft
                                </button>
                            </form>
                        )}
                </>
            )}
        </details>
    )
}
