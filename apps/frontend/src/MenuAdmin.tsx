import { useState, useEffect } from 'react'
import { api } from './panel-api'
type Rule = {
    key: string
    max: number
    cents: number
    less: boolean
    remove: boolean
}
type Item = {
    id: string
    name: string
    price: number
    sourcePrice: number
    category: string
    available: boolean
    promo?: boolean
    priceApproved: boolean
    key?: string
    packaging?: {
        container: string
        volumeMl: number
        label: string
        depositCents: number
        alcoholFree: true
    }
    size?: string
    rules: Rule[]
    ingredients: string[]
    allergens: string[]
    crossContact: string
}
type Catalog = { items: Item[]; revision: number; currency: string }
const path = 'admin/resources/menu'
type City = { id: string; name: string; countryId: string; status: string }
export default function MenuAdmin({ token }: { token: string }) {
    const [cities, setCities] = useState<City[]>()
    const [selected, selectCity] = useState('')
    const [failed, fail] = useState(false)
    useEffect(() => {
        let live = true
        Promise.all([
            api<City[]>('admin/resources/locations/cities', token),
            api<City[]>('admin/resources/locations/countries', token),
        ])
            .then(([list, countries]) => {
                if (live)
                    setCities(
                        list
                            .filter(
                                (c) =>
                                    c.status !== 'ARCHIVED' &&
                                    countries.some(
                                        (p) =>
                                            p.id === c.countryId &&
                                            p.status !== 'ARCHIVED',
                                    ),
                            )
                            .map((c) => ({
                                ...c,
                                name:
                                    c.name +
                                    ' · ' +
                                    countries.find((p) => p.id === c.countryId)
                                        ?.name,
                            })),
                    )
            })
            .catch(() => {
                if (live) fail(true)
            })
        return () => {
            live = false
        }
    }, [token])
    if (failed)
        return <p role="alert">Could not load cities. Reopen Menu to retry.</p>
    if (!cities) return <p>Loading cities…</p>
    if (!cities.length)
        return <p>Create a country and city in Markets first.</p>
    const city =
        cities.find((c) => c.id === selected) ??
        (cities.length === 1 ? cities[0] : undefined)
    return (
        <>
            <label>
                City menu
                <select
                    value={city?.id ?? ''}
                    onChange={(e) => selectCity(e.target.value)}
                >
                    <option disabled value="">
                        Select a city
                    </option>
                    {cities.map((c) => (
                        <option key={c.id} value={c.id}>
                            {c.name}
                        </option>
                    ))}
                </select>
            </label>
            {city && (
                <ReferralSettings
                    key={'referral-' + city.id}
                    city={city}
                    token={token}
                />
            )}
            {city && (
                <CityMenu
                    key={city.id}
                    city={city}
                    token={token}
                    cities={cities}
                />
            )}
        </>
    )
}
type ReferralConfig = {
    currency: string
    version: number
    rule: null | {
        enabled: boolean
        percent: number
        capCents: number
        minimumCents: number
    }
}
function ReferralSettings({ city, token }: { city: City; token: string }) {
    const url = 'admin/resources/referrals?cityId=' + city.id
    const [data, set] = useState<ReferralConfig>()
    const [busy, wait] = useState(false)
    const [message, show] = useState('')
    const [attempt, reload] = useState(0)
    useEffect(() => {
        let alive = true
        api<ReferralConfig>(url, token)
            .then((result) => {
                if (alive) {
                    set(result)
                    show('')
                }
            })
            .catch(() => {
                if (alive) show('Could not load the invitation discount.')
            })
        return () => {
            alive = false
        }
    }, [url, token, attempt])
    return (
        <details>
            <summary>First order invitation discount · {city.name}</summary>
            <p>
                Applies to items before deposit and delivery. The larger of the
                invitation discount and a promo code applies. Eligibility ends
                at the first successful payment.
            </p>
            {data && (
                <form
                    key={data.version}
                    onSubmit={async (e) => {
                        e.preventDefault()
                        const fields = new FormData(e.currentTarget)
                        const cents = (key: string) =>
                            Math.round(Number(fields.get(key)) * 100)
                        const rule = {
                            enabled: fields.has('enabled'),
                            percent: Number(fields.get('percent')),
                            capCents: cents('cap'),
                            minimumCents: cents('minimum'),
                        }
                        wait(true)
                        show('')
                        try {
                            set(
                                await api<ReferralConfig>(
                                    url,
                                    token,
                                    { expectedVersion: data.version, rule },
                                    'PUT',
                                ),
                            )
                            show('Invitation discount saved.')
                        } catch {
                            set(undefined)
                            show(
                                'Could not confirm changes. Reload the latest city settings.',
                            )
                        } finally {
                            wait(false)
                        }
                    }}
                >
                    <fieldset disabled={busy}>
                        <label>
                            <input
                                name="enabled"
                                type="checkbox"
                                defaultChecked={data.rule?.enabled ?? false}
                            />{' '}
                            Enable invitation discount
                        </label>
                        <label>
                            Discount (%)
                            <input
                                type="number"
                                name="percent"
                                required
                                min={1}
                                max={100}
                                defaultValue={data.rule?.percent}
                            />
                        </label>
                        <label>
                            Maximum discount ({data.currency})
                            <input
                                type="number"
                                name="cap"
                                required
                                min="0.01"
                                step="0.01"
                                max="1000000"
                                defaultValue={
                                    data.rule
                                        ? data.rule.capCents / 100
                                        : undefined
                                }
                            />
                        </label>
                        <label>
                            Minimum purchase ({data.currency})
                            <input
                                type="number"
                                name="minimum"
                                required
                                min="0"
                                step="0.01"
                                max="1000000"
                                defaultValue={
                                    data.rule ? data.rule.minimumCents / 100 : 0
                                }
                            />
                        </label>
                        <button>Save invitation discount</button>
                    </fieldset>
                </form>
            )}
            {message && <p role="status">{message}</p>}
            {!data && message && (
                <button onClick={() => reload((v) => v + 1)}>
                    Reload city settings
                </button>
            )}
        </details>
    )
}
function CityMenu({
    token,
    city,
    cities,
}: {
    token: string
    city: City
    cities: City[]
}) {
    const scope = '?cityId=' + city.id
    const [catalog, setCatalog] = useState<Catalog>()
    const [error, setError] = useState('')
    const [query, setQuery] = useState('')
    const [selected, select] = useState('')
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState('')
    const [refresh, reload] = useState(0)
    useEffect(() => {
        let current = true
        api<Catalog>(path + '/items' + scope, token)
            .then((c) => {
                if (current) {
                    setCatalog(c)
                    setError('')
                }
            })
            .catch(() => {
                if (current) setError('Could not load the draft.')
            })
        return () => {
            current = false
        }
    }, [token, refresh, scope])
    async function change(url: string, body?: object, method = 'PUT') {
        setBusy(true)
        setError('')
        setNotice('')
        try {
            await api(path + url + scope, token, body, method)
            setCatalog(await api<Catalog>(path + '/items' + scope, token))
            setNotice(
                url === '/versions/publish'
                    ? 'Published.'
                    : 'Draft saved. Customer prices change only after publication.',
            )
        } catch (e) {
            setError(
                e instanceof Error && e.message === '409'
                    ? 'Check the current revision and approved products. Refresh before retrying.'
                    : 'Check your entries or sign in again.',
            )
        } finally {
            setBusy(false)
        }
    }
    const item =
        catalog?.items.find((i) => i.id === selected) ?? catalog?.items[0]
    const url = '/items/' + item?.id
    const enabled = catalog?.items.filter((i) => i.available).length ?? 0
    return (
        <fieldset disabled={busy}>
            <div className="yp-bar">
                <small>
                    {city.name} · {catalog?.currency} · Draft{' '}
                    {catalog?.revision} · {enabled} of{' '}
                    {catalog?.items.length ?? 0} enabled
                </small>
                <button className="minor" onClick={() => reload((v) => v + 1)}>
                    Refresh
                </button>
            </div>
            {error && <p role="alert">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            {catalog && cities.length > 1 && (
                <details>
                    <summary>Copy a draft from another city</summary>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault()
                            const sourceCityId = String(
                                new FormData(e.currentTarget).get('source'),
                            )
                            if (
                                window.confirm(
                                    'Replace the draft in ' +
                                        city.name +
                                        '? All price approvals and product availability will be reset. The published menu will stay unchanged.',
                                )
                            )
                                void change(
                                    '/copy',
                                    {
                                        sourceCityId,
                                        expectedVersion: catalog.revision,
                                    },
                                    'POST',
                                )
                        }}
                    >
                        <label>
                            Source city
                            <select name="source" required defaultValue="">
                                <option disabled value="">
                                    Choose source
                                </option>
                                {cities
                                    .filter((c) => c.id !== city.id)
                                    .map((c) => (
                                        <option key={c.id} value={c.id}>
                                            {c.name}
                                        </option>
                                    ))}
                            </select>
                        </label>
                        <p>
                            Recipes and product information will be copied.
                            Confirm each local price and review each product
                            before publishing.
                        </p>
                        <button type="submit" className="minor">
                            Replace draft
                        </button>
                    </form>
                </details>
            )}
            {catalog && !item && (
                <p>Import the menu draft to start reviewing products.</p>
            )}
            {catalog && item && (
                <div className="yp-grid">
                    <div>
                        <article>
                            <h2>Products</h2>
                            <label>
                                Filter by name or category
                                <input
                                    type="search"
                                    value={query}
                                    onChange={(e) => setQuery(e.target.value)}
                                />
                            </label>
                            <div className="yp-products">
                                {catalog.items
                                    .filter((i) =>
                                        (i.name + ' ' + i.category)
                                            .toLowerCase()
                                            .includes(query.toLowerCase()),
                                    )
                                    .map((i) => (
                                        <button
                                            key={i.id}
                                            className={
                                                i.id === item.id ? '' : 'minor'
                                            }
                                            onClick={() => {
                                                select(i.id)
                                                setNotice('')
                                                setError('')
                                            }}
                                        >
                                            <span>
                                                {i.name} · {catalog.currency}
                                                {(i.price / 100).toFixed(2)}
                                            </span>
                                            <small>
                                                {i.available
                                                    ? 'Enabled'
                                                    : i.priceApproved
                                                      ? 'Price confirmed'
                                                      : 'Sample price'}
                                            </small>
                                        </button>
                                    ))}
                            </div>
                        </article>
                        <article>
                            <h2>Publish menu</h2>
                            <p>
                                Only the {enabled} enabled products will be
                                visible. Disabled products will be removed from
                                the current menu.
                            </p>
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault()
                                    void change(
                                        (
                                            (e.nativeEvent as SubmitEvent)
                                                .submitter as HTMLButtonElement
                                        )?.value === 'publish'
                                            ? '/versions/publish'
                                            : '/versions',
                                        {
                                            expectedVersion: catalog.revision,
                                            reason: new FormData(
                                                e.currentTarget,
                                            ).get('reason'),
                                        },
                                        'POST',
                                    )
                                }}
                            >
                                <label>
                                    Release reason
                                    <input required name="reason" />
                                </label>
                                <label>
                                    <input type="checkbox" required /> I
                                    reviewed this release
                                </label>
                                <button className="minor" value="snapshot">
                                    Save draft snapshot
                                </button>
                                <button value="publish">
                                    Publish revision {catalog.revision}
                                </button>
                            </form>
                        </article>
                    </div>
                    <div key={item.id + '-' + catalog.revision}>
                        <article>
                            <small>
                                {item.id} · {item.category} {item.size}
                            </small>
                            <h2>{item.name}</h2>
                            <p>
                                Imported sample {catalog.currency}
                                {(item.sourcePrice / 100).toFixed(2)}
                            </p>
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault()
                                    void change(url + '/price', {
                                        price: Math.round(
                                            Number(
                                                new FormData(
                                                    e.currentTarget,
                                                ).get('price'),
                                            ) * 100,
                                        ),
                                    })
                                }}
                            >
                                <label>
                                    Customer price ({catalog.currency})
                                    <input
                                        type="number"
                                        step=".01"
                                        min=".01"
                                        max="999.99"
                                        required
                                        name="price"
                                        defaultValue={(
                                            item.price / 100
                                        ).toFixed(2)}
                                    />
                                </label>
                                <button>Confirm this price</button>
                                {item.priceApproved && (
                                    <button
                                        type="button"
                                        className="minor"
                                        onClick={() =>
                                            void change(
                                                url + '/price',
                                                undefined,
                                                'DELETE',
                                            )
                                        }
                                    >
                                        Reset to published price
                                    </button>
                                )}
                            </form>
                        </article>
                        {!!item.rules.length && (
                            <article>
                                <details>
                                    <summary>Recipe and extras</summary>
                                    <form
                                        onSubmit={(e) => {
                                            e.preventDefault()
                                            const data = new FormData(
                                                e.currentTarget,
                                            )
                                            void change(url + '/recipes', {
                                                id: item.id,
                                                previous: item.rules,
                                                rules: item.rules.map((r) => ({
                                                    ...r,
                                                    max: Number(
                                                        data.get(
                                                            r.key + '-max',
                                                        ),
                                                    ),
                                                    cents: Number(
                                                        data.get(
                                                            r.key + '-cost',
                                                        ),
                                                    ),
                                                    remove: data.has(
                                                        r.key + '-remove',
                                                    ),
                                                    less: data.has(
                                                        r.key + '-less',
                                                    ),
                                                })),
                                            })
                                        }}
                                    >
                                        {item.rules.map((r) => (
                                            <div key={r.key}>
                                                <b>{r.key}</b>
                                                <label>
                                                    Extra portions
                                                    <input
                                                        type="number"
                                                        name={r.key + '-max'}
                                                        required
                                                        min={
                                                            item.ingredients.includes(
                                                                r.key,
                                                            )
                                                                ? 0
                                                                : 1
                                                        }
                                                        max={
                                                            r.key ===
                                                            'pizzaDough'
                                                                ? 0
                                                                : 3
                                                        }
                                                        defaultValue={r.max}
                                                    />
                                                </label>
                                                <label>
                                                    Price per portion (cents)
                                                    <input
                                                        type="number"
                                                        name={r.key + '-cost'}
                                                        required
                                                        min="0"
                                                        max="9999"
                                                        defaultValue={r.cents}
                                                    />
                                                </label>
                                                {item.ingredients.includes(
                                                    r.key,
                                                ) &&
                                                    r.key !== 'pizzaDough' && (
                                                        <div className="yp-bar">
                                                            <label>
                                                                <input
                                                                    type="checkbox"
                                                                    name={
                                                                        r.key +
                                                                        '-less'
                                                                    }
                                                                    defaultChecked={
                                                                        r.less
                                                                    }
                                                                />
                                                                Half
                                                            </label>
                                                            <label>
                                                                <input
                                                                    type="checkbox"
                                                                    name={
                                                                        r.key +
                                                                        '-remove'
                                                                    }
                                                                    defaultChecked={
                                                                        r.remove
                                                                    }
                                                                />
                                                                Remove
                                                            </label>
                                                        </div>
                                                    )}
                                            </div>
                                        ))}
                                        <button>
                                            Save recipe and reset review
                                        </button>
                                    </form>
                                </details>
                            </article>
                        )}
                        {item.priceApproved && (
                            <article>
                                <h2>Product review</h2>
                                <p>{item.ingredients.join(', ')}</p>
                                <form
                                    onSubmit={(e) => {
                                        e.preventDefault()
                                        const data = new FormData(
                                            e.currentTarget,
                                        )
                                        void change(url + '/review', {
                                            expectedVersion: catalog.revision,
                                            allergens: String(
                                                data.get('allergens'),
                                            )
                                                .split(',')
                                                .map((x) => x.trim())
                                                .filter(Boolean),
                                            crossContact: data.get('contact'),
                                            enabled: data.has('enabled'),
                                            promo: data.has('promo'),
                                            packaging:
                                                !item.key && data.has('enabled')
                                                    ? {
                                                          container:
                                                              data.get(
                                                                  'container',
                                                              ),
                                                          volumeMl: Number(
                                                              data.get(
                                                                  'volume',
                                                              ),
                                                          ),
                                                          label: data.get(
                                                              'label',
                                                          ),
                                                          alcoholFree:
                                                              data.has(
                                                                  'nonAlcoholic',
                                                              ),
                                                          depositCents:
                                                              data.get(
                                                                  'deposit',
                                                              ) === ''
                                                                  ? null
                                                                  : Number(
                                                                        data.get(
                                                                            'deposit',
                                                                        ),
                                                                    ),
                                                      }
                                                    : undefined,
                                        })
                                    }}
                                >
                                    {!item.key && (
                                        <fieldset>
                                            <legend>
                                                Drink packaging · Austria
                                            </legend>
                                            <label>
                                                Container
                                                <select
                                                    name="container"
                                                    defaultValue={
                                                        item.packaging
                                                            ?.container ?? ''
                                                    }
                                                >
                                                    <option value="">
                                                        Select container
                                                    </option>
                                                    {[
                                                        'pet',
                                                        'can',
                                                        'glass',
                                                        'carton',
                                                        'other',
                                                    ].map((value) => (
                                                        <option
                                                            key={value}
                                                            value={value}
                                                        >
                                                            {value.toUpperCase()}
                                                        </option>
                                                    ))}
                                                </select>
                                            </label>
                                            <label>
                                                Volume (ml)
                                                <input
                                                    type="number"
                                                    min="1"
                                                    max="20000"
                                                    name="volume"
                                                    defaultValue={
                                                        item.packaging
                                                            ?.volumeMl ??
                                                        item.size?.split(' ')[0]
                                                    }
                                                />
                                            </label>
                                            <label>
                                                Label information
                                                <textarea
                                                    name="label"
                                                    maxLength={500}
                                                    defaultValue={
                                                        item.packaging?.label
                                                    }
                                                />
                                            </label>
                                            <label>
                                                Deposit
                                                <select
                                                    name="deposit"
                                                    defaultValue={
                                                        item.packaging
                                                            ?.depositCents ?? ''
                                                    }
                                                >
                                                    <option value="">
                                                        Select deposit
                                                    </option>
                                                    <option value="0">
                                                        Exempt
                                                    </option>
                                                    <option value="25">
                                                        €0.25 per container
                                                    </option>
                                                </select>
                                            </label>
                                            <label>
                                                <input
                                                    name="nonAlcoholic"
                                                    type="checkbox"
                                                    defaultChecked={
                                                        item.packaging
                                                            ?.alcoholFree
                                                    }
                                                />{' '}
                                                Confirmed alcohol-free
                                            </label>
                                        </fieldset>
                                    )}
                                    <label>
                                        Allergens, comma separated
                                        <input
                                            name="allergens"
                                            defaultValue={item.allergens.join(
                                                ', ',
                                            )}
                                        />
                                    </label>
                                    <label>
                                        Cross-contact information
                                        <textarea
                                            name="contact"
                                            required
                                            defaultValue={item.crossContact}
                                        />
                                    </label>
                                    <label>
                                        <input type="checkbox" required /> I
                                        verified the product information
                                    </label>
                                    <label>
                                        <input
                                            type="checkbox"
                                            name="enabled"
                                            defaultChecked={item.available}
                                        />{' '}
                                        Include in next release
                                    </label>
                                    {item.key && (
                                        <label>
                                            <input
                                                type="checkbox"
                                                name="promo"
                                                defaultChecked={item.promo}
                                            />{' '}
                                            Feature in this city’s offers at the
                                            approved price
                                        </label>
                                    )}
                                    <button>Save review</button>
                                </form>
                            </article>
                        )}
                    </div>
                </div>
            )}
        </fieldset>
    )
}
