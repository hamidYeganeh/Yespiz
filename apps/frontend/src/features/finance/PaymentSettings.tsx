import { useDecision } from '../shared/DecisionDialog'
import { Form as UiForm, Input as UiInput, Button as UiButton } from "@heroui/react";
import { useEffect, useState } from 'react'
import { api } from '../../panel-api'

const labels = {
    card: 'Card via Stripe',
    cash: 'Cash on delivery',
    klarna: 'Klarna',
    googlePay: 'Google Pay',
    applePay: 'Apple Pay',
}
type Key = keyof typeof labels
type Settings = {
    version: number
    methods: Record<Key, boolean>
    readiness?: { delivery: boolean; stripe: boolean }
}
const path = 'admin/resources/payment-methods'
export default function PaymentSettings({ token }: { token: string }) {
    const decision = useDecision()
    const [data, set] = useState<Settings>()
    const [busy, wait] = useState(false)
    const [status, show] = useState('')
    const [attempt, retry] = useState(0)
    useEffect(() => {
        let active = true
        api<Settings>(path, token)
            .then((r) => {
                if (active) {
                    set(r)
                    show('')
                }
            })
            .catch(() => {
                if (active) show('Could not load payment settings.')
            })
        return () => {
            active = false
        }
    }, [token, attempt])
    return (
        <article className="yp-payments">
            <h2>Payment methods</h2>
            <p>
                These settings apply to all cities. Turning off all methods
                pauses checkout. Wallet availability also depends on the device
                and Stripe account.
            </p>
            {data?.readiness && (
                <div role="status">
                    {!data.readiness.delivery && <p>Checkout is paused. Complete dispatch, courier sign-in and the delivery fee before taking orders.</p>}
                    {!data.readiness.stripe && <p>Online payments are unavailable until live Stripe credentials and the webhook are connected. Cash on delivery works independently.</p>}
                </div>
            )}
            {data && (
                <UiForm data-yp-control=""
                    key={data.version}
                    onSubmit={async (e) => {
                        e.preventDefault()
                        const fields = new FormData(e.currentTarget)
                        const methods = Object.fromEntries(
                            Object.keys(labels).map((k) => [k, fields.has(k)]),
                        )
                        if (
                            !Object.entries(methods).some(([key, checked]) =>
                                checked && (key === 'cash' || data.readiness?.stripe !== false)) &&
                            !(await decision.confirm('Pause checkout', 'Pause checkout in all cities?'))
                        )
                            return
                        wait(true)
                        show('')
                        try {
                            set(
                                await api<Settings>(
                                    path,
                                    token,
                                    { expectedVersion: data.version, methods },
                                    'PUT',
                                ),
                            )
                            show('Payment settings saved.')
                        } catch {
                            set(undefined)
                            show(
                                'Could not confirm changes. Reload current settings.',
                            )
                        } finally {
                            wait(false)
                        }
                    }}
                >
                    <fieldset disabled={busy}>
                        {(Object.keys(labels) as Key[]).map((k) => (
                            <label key={k}>
                                <span>{labels[k]}</span>
                                <UiInput data-yp-control=""
                                    type="checkbox"
                                    name={k}
                                    defaultChecked={data.methods[k]}
                                />
                            </label>
                        ))}
                        <UiButton data-yp-control="" type="submit">Save payment methods</UiButton>
                    </fieldset>
                </UiForm>
            )}
            <p role="status">{status}</p>
            {!data && status && (
                <UiButton data-yp-control="" type="button" onPress={() => retry((i) => i + 1)}>Reload</UiButton>
            )}
        </article>
    )
}
