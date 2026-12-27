import { useEffect, useState } from 'react'
import { api } from './panel-api'
import './panel.css'

export default function Invite() {
    const [token] = useState(() =>
        new URLSearchParams(location.hash.slice(1)).get('invite'),
    )
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    useEffect(() => {
        history.replaceState(null, '', '/admin/invite')
    }, [])
    return (
        <main className="yp-panel">
            <header>
                <strong>
                    yespiz<span>.</span>
                </strong>
                Administration
            </header>
            <section className="yp-login">
                <small>ADMIN INVITATION</small>
                <h1>Accept your invitation</h1>
                {!token ? (
                    <p>Open the original invitation from your email.</p>
                ) : (
                    <form
                        onSubmit={async (e) => {
                            e.preventDefault()
                            const values = Object.fromEntries(
                                new FormData(e.currentTarget),
                            )
                            setBusy(true)
                            setError('')
                            try {
                                await api(
                                    'admin/account/auth/invitations/accept',
                                    '',
                                    { ...values, token },
                                )
                                location.replace('/admin')
                            } catch {
                                setError(
                                    'Check your email and password. The invitation may have expired or already been used.',
                                )
                                setBusy(false)
                            }
                        }}
                    >
                        <label>
                            Full name
                            <input name="name" required maxLength={100} />
                        </label>
                        <label>
                            Invited email
                            <input
                                name="email"
                                type="email"
                                required
                                autoComplete="email"
                            />
                        </label>
                        <label>
                            Password
                            <input
                                name="password"
                                type="password"
                                minLength={8}
                                required
                            />
                        </label>
                        <p>
                            Use your existing password. New accounts need at
                            least eight characters with uppercase, lowercase and
                            a number.
                        </p>
                        {error && <p role="alert">{error}</p>}
                        <button disabled={busy}>
                            Accept and continue to sign in
                        </button>
                    </form>
                )}
            </section>
        </main>
    )
}
