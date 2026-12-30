import { useDecision } from '../shared/DecisionDialog'
import { Choice } from '@/features/shared/Choice'
import {
    Input as UiInput,
    Button as UiButton,
    Form as UiForm,
    TextArea as UiTextArea,
} from '@heroui/react'
import BoundaryEditor, { CompareAreas, type Shape } from './BoundaryEditor'
import { Fragment, useState, useEffect, type FormEvent } from 'react'
import { api } from '../../panel-api'
import { BranchSettings, BranchZones, Ovens } from './BranchSettings'
import ShiftPlanner from './ShiftPlanner'
import KitchenQueue from '../kitchen/KitchenQueue'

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
                <UiInput
                    data-yp-control=""
                    required
                    name="name"
                    defaultValue={item?.name}
                />
            </label>
            <Choice
                required
                name="cityId"
                defaultValue={item?.cityId}
                label={'City'}
                options={[
                    { id: '', label: 'Select city' },
                    ...cities.map((a) => ({
                        id: a.id || a.cityId,
                        label: [a.name, ' ', a.country].join(''),
                    })),
                ]}
            />
            <label>
                {'Street address'}
                <UiInput
                    data-yp-control=""
                    required
                    name="line"
                    defaultValue={item?.line}
                />
            </label>
            <div className="yp-grid">
                {['lat', 'lng'].map((a) => (
                    <label key={a}>
                        {a === 'lat' ? 'Latitude' : 'Longitude'}
                        <UiInput
                            data-yp-control=""
                            required
                            type="number"
                            step="any"
                            name={a}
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
    const decision = useDecision()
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
                    !(await decision.confirm('Apply change',
                        operation +
                            ' · ' +
                            impact.history[0].snapshot.name +
                            '?\nLinked branches: ' +
                            impact.branches +
                            '\nOpen orders at these branches: ' +
                            impact.openOrders,
                    ))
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
            <div className={markets ? 'yp-bar yp-tabs' : 'yp-bar'}>
                {!markets && <h2>Restaurant list · {items.length}</h2>}
                {markets &&
                    tabs.map((w) => (
                        <UiButton
                            data-yp-control=""
                            type="button"
                            key={w}
                            className={kind === w ? '' : 'minor'}
                            onPress={() => {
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
                        </UiButton>
                    ))}
                <UiButton
                    data-yp-control=""
                    type="button"
                    className="minor"
                    onPress={() => {
                        ;(fail(''), reload((w) => w + 1))
                    }}
                >
                    {'Refresh'}
                </UiButton>
            </div>
            {error && <p role="alert">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            <div className="yp-grid">
                <div>
                    {!items.length && !busy && !error && (
                        <div className="yp-empty">
                            No {markets ? kind : 'restaurants'} to display.
                        </div>
                    )}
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
                                <small
                                    className="yp-badge"
                                    data-status={w.status}
                                >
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
                                        <UiButton
                                            data-yp-control=""
                                            type="button"
                                            className="minor"
                                            onPress={() => {
                                                edit(w)
                                                selectParent(
                                                    w.cityId ??
                                                        w.countryId ??
                                                        '',
                                                )
                                            }}
                                        >
                                            Edit as draft
                                        </UiButton>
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
                                    <UiForm
                                        data-yp-control=""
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
                                            <UiInput
                                                data-yp-control=""
                                                required
                                                name="userId"
                                            />
                                        </label>
                                        <label>
                                            {'Reason'}
                                            <UiInput
                                                data-yp-control=""
                                                required
                                                name="reason"
                                            />
                                        </label>
                                        <UiButton
                                            data-yp-control=""
                                            type="submit"
                                        >
                                            {'Assign owner'}
                                        </UiButton>
                                    </UiForm>
                                )}
                                {!markets &&
                                    !admin &&
                                    ['DRAFT', 'REJECTED'].includes(
                                        w.status,
                                    ) && (
                                        <UiButton
                                            data-yp-control=""
                                            type="button"
                                            className="minor"
                                            onPress={() => edit(w)}
                                        >
                                            {'Edit'}
                                        </UiButton>
                                    )}
                                {!!M.length && (
                                    <UiForm
                                        data-yp-control=""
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
                                                <UiInput
                                                    data-yp-control=""
                                                    required
                                                    name="reason"
                                                />
                                            </label>
                                        )}
                                        <div className="yp-bar">
                                            {M.map((A) => (
                                                <UiButton
                                                    data-yp-control=""
                                                    type="submit"
                                                    key={A}
                                                    value={A}
                                                >
                                                    {A}
                                                </UiButton>
                                            ))}
                                        </div>
                                    </UiForm>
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
                    <UiForm
                        data-yp-control=""
                        key={kind + (editing?.id || '') + revision}
                        onSubmit={submit}
                    >
                        {markets ? (
                            <Fragment>
                                <label>
                                    {'Name'}
                                    <UiInput
                                        data-yp-control=""
                                        required
                                        name="name"
                                        defaultValue={editing?.name}
                                    />
                                </label>
                                {editing && (
                                    <label>
                                        Edit reason
                                        <UiInput
                                            data-yp-control=""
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
                                                <UiInput
                                                    data-yp-control=""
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
                                        <Choice
                                            required
                                            value={parentId}
                                            name={
                                                kind === 'cities'
                                                    ? 'countryId'
                                                    : 'cityId'
                                            }
                                            onChange={(selectedValue) =>
                                                selectParent(selectedValue)
                                            }
                                            label={
                                                kind === 'cities'
                                                    ? 'Country'
                                                    : 'City'
                                            }
                                            options={[
                                                {
                                                    id: '',
                                                    label: 'Select parent',
                                                    disabled: !!editing,
                                                },
                                                ...parents.map((w) => ({
                                                    id: w.id,
                                                    label: w.name,
                                                    disabled:
                                                        !!editing &&
                                                        w.id !== parentId,
                                                })),
                                            ]}
                                        />
                                        {kind === 'cities' ? (
                                            <>
                                                <label>
                                                    {'Time zone'}
                                                    <UiInput
                                                        data-yp-control=""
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
                                                    <UiInput
                                                        data-yp-control=""
                                                        required
                                                        type="number"
                                                        name="priority"
                                                        defaultValue={
                                                            editing?.priority
                                                        }
                                                    />
                                                </label>
                                                <label>
                                                    {'Policy ID'}
                                                    <UiInput
                                                        data-yp-control=""
                                                        required
                                                        name="policyId"
                                                        defaultValue={
                                                            editing?.policyId
                                                        }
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
                                    <UiInput
                                        data-yp-control=""
                                        required
                                        type="tel"
                                        name="phone"
                                        defaultValue={editing?.phone}
                                        placeholder="+43…"
                                    />
                                </label>
                                <label>
                                    {'Postal code'}
                                    <UiInput
                                        data-yp-control=""
                                        name="postalCode"
                                        defaultValue={editing?.postalCode}
                                    />
                                </label>
                                <label>
                                    {'Delivery notes'}
                                    <UiTextArea
                                        data-yp-control=""
                                        name="deliveryNotes"
                                        defaultValue={editing?.deliveryNotes}
                                    />
                                </label>
                            </Fragment>
                        )}
                        <UiButton data-yp-control="" type="submit">
                            {editing ? 'Save changes' : 'Create draft'}
                        </UiButton>
                        {editing && (
                            <UiButton
                                data-yp-control=""
                                type="button"
                                className="minor"
                                onPress={() => {
                                    edit(undefined)
                                    selectParent('')
                                }}
                            >
                                {'Cancel'}
                            </UiButton>
                        )}
                    </UiForm>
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
                    <UiButton
                        data-yp-control=""
                        type="button"
                        className="minor"
                        onPress={() => {
                            setBranch(undefined)
                            report('')
                        }}
                    >
                        Register another branch
                    </UiButton>
                </>
            ) : (
                <UiForm
                    data-yp-control=""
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
                            <UiInput data-yp-control="" required name="name" />
                        </label>
                        <label>
                            {'Street address'}
                            <UiInput
                                data-yp-control=""
                                required
                                name="line"
                                defaultValue={item.line}
                            />
                        </label>
                        <label>
                            {'Latitude'}
                            <UiInput
                                data-yp-control=""
                                required
                                name="lat"
                                type="number"
                                step="any"
                                defaultValue={item.point.lat}
                            />
                        </label>
                        <label>
                            {'Longitude'}
                            <UiInput
                                data-yp-control=""
                                required
                                name="lng"
                                type="number"
                                step="any"
                                defaultValue={item.point.lng}
                            />
                        </label>
                    </Fragment>
                    <UiButton data-yp-control="" type="submit">
                        Create branch
                    </UiButton>
                </UiForm>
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
                <UiForm
                    data-yp-control=""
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
                        <UiInput data-yp-control="" required name="courierId" />
                    </label>
                    <Choice
                        name="branch"
                        label={'Branch'}
                        options={[
                            ...branches.map((n) => ({
                                id: n.id,
                                label: n.name,
                            })),
                        ]}
                    />
                    <UiButton data-yp-control="" type="submit">
                        {'Invite courier'}
                    </UiButton>
                </UiForm>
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
                        <UiForm
                            data-yp-control=""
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
                                <UiInput
                                    data-yp-control=""
                                    required
                                    name="reason"
                                />
                            </label>
                            <UiButton
                                data-yp-control=""
                                type="submit"
                                className="minor"
                            >
                                {'Suspend'}
                            </UiButton>
                        </UiForm>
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
                    <Choice
                        value={entry.version}
                        onChange={(selectedValue) =>
                            select(Number(selectedValue))
                        }
                        label="Compare version"
                        options={[
                            ...result.history.map((h) => ({
                                id: h.version,
                                label: [
                                    'v',
                                    h.version,
                                    ' · ',
                                    h.action,
                                    ' ·',
                                    ' ',
                                    new Date(h.at).toLocaleString(),
                                ].join(''),
                            })),
                        ]}
                    />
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
                            <UiForm
                                data-yp-control=""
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
                                    <UiInput
                                        data-yp-control=""
                                        required
                                        name="reason"
                                        maxLength={1000}
                                    />
                                </label>
                                <UiButton
                                    data-yp-control=""
                                    type="submit"
                                    className="minor"
                                >
                                    Restore v{entry.version} as draft
                                </UiButton>
                            </UiForm>
                        )}
                </>
            )}
        </details>
    )
}
