import { Choice } from '@/features/shared/Choice'
import {
    Form as UiForm,
    Button as UiButton,
    Input as UiInput,
    TextArea as UiTextArea,
} from '@heroui/react'
import { Performance } from '../management/Performance'
import { Cases } from '../management/Cases'
import { Content } from '../management/Content'
import { Journeys } from '../management/Journeys'
import { Dispatch, Cashbook } from '../management/Delivery'
import '../management/management.css'
import PanelLayout from './PanelLayout'
import { Input, Button } from '@heroui/react'
import { TbEye, TbEyeOff } from 'react-icons/tb'
import { TbInbox } from 'react-icons/tb'
import Finance from '../finance/Finance'
import OrderOperations from '../orders/OrderOperations'
import KitchenQueue from '../kitchen/KitchenQueue'
import KitchenOffers from '../kitchen/KitchenOffers'
import SupportInbox from '../orders/SupportInbox'
import MenuAdmin from '../catalog/MenuAdmin'
import PaymentSettings from '../finance/PaymentSettings'
import { api } from '../../panel-api'
import Operations from '../restaurants/Operations'
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from 'react'
import './panel.css'

const PanelDashboard = lazy(() => import('./PanelDashboard'))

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
type Login = { token: string; catalogOnly?: boolean; user: { userName: string; email: string } }
type Challenge = { challengeId: string }
type Proof = { verificationToken: string }
type Stage = 'login' | 'code' | 'reset'

export default function Panel({ admin }: { admin: boolean }) {
    const [thread, setThread] = useState('')
    const [page, setPage] = useState('Access')
    useEffect(() => {
        window.scrollTo(0, 0)
    }, [page])
    const auth = (admin ? 'admin' : 'business') + '/account/auth/'
    const [login, setLogin] = useState<Login>()
    const [email, setEmail] = useState('')
    const emailInput = useRef<HTMLInputElement>(null)
    const [emailError, setEmailError] = useState('')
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
                        CATALOG_ONLY: admin
                            ? 'Administrator sign-in is not configured for this menu yet.'
                            : 'Restaurant sign-in is unavailable while the menu is open for browsing only.',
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
        if (stage === 'login' && (!emailInput.current?.validity.valid || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim()))) {
            setEmailError(email.trim()
                ? 'Enter a valid email address, for example name@example.com.'
                : 'Enter your email address to receive a code.')
            emailInput.current?.focus()
            return
        }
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
            if (admin) setPage(result.catalogOnly ? 'Menu' : 'Dashboard')
            setLogin(result)
            setProof('')
            setChallenge('')
            if (!result.catalogOnly) await refresh(result.token)
        })
    }
    const latest = roles?.businessRequest
    const active = roles?.memberships.some(
        (m) => m.role === 'BUSINESS' && m.status === 'ACTIVE',
    )
    return (
        <PanelLayout
            page={page}
            email={login?.user.email}
            active={active}
            admin={admin}
            catalogOnly={login?.catalogOnly}
            busy={busy}
            navigate={(x) => {
                setThread('')
                setPage(x)
            }}
            signOut={() =>
                void run(async () => {
                    await api(auth + 'sign-out', token, {})
                    clear()
                })
            }
        >
            {(!login || page !== 'Dashboard') && (
                <h1 className="yp-title">
                    {!login
                        ? stage === 'login'
                            ? 'Welcome back!'
                            : stage === 'code'
                              ? 'Check your email'
                              : 'Choose a password'
                        : page === 'Access'
                          ? admin
                              ? riders
                                  ? 'Courier applications'
                                  : 'Business requests'
                              : active
                                ? 'My restaurants'
                                : 'Business access'
                          : (
                                {
                                    Kitchen: 'Kitchen operations',
                                    Insights: 'Performance',
                                    Cashbook: 'Courier accounts',
                                    Cases: 'Cases & tasks',
                                    Journeys: 'User journeys',
                                    Content: 'Announcements',
                                    Markets: 'Market settings',
                                    Restaurants: 'Restaurant management',
                                    Payments: 'Payment settings',
                                    Delivery: 'Delivery management',
                                    Menu: 'Menu management',
                                    Finance: 'Finance reports',
                                    Operations: 'Order management',
                                    Support: 'Support inbox',
                                } as Record<string, string>
                            )[page]}
                </h1>
            )}
            {!login && stage === 'login' && (
                <p className="font-semibold text-gray-800">
                    Sign in to your Yespiz{' '}
                    {admin ? 'administration' : 'business'} account.
                </p>
            )}
            {error && (
                <p className="yp-error" role="alert">
                    {error}
                </p>
            )}
            {notice && (
                <p className="yp-notice" role="status">
                    {notice}
                </p>
            )}
            <fieldset
                className={
                    login && page !== 'Dashboard' ? 'yp-work' : undefined
                }
                disabled={busy}
            >
                {login && !admin && active && page !== 'Finance' && (
                    <KitchenOffers token={login.token} />
                )}
                {login && admin && page === 'Dashboard' ? (
                    <Suspense fallback={<p role="status">Loading overview…</p>}>
                        <PanelDashboard
                            token={login.token}
                            navigate={setPage}
                        />
                    </Suspense>
                ) : login && !admin && active && page === 'Kitchen' ? (
                    <KitchenQueue token={login.token} />
                ) : login && (admin || active) && page === 'Insights' ? (
                    <Performance admin={admin} token={login.token} />
                ) : login && (admin || active) && page === 'Cashbook' ? (
                    <Cashbook admin={admin} token={login.token} />
                ) : login && (admin || active) && page === 'Cases' ? (
                    <Cases admin={admin} token={login.token} />
                ) : login && admin && page === 'Journeys' ? (
                    <Journeys token={login.token} />
                ) : login && admin && page === 'Content' ? (
                    <Content token={login.token} />
                ) : login && (admin || active) && page === 'Finance' ? (
                    <Finance token={login.token} admin={admin} />
                ) : login && admin && page === 'Operations' ? (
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
                    <>
                        <Dispatch token={login.token} />
                        <Incidents token={login.token} />
                    </>
                ) : login && admin && page === 'Payments' ? (
                    <PaymentSettings token={login.token} />
                ) : login && admin && page === 'Menu' ? (
                    <MenuAdmin token={login.token} catalogOnly={login.catalogOnly} />
                ) : login && (admin ? page !== 'Access' : active) ? (
                    <Operations
                        key={page}
                        token={login.token}
                        admin={admin}
                        markets={page === 'Markets'}
                    />
                ) : !login ? (
                    <UiForm data-yp-control="" key={stage} onSubmit={submit}>
                        {stage === 'login' ? (
                            <>
                                <label>
                                    Email
                                    <Input
                                        ref={emailInput}
                                        required
                                        type="email"
                                        aria-invalid={!!emailError}
                                        aria-describedby={emailError ? 'login-email-error' : undefined}
                                        placeholder="Email"
                                        autoComplete="email"
                                        value={email}
                                        onChange={(e) => {
                                            setEmail(e.target.value)
                                            setEmailError('')
                                        }}
                                    />
                                    {emailError && <span id="login-email-error" role="alert">{emailError}</span>}
                                </label>
                                <label>
                                    Password
                                    <PasswordInput
                                        placeholder="Password"
                                        autoComplete="current-password"
                                        name="password"
                                        required={admin}
                                    />
                                </label>
                                {!admin && (
                                    <p>
                                        Leave the password empty if you haven’t
                                        set one yet.
                                    </p>
                                )}
                            </>
                        ) : stage === 'code' ? (
                            <>
                                <p>Enter the six-digit code sent to {email}.</p>
                                <label>
                                    Verification code
                                    <Input
                                        required
                                        name="otp"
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
                                <PasswordInput
                                    required
                                    autoComplete="new-password"
                                    name="password"
                                    minLength={8}
                                />
                                <span>
                                    Use uppercase, lowercase and a number.
                                </span>
                            </label>
                        )}
                        <Button
                            fullWidth
                            variant="primary"
                            isPending={busy}
                            type="submit"
                        >
                            {stage === 'login'
                                ? 'Continue'
                                : stage === 'code'
                                  ? 'Verify'
                                  : 'Save password'}
                        </Button>
                        {stage === 'login' ? (
                            <UiButton
                                data-yp-control=""
                                className="minor"
                                type="button"
                                isDisabled={busy}
                                onPress={() =>
                                    void run(() => requestCode(true))
                                }
                            >
                                Forgot password?
                            </UiButton>
                        ) : (
                            <>
                                {stage === 'code' && (
                                    <UiButton
                                        data-yp-control=""
                                        className="minor"
                                        type="button"
                                        onPress={() =>
                                            void run(() => requestCode(reset))
                                        }
                                    >
                                        Resend code
                                    </UiButton>
                                )}
                                <UiButton
                                    data-yp-control=""
                                    type="button"
                                    className="minor"
                                    onPress={() => {
                                        clear()
                                        setError('')
                                    }}
                                >
                                    Back to sign in
                                </UiButton>
                            </>
                        )}
                    </UiForm>
                ) : (
                    <>
                        <div className="yp-bar">
                            {admin && (
                                <Choice
                                    aria-label="Queue"
                                    value={riders ? 'riders' : 'business'}
                                    onChange={(selectedValue) => {
                                        const next = selectedValue === 'riders'
                                        void run(async () => {
                                            await refresh(token, filter, next)
                                            setRiders(next)
                                        })
                                    }}
                                    options={[
                                        { id: 'business', label: 'Business' },
                                        { id: 'riders', label: 'Couriers' },
                                    ]}
                                />
                            )}
                            {admin && (
                                <Choice
                                    aria-label="Status"
                                    value={filter}
                                    onChange={(selectedValue) => {
                                        const value = selectedValue
                                        void run(async () => {
                                            await refresh(token, value)
                                            setFilter(value)
                                        })
                                    }}
                                    options={[
                                        ...[
                                            'PENDING',
                                            'APPROVED',
                                            'REJECTED',
                                        ].map((x) => ({ id: x, label: x })),
                                    ]}
                                />
                            )}
                            <UiButton
                                data-yp-control=""
                                type="button"
                                className="minor"
                                onPress={() => void run(() => refresh())}
                            >
                                Refresh
                            </UiButton>
                        </div>
                        {admin ? (
                            <div className="yp-grid">
                                <div>
                                    {!tickets.length && !busy && !error && (
                                        <div className="yp-empty">
                                            <TbInbox />
                                            No requests in this view.
                                        </div>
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
                                                <UiButton
                                                    data-yp-control=""
                                                    type="button"
                                                    className="minor"
                                                    onPress={() =>
                                                        void run(async () => {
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
                                                        })
                                                    }
                                                >
                                                    Check latest status
                                                </UiButton>
                                            )}
                                            {t.status === 'PENDING' ? (
                                                <UiForm
                                                    data-yp-control=""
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
                                                        void run(async () => {
                                                            await api(
                                                                queue(riders) +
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
                                                        })
                                                    }}
                                                >
                                                    <label>
                                                        Decision reason
                                                        <UiInput
                                                            data-yp-control=""
                                                            required
                                                            name="reason"
                                                        />
                                                    </label>
                                                    <div className="yp-bar">
                                                        <UiButton
                                                            data-yp-control=""
                                                            type="submit"
                                                            value="approve"
                                                        >
                                                            Approve role
                                                        </UiButton>
                                                        <UiButton
                                                            data-yp-control=""
                                                            type="submit"
                                                            className="minor"
                                                            value="reject"
                                                        >
                                                            Reject
                                                        </UiButton>
                                                    </div>
                                                </UiForm>
                                            ) : (
                                                <p>{t.reason}</p>
                                            )}
                                        </article>
                                    ))}
                                </div>
                                <article>
                                    <h2>Assign a role</h2>
                                    <AuditTrail token={token!} />
                                    <UiForm
                                        data-yp-control=""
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
                                                const roles = await api<Roles>(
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
                                            Email, mobile number or account ID
                                            <UiInput
                                                data-yp-control=""
                                                required
                                                maxLength={254}
                                                name="query"
                                                onChange={() =>
                                                    setTarget(undefined)
                                                }
                                            />
                                        </label>
                                        <UiButton
                                            data-yp-control=""
                                            type="submit"
                                        >
                                            Find account
                                        </UiButton>
                                    </UiForm>
                                    {target && (
                                        <div role="status">
                                            <strong>{target.name}</strong>
                                            <p>
                                                {target.email} {target.phone}
                                            </p>
                                            <p>
                                                {target.roles.memberships
                                                    .map(
                                                        (m) =>
                                                            m.role +
                                                            ' · ' +
                                                            m.status,
                                                    )
                                                    .join(', ') || 'No roles'}
                                            </p>
                                            {target.roles.memberships
                                                .filter(
                                                    (m) =>
                                                        m.scopeType ===
                                                            'account' &&
                                                        [
                                                            'BUSINESS',
                                                            'RIDER',
                                                        ].includes(m.role) &&
                                                        m.status !== 'REVOKED',
                                                )
                                                .map((m) => (
                                                    <UiForm
                                                        data-yp-control=""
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
                                                            if (!reason) return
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
                                                        <UiInput
                                                            data-yp-control=""
                                                            required
                                                            name="reason"
                                                            aria-label={
                                                                'Reason to revoke ' +
                                                                m.role
                                                            }
                                                            placeholder="Reason for revocation"
                                                        />
                                                        <UiButton
                                                            data-yp-control=""
                                                            type="submit"
                                                        >
                                                            Revoke {m.role}
                                                        </UiButton>
                                                    </UiForm>
                                                ))}
                                        </div>
                                    )}
                                    <UiForm
                                        data-yp-control=""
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
                                                                data.get('id'),
                                                            ),
                                                        ) +
                                                        '/roles',
                                                    token,
                                                    {
                                                        role: data.get('role'),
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
                                            <UiInput
                                                data-yp-control=""
                                                required
                                                name="id"
                                                defaultValue={target?.userId}
                                                readOnly={!!target}
                                            />
                                        </label>
                                        <Choice
                                            name="role"
                                            label="Role"
                                            options={[
                                                {
                                                    id: 'BUSINESS',
                                                    label: 'BUSINESS',
                                                },
                                                { id: 'RIDER', label: 'RIDER' },
                                                {
                                                    id: 'CUSTOMER',
                                                    label: 'CUSTOMER',
                                                },
                                            ]}
                                        />
                                        <label>
                                            Reason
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
                                            Assign role
                                        </UiButton>
                                    </UiForm>
                                </article>
                            </div>
                        ) : (
                            roles && (
                                <article>
                                    {active ? (
                                        <p>
                                            Business access is active. Each
                                            restaurant needs separate approval
                                            before taking orders.
                                        </p>
                                    ) : latest?.status === 'PENDING' ? (
                                        <>
                                            <h2>Under review</h2>
                                            <p>
                                                Your request is with the Yespiz
                                                team.
                                            </p>
                                        </>
                                    ) : (
                                        <>
                                            {latest?.status === 'REJECTED' && (
                                                <p>
                                                    Request declined ·{' '}
                                                    {latest.reason}
                                                </p>
                                            )}
                                            <UiForm
                                                data-yp-control=""
                                                onSubmit={(e) => {
                                                    e.preventDefault()
                                                    const data = new FormData(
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
                                                    Request access to register
                                                    your restaurant.
                                                </p>
                                                <label>
                                                    Contact phone
                                                    <UiInput
                                                        data-yp-control=""
                                                        name="phone"
                                                        type="tel"
                                                        placeholder="+43…"
                                                    />
                                                </label>
                                                <label>
                                                    Note
                                                    <UiTextArea
                                                        data-yp-control=""
                                                        name="note"
                                                        rows={4}
                                                    />
                                                </label>
                                                <UiButton
                                                    data-yp-control=""
                                                    type="submit"
                                                >
                                                    Request business access
                                                </UiButton>
                                            </UiForm>
                                        </>
                                    )}
                                </article>
                            )
                        )}
                    </>
                )}
            </fieldset>
        </PanelLayout>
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
            <UiButton
                data-yp-control=""
                type="button"
                isDisabled={busy}
                onPress={async () => {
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
            </UiButton>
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
        <section className="yp-grid yp-delivery">
            <div className="yp-card">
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
                {!alerts.length && rows && (
                    <p className="yp-empty">No dispatch alerts.</p>
                )}
            </div>
            <div className="yp-card">
                <h2>Delivery incidents</h2>
                <UiButton
                    data-yp-control=""
                    type="button"
                    className="minor"
                    onPress={() => reload((v) => v + 1)}
                >
                    Refresh
                </UiButton>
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
                            {r.report.reason.replaceAll('_', ' ')} ·{' '}
                            {r.report.note}
                        </p>
                        <UiForm
                            data-yp-control=""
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
                                <UiTextArea
                                    data-yp-control=""
                                    required
                                    name="reason"
                                    maxLength={500}
                                />
                            </label>
                            <UiButton data-yp-control="" type="submit">
                                Resume with the same courier
                            </UiButton>
                        </UiForm>
                    </article>
                ))}
            </div>
        </section>
    )
}

function PasswordInput(props: React.ComponentProps<typeof Input>) {
    const [visible, setVisible] = useState(false)
    return (
        <span className="relative flex items-center">
            <Input
                {...props}
                type={visible ? 'text' : 'password'}
                className="w-full pr-12"
            />
            <Button
                type="button"
                size="sm"
                variant="ghost"
                isIconOnly
                className="absolute right-1"
                aria-label={visible ? 'Hide password' : 'Show password'}
                onPress={() => setVisible(!visible)}
            >
                {visible ? <TbEyeOff /> : <TbEye />}
            </Button>
        </span>
    )
}
