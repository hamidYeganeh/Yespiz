import { Form as UiForm, Input as UiInput, Button as UiButton } from "@heroui/react";
import { useEffect, useState } from 'react'
import { AuthScreen } from '../shell/PanelLayout'
import { api } from '../../panel-api'
import '../shell/panel.css'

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
        <AuthScreen>
            <h1 className="yp-title">Accept your invitation</h1>
            {!token ? (
                <p>Open the original invitation from your email.</p>
            ) : (
                <UiForm data-yp-control=""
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
                        <UiInput data-yp-control="" required name="name" maxLength={100} />
                    </label>
                    <label>
                        Invited email
                        <UiInput data-yp-control=""
                            required
                            name="email"
                            type="email"
                            autoComplete="email"
                        />
                    </label>
                    <label>
                        Password
                        <UiInput data-yp-control=""
                            required
                            name="password"
                            type="password"
                            minLength={8}
                        />
                    </label>
                    <p>
                        Use your existing password. New accounts need at least
                        eight characters with uppercase, lowercase and a number.
                    </p>
                    {error && <p role="alert">{error}</p>}
                    <UiButton data-yp-control="" type="submit" isDisabled={busy}>
                        Accept and continue to sign in
                    </UiButton>
                </UiForm>
            )}
        </AuthScreen>
    )
}
