import OrderOperations from './OrderOperations'
import KitchenOffers from './KitchenOffers'
import SupportInbox from './SupportInbox'
import MenuAdmin from './MenuAdmin'
import PaymentSettings from './PaymentSettings'
import { api } from './panel-api'
import Operations from './Operations'
import { useEffect, useState, type FormEvent } from 'react'
import './panel.css'

type Ticket = {
    id: string
    userId: string
    name: string
    email: string
    vehicleType?: string
    model?: string
    plate?: string
    phone?: string
    note?: string
    status: string
    version: number
    reason?: string
}
type Roles = {
    businessRequest?: Pick<Ticket, 'status' | 'reason'>
    memberships: {
        id: string
        role: string
        status: string
        version: number
        scopeType: string
    }[]
}
type Login = { token: string; user: { userName: string; email: string } }
type Challenge = { challengeId: string }
type Proof = { verificationToken: string }
type Stage = 'login' | 'code' | 'reset'

export default function Panel({ admin }: { admin: boolean }) {
    const [thread, setThread] = useState('')
    const [page, setPage] = useState('Access')
    const auth = (admin ? 'admin' : 'business') + '/account/auth/'
    const [login, setLogin] = useState<Login>()
    const [email, setEmail] = useState('')
    const [stage, setStage] = useState<Stage>('login')
    const [challenge, setChallenge] = useState('')
    const [proof, setProof] = useState('')
    const [reset, setReset] = useState(false)
    const [roles, setRoles] = useState<Roles>()
    const [tickets, setTickets] = useState<Ticket[]>([])
    const [riders, setRiders] = useState(false)
    const queue = (driver: boolean) =>
        driver
            ? 'admin/resources/couriers/applications'
            : 'admin/account/roles/requests'
    const [filter, setFilter] = useState('PENDING')
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [target, setTarget] = useState<{
        userId: string
        name: string
        email?: string
        phone?: string
        roles: Roles
    }>()
    const token = login?.token
    function clear() {
        setTarget(undefined)
        setThread('')
        setPage('Access')
        setLogin(undefined)
        setStage('login')
        setChallenge('')
        setProof('')
        setRoles(undefined)
        setTickets([])
        setEmail('')
        setReset(false)
    }
    async function run(fn: () => Promise<void>) {
        if (busy) return
        setBusy(true)
        setError('')
        setNotice('')
        try {
            await fn()
        } catch (e) {
            const status = e instanceof Error ? e.message : ''
            if (status === '401' && login) clear()
            setError(
                (
                    {
                        401: 'Please check your credentials or sign in again.',
                        403: 'Access denied.',
                        409: 'This record has changed. Refresh and try again.',
                        422: 'Please check the fields.',
                        429: 'Please wait before requesting another code.',
                    } as Record<string, string>
                )[status] || 'Request failed. Please try again.',
            )
        } finally {
            setBusy(false)
        }
    }
    async function refresh(key = token, status = filter, driver = riders) {
        if (admin)
            setTickets(
                await api<Ticket[]>(queue(driver) + '?status=' + status, key),
            )
        else setRoles(await api<Roles>('account/roles', key))
    }
    async function requestCode(recovery: boolean, password?: string) {
        const next = await api<Challenge>(
            auth + (password ? 'sign-in' : 'otp'),
            '',
            password
                ? { email, password }
                : {
                      email,
                      purpose: recovery ? 'password-reset' : 'sign-in',
                      ...(challenge && !recovery
                          ? { loginChallengeId: challenge }
                          : {}),
                  },
        )
        setReset(recovery)
        setChallenge(next.challengeId)
        setStage('code')
    }
    function submit(e: FormEvent<HTMLFormElement>) {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const password = String(form.get('password') || '')
        void run(async () => {
            if (stage === 'login') return requestCode(false, password)
            if (stage === 'reset') {
                await api(auth + 'password/reset', '', {
                    verificationToken: proof,
                    password,
                })
                clear()
                setNotice('Password updated. Sign in again.')
                return
            }
            const result = await api<Login | Proof>(auth + 'otp/confirm', '', {
                challengeId: challenge,
                otp: form.get('otp'),
            })
            if ('verificationToken' in result) {
                setProof(result.verificationToken)
                setStage('reset')
                return
            }
            setLogin(result)
            setProof('')
            setChallenge('')
            await refresh(result.token)
        })
    }
    const latest = roles?.businessRequest
    const active = roles?.memberships.some(
        (m) => m.role === 'BUSINESS' && m.status === 'ACTIVE',
    )
    return (
        <main className="yp-panel">
            <header>
                <strong>
                    yespiz<span>.</span>
                </strong>
                <span>{admin ? 'Administration' : 'Business'}</span>
                {login && (
                    <button
                        disabled={busy}
                        onClick={() =>
                            void run(async () => {
                                await api(auth + 'sign-out', token, {})
                                clear()
                            })
                        }
                    >
                        Sign out
                    </button>
                )}
            </header>
            <section className={login ? 'yp-work' : 'yp-login'}>
                <small>
                    {login
                        ? login.user.email
                        : 'YESPIZ  /  ' + (admin ? 'ADMIN' : 'RESTAURANTS')}
                </small>
                <h1>
                    {!login
                        ? stage === 'login'
                            ? 'Sign in'
                            : stage === 'code'
                              ? 'Check your email'
                              : 'Choose a password'
                        : admin && page !== 'Access'
                          ? page
                          : admin
                            ? riders
                                ? 'Courier applications'
                                : 'Business requests'
                            : active
                              ? 'My restaurants'
                              : 'Business access'}
                </h1>
                {error && <p role="alert">{error}</p>}
                {notice && <p role="status">{notice}</p>}
                {admin && login && (
                    <nav className="yp-bar">
                        {[
                            'Access',
                            'Markets',
                            'Restaurants',
                            'Menu',
                            'Payments',
                            'Operations',
                            'Delivery',
                            'Support',
                        ].map((x) => (
                            <button
                                key={x}
                                className={page === x ? '' : 'minor'}
                                onClick={() => {
                                    setThread('')
                                    setPage(x)
                                }}
                            >
                                {x}
                            </button>
                        ))}
                    </nav>
                )}
                <fieldset disabled={busy}>
                    {login && !admin && active && (
                        <KitchenOffers token={login.token} />
                    )}
                    {login && admin && page === 'Operations' ? (
                        <OrderOperations
                            token={login.token}
                            openThread={(id) => {
                                setThread(id)
                                setPage('Support')
                            }}
                        />
                    ) : login && admin && page === 'Support' ? (
                        <SupportInbox
                            key={thread}
                            token={login.token}
                            initialThread={thread}
                        />
                    ) : login && admin && page === 'Delivery' ? (
                        <Incidents token={login.token} />
                    ) : login && admin && page === 'Payments' ? (
                        <PaymentSettings token={login.token} />
                    ) : login && admin && page === 'Menu' ? (
                        <MenuAdmin token={login.token} />
                    ) : login && (admin ? page !== 'Access' : active) ? (
                        <Operations
                            key={page}
                            token={login.token}
                            admin={admin}
                            markets={page === 'Markets'}
                        />
                    ) : !login ? (
                        <form key={stage} onSubmit={submit}>
                            {stage === 'login' ? (
                                <>
                                    <label>
                                        Email
                                        <input
                                            type="email"
                                            autoComplete="email"
                                            required
                                            value={email}
                                            onChange={(e) =>
                                                setEmail(e.target.value)
                                            }
                                        />
                                    </label>
                                    <label>
                                        Password
                                        <input
                                            type="password"
                                            autoComplete="current-password"
                                            name="password"
                                            required={admin}
                                        />
                                    </label>
                                    {!admin && (
                                        <p>
                                            Leave the password empty if you
                                            haven’t set one yet.
                                        </p>
                                    )}
                                </>
                            ) : stage === 'code' ? (
                                <>
                                    <p>
                                        Enter the six-digit code sent to {email}
                                        .
                                    </p>
                                    <label>
                                        Verification code
                                        <input
                                            name="otp"
                                            required
                                            autoComplete="one-time-code"
                                            inputMode="numeric"
                                            pattern="[0-9]{6}"
                                            maxLength={6}
                                        />
                                    </label>
                                </>
                            ) : (
                                <label>
                                    New password
                                    <input
                                        required
                                        autoComplete="new-password"
                                        type="password"
                                        name="password"
                                        minLength={8}
                                    />
                                    <span>
                                        Use uppercase, lowercase and a number.
                                    </span>
                                </label>
                            )}
                            <button>
                                {stage === 'login'
                                    ? 'Continue'
                                    : stage === 'code'
                                      ? 'Verify'
                                      : 'Save password'}
                            </button>
                            {stage === 'login' ? (
                                <button
                                    className="minor"
                                    type="button"
                                    disabled={!email}
                                    onClick={() =>
                                        void run(() => requestCode(true))
                                    }
                                >
                                    Forgot password?
                                </button>
                            ) : (
                                <>
                                    {stage === 'code' && (
                                        <button
                                            className="minor"
                                            type="button"
                                            onClick={() =>
                                                void run(() =>
                                                    requestCode(reset),
                                                )
                                            }
                                        >
                                            Resend code
                                        </button>
                                    )}
                                    <button
                                        type="button"
                                        className="minor"
                                        onClick={() => {
                                            clear()
                                            setError('')
                                        }}
                                    >
                                        Back to sign in
                                    </button>
                                </>
                            )}
                        </form>
                    ) : (
                        <>
                            <div className="yp-bar">
                                {admin && (
                                    <select
                                        aria-label="Queue"
                                        value={riders ? 'riders' : 'business'}
                                        onChange={(e) => {
                                            const next =
                                                e.target.value === 'riders'
                                            void run(async () => {
                                                await refresh(
                                                    token,
                                                    filter,
                                                    next,
                                                )
                                                setRiders(next)
                                            })
                                        }}
                                    >
                                        <option value="business">
                                            Business
                                        </option>
                                        <option value="riders">Couriers</option>
                                    </select>
                                )}
                                {admin && (
                                    <select
                                        aria-label="Status"
                                        value={filter}
                                        onChange={(e) => {
                                            const value = e.target.value
                                            void run(async () => {
                                                await refresh(token, value)
                                                setFilter(value)
                                            })
                                        }}
                                    >
                                        {[
                                            'PENDING',
                                            'APPROVED',
                                            'REJECTED',
                                        ].map((x) => (
                                            <option key={x}>{x}</option>
                                        ))}
                                    </select>
                                )}
                                <button
                                    className="minor"
                                    onClick={() => void run(() => refresh())}
                                >
                                    Refresh
                                </button>
                            </div>
                            {admin ? (
                                <div className="yp-grid">
                                    <div>
                                        {!tickets.length && !busy && !error && (
                                            <p>No requests in this view.</p>
                                        )}
                                        {tickets.map((t) => (
                                            <article key={t.id}>
                                                <h2>{t.name}</h2>
                                                <p>
                                                    {[
                                                        t.email,
                                                        t.phone,
                                                        t.vehicleType,
                                                        t.model,
                                                        t.plate,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </p>
                                                <small>{t.userId}</small>
                                                <p>{t.note}</p>
                                                {!riders && (
                                                    <button
                                                        type="button"
                                                        className="minor"
                                                        onClick={() =>
                                                            void run(
                                                                async () => {
                                                                    const current =
                                                                        await api<Ticket>(
                                                                            'admin/account/roles/requests/' +
                                                                                t.id,
                                                                            token,
                                                                        )
                                                                    await refresh()
                                                                    setNotice(
                                                                        'Request ' +
                                                                            current.status +
                                                                            ' · v' +
                                                                            current.version +
                                                                            ' · ' +
                                                                            current.name,
                                                                    )
                                                                },
                                                            )
                                                        }
                                                    >
                                                        Check latest status
                                                    </button>
                                                )}
                                                {t.status === 'PENDING' ? (
                                                    <form
                                                        onSubmit={(e) => {
                                                            e.preventDefault()
                                                            const reason =
                                                                new FormData(
                                                                    e.currentTarget,
                                                                ).get('reason')
                                                            const action = (
                                                                (
                                                                    e.nativeEvent as SubmitEvent
                                                                )
                                                                    .submitter as HTMLButtonElement
                                                            ).value
                                                            void run(
                                                                async () => {
                                                                    await api(
                                                                        queue(
                                                                            riders,
                                                                        ) +
                                                                            '/' +
                                                                            t.id +
                                                                            '/' +
                                                                            action,
                                                                        token,
                                                                        {
                                                                            reason,
                                                                            expectedVersion:
                                                                                t.version,
                                                                        },
                                                                    )
                                                                    await refresh()
                                                                },
                                                            )
                                                        }}
                                                    >
                                                        <label>
                                                            Decision reason
                                                            <input
                                                                name="reason"
                                                                required
                                                            />
                                                        </label>
                                                        <div className="yp-bar">
                                                            <button value="approve">
                                                                Approve role
                                                            </button>
                                                            <button
                                                                className="minor"
                                                                value="reject"
                                                            >
                                                                Reject
                                                            </button>
                                                        </div>
                                                    </form>
                                                ) : (
                                                    <p>{t.reason}</p>
                                                )}
                                            </article>
                                        ))}
                                    </div>
                                    <article>
                                        <h2>Assign a role</h2>
                                        <AuditTrail token={token!} />
                                        <form
                                            onSubmit={(e) => {
                                                e.preventDefault()
                                                const query = String(
                                                    new FormData(
                                                        e.currentTarget,
                                                    ).get('query'),
                                                ).trim()
                                                setTarget(undefined)
                                                void run(async () => {
                                                    const matches = await api<
                                                        {
                                                            userId: string
                                                            name: string
                                                            email?: string
                                                            phone?: string
                                                        }[]
                                                    >(
                                                        'admin/account/users?query=' +
                                                            encodeURIComponent(
                                                                query,
                                                            ),
                                                        token,
                                                    )
                                                    if (matches.length !== 1) {
                                                        setNotice(
                                                            'No unique match. Check the email, phone or account ID.',
                                                        )
                                                        return
                                                    }
                                                    const person = matches[0]!
                                                    const roles =
                                                        await api<Roles>(
                                                            'admin/account/users/' +
                                                                person.userId +
                                                                '/roles',
                                                            token,
                                                        )
                                                    setTarget({
                                                        ...person,
                                                        roles,
                                                    })
                                                })
                                            }}
                                        >
                                            <label>
                                                Email, mobile number or account
                                                ID
                                                <input
                                                    required
                                                    maxLength={254}
                                                    name="query"
                                                    onChange={() =>
                                                        setTarget(undefined)
                                                    }
                                                />
                                            </label>
                                            <button>Find account</button>
                                        </form>
                                        {target && (
                                            <div role="status">
                                                <strong>{target.name}</strong>
                                                <p>
                                                    {target.email}{' '}
                                                    {target.phone}
                                                </p>
                                                <p>
                                                    {target.roles.memberships
                                                        .map(
                                                            (m) =>
                                                                m.role +
                                                                ' · ' +
                                                                m.status,
                                                        )
                                                        .join(', ') ||
                                                        'No roles'}
                                                </p>
                                                {target.roles.memberships
                                                    .filter(
                                                        (m) =>
                                                            m.scopeType ===
                                                                'account' &&
                                                            [
                                                                'BUSINESS',
                                                                'RIDER',
                                                            ].includes(
                                                                m.role,
                                                            ) &&
                                                            m.status !==
                                                                'REVOKED',
                                                    )
                                                    .map((m) => (
                                                        <form
                                                            key={m.id}
                                                            onSubmit={(e) => {
                                                                e.preventDefault()
                                                                const reason =
                                                                    String(
                                                                        new FormData(
                                                                            e.currentTarget,
                                                                        ).get(
                                                                            'reason',
                                                                        ) || '',
                                                                    ).trim()
                                                                if (!reason)
                                                                    return
                                                                void run(
                                                                    async () => {
                                                                        await api(
                                                                            'admin/account/users/' +
                                                                                target.userId +
                                                                                '/roles/' +
                                                                                m.id +
                                                                                '/revoke',
                                                                            token,
                                                                            {
                                                                                reason,
                                                                                expectedVersion:
                                                                                    m.version,
                                                                            },
                                                                        )
                                                                        setTarget(
                                                                            undefined,
                                                                        )
                                                                        setNotice(
                                                                            m.role +
                                                                                ' revoked.',
                                                                        )
                                                                        await refresh()
                                                                    },
                                                                )
                                                            }}
                                                        >
                                                            <input
                                                                name="reason"
                                                                required
                                                                aria-label={
                                                                    'Reason to revoke ' +
                                                                    m.role
                                                                }
                                                                placeholder="Reason for revocation"
                                                            />
                                                            <button type="submit">
                                                                Revoke {m.role}
                                                            </button>
                                                        </form>
                                                    ))}
                                            </div>
                                        )}
                                        <form
                                            key={target?.userId ?? 'manual'}
                                            onSubmit={(e) => {
                                                e.preventDefault()
                                                const form = e.currentTarget
                                                const data = new FormData(form)
                                                void run(async () => {
                                                    await api(
                                                        'admin/account/users/' +
                                                            encodeURIComponent(
                                                                String(
                                                                    data.get(
                                                                        'id',
                                                                    ),
                                                                ),
                                                            ) +
                                                            '/roles',
                                                        token,
                                                        {
                                                            role: data.get(
                                                                'role',
                                                            ),
                                                            reason: data.get(
                                                                'reason',
                                                            ),
                                                        },
                                                    )
                                                    form.reset()
                                                    setTarget(undefined)
                                                    setNotice('Role assigned.')
                                                    await refresh()
                                                })
                                            }}
                                        >
                                            <label>
                                                Account ID
                                                <input
                                                    name="id"
                                                    defaultValue={
                                                        target?.userId
                                                    }
                                                    readOnly={!!target}
                                                    required
                                                />
                                            </label>
                                            <label>
                                                Role
                                                <select name="role">
                                                    <option>BUSINESS</option>
                                                    <option>RIDER</option>
                                                    <option>CUSTOMER</option>
                                                </select>
                                            </label>
                                            <label>
                                                Reason
                                                <input name="reason" required />
                                            </label>
                                            <button>Assign role</button>
                                        </form>
                                    </article>
                                </div>
                            ) : (
                                roles && (
                                    <article>
                                        {active ? (
                                            <p>
                                                Business access is active. Each
                                                restaurant needs separate
                                                approval before taking orders.
                                            </p>
                                        ) : latest?.status === 'PENDING' ? (
                                            <>
                                                <h2>Under review</h2>
                                                <p>
                                                    Your request is with the
                                                    Yespiz team.
                                                </p>
                                            </>
                                        ) : (
                                            <>
                                                {latest?.status ===
                                                    'REJECTED' && (
                                                    <p>
                                                        Request declined ·{' '}
                                                        {latest.reason}
                                                    </p>
                                                )}
                                                <form
                                                    onSubmit={(e) => {
                                                        e.preventDefault()
                                                        const data =
                                                            new FormData(
                                                                e.currentTarget,
                                                            )
                                                        void run(async () => {
                                                            await api(
                                                                'account/roles',
                                                                token,
                                                                {
                                                                    role: 'BUSINESS',
                                                                    phone:
                                                                        data.get(
                                                                            'phone',
                                                                        ) ||
                                                                        undefined,
                                                                    note:
                                                                        data.get(
                                                                            'note',
                                                                        ) ||
                                                                        undefined,
                                                                },
                                                            )
                                                            await refresh()
                                                        })
                                                    }}
                                                >
                                                    <p>
                                                        Request access to
                                                        register your
                                                        restaurant.
                                                    </p>
                                                    <label>
                                                        Contact phone
                                                        <input
                                                            name="phone"
                                                            type="tel"
                                                            placeholder="+43…"
                                                        />
                                                    </label>
                                                    <label>
                                                        Note
                                                        <textarea
                                                            name="note"
                                                            rows={4}
                                                        />
                                                    </label>
                                                    <button>
                                                        Request business access
                                                    </button>
                                                </form>
                                            </>
                                        )}
                                    </article>
                                )
                            )}
                        </>
                    )}
                </fieldset>
            </section>
        </main>
    )
}
function AuditTrail({ token }: { token: string }) {
    const [events, setEvents] = useState<
        {
            actorId: string
            action: string
            at: string
            resourceId: string
            reason: string
        }[]
    >()
    const [busy, wait] = useState(false)
    const [failed, fail] = useState(false)
    return (
        <details>
            <summary>Role and market history</summary>
            <button
                type="button"
                disabled={busy}
                onClick={async () => {
                    wait(true)
                    fail(false)
                    try {
                        setEvents(await api('admin/resources/audit', token))
                    } catch {
                        fail(true)
                    } finally {
                        wait(false)
                    }
                }}
            >
                {busy ? 'Loading…' : 'Load latest 200 events'}
            </button>
            {failed && <p role="alert">Could not refresh history.</p>}
            {events?.length === 0 && <p>No events yet.</p>}
            <ol
                style={{
                    maxHeight: 320,
                    overflow: 'auto',
                    overflowWrap: 'anywhere',
                }}
            >
                {events?.map((row, i) => (
                    <li key={i}>
                        <strong>{row.action}</strong>
                        <p>
                            {new Date(row.at).toLocaleString()} · {row.reason}
                        </p>
                        <small>
                            Actor {row.actorId}
                            <br />
                            Resource {row.resourceId}
                        </small>
                    </li>
                ))}
            </ol>
        </details>
    )
}
function Incidents({ token }: { token: string }) {
    const [rows, set] = useState<
        {
            id: string
            reference: string
            courierName: string
            branchName: string
            reportedAt: string
            report: { reason: string; note?: string }
        }[]
    >()
    const [error, fail] = useState('')
    const [revision, reload] = useState(0)
    const [alerts, setAlerts] = useState<
        {
            id: string
            reference: string
            branchName: string
            expired: boolean
            declines: number
            offerUntil: string
            eligibleCouriers: number
            delayMinutes: number
            promisedAt: string
        }[]
    >([])
    const path = 'admin/delivery/incidents'
    useEffect(() => {
        let alive = true
        const refresh = async () => {
            try {
                const [data, dispatch] = await Promise.all([
                    api<NonNullable<typeof rows>>(path, token),
                    api<typeof alerts>('admin/delivery/dispatch-alerts', token),
                ])
                if (alive) {
                    setAlerts(dispatch)
                    fail('')
                }
                if (alive) set(data)
            } catch {
                if (alive) fail('Unable to load incidents.')
            }
        }
        void refresh()
        const timer = setInterval(refresh, 20000)
        return () => {
            alive = false
            clearInterval(timer)
        }
    }, [token, revision])
    return (
        <section>
            <h2>Dispatch alerts · {alerts.length}</h2>
            <div aria-live="polite">
                {alerts.map((a) => (
                    <article key={a.id}>
                        <strong>
                            {a.branchName} · #
                            {a.reference.slice(2, 10).toUpperCase()}
                        </strong>
                        <p>
                            {a.expired
                                ? 'Offer expired. Contact the kitchen to reoffer.'
                                : a.eligibleCouriers === 0
                                  ? 'No eligible courier. Check shift coverage now.'
                                  : 'Waiting for acceptance.'}{' '}
                            · {a.declines} declined
                        </p>
                        <small>
                            Eligible couriers · {a.eligibleCouriers} · Offer
                            ends {new Date(a.offerUntil).toLocaleString()}
                            <br />
                            Delivery by{' '}
                            {new Date(a.promisedAt).toLocaleString()}{' '}
                            {a.delayMinutes > 0 &&
                                ' · Delayed ' + a.delayMinutes + ' min'}
                        </small>
                    </article>
                ))}
            </div>
            <h2>Delivery incidents</h2>
            <button className="minor" onClick={() => reload((v) => v + 1)}>
                Refresh
            </button>
            {error && <p role="alert">{error}</p>}
            {rows?.length === 0 && <p>No open incidents.</p>}
            {rows?.map((r) => (
                <article key={r.id}>
                    <small>
                        {new Date(r.reportedAt).toLocaleString()} · #
                        {r.reference.slice(2, 10).toUpperCase()}
                    </small>
                    <h3>
                        {r.branchName} · {r.courierName}
                    </h3>
                    <p>
                        {r.report.reason.replaceAll('_', ' ')} · {r.report.note}
                    </p>
                    <form
                        onSubmit={async (e) => {
                            e.preventDefault()
                            try {
                                await api(
                                    path + '/' + r.id + '/resume',
                                    token,
                                    {
                                        reason: new FormData(
                                            e.currentTarget,
                                        ).get('reason'),
                                    },
                                )
                                fail('')
                                reload((v) => v + 1)
                            } catch {
                                fail(
                                    'Could not resume delivery. Refresh the list.',
                                )
                            }
                        }}
                    >
                        <label>
                            How was the issue resolved?
                            <textarea required name="reason" maxLength={500} />
                        </label>
                        <button>Resume with the same courier</button>
                    </form>
                </article>
            ))}
        </section>
    )
}
