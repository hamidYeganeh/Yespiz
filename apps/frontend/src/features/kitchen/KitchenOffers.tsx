import { useDecision } from '../shared/DecisionDialog'
import { Button as UiButton } from "@heroui/react";
import { useEffect, useState } from 'react'
import { api } from '../../panel-api'

type Offer = {
    id: string
    branchName: string
    cashDue: number | null
    expiresAt: string
    version: number
    items: Record<string, number>
    configuredItems: { name: string; quantity: number }[]
    scheduledAt?: string
    allergens?: string[]
}
export default function KitchenOffers({ token }: { token: string }) {
    const decision = useDecision()
    const [offers, set] = useState<Offer[]>([])
    const [revision, reload] = useState(0)
    const [now, tick] = useState(Date.now())
    const [working, lock] = useState(false)
    const [error, warn] = useState('')
    useEffect(() => {
        let live = true,
            timer: number
        const clock = setInterval(() => tick(Date.now()), 1000)
        async function fetchOffers() {
            try {
                const rows = await api<Offer[]>('business/offers', token)
                if (live) {
                    set(rows)
                    warn((previous) =>
                        previous.startsWith('Could not refresh')
                            ? ''
                            : previous,
                    )
                }
            } catch {
                if (live) {
                    set([])
                    warn('Could not refresh offers. Check the connection.')
                }
            }
            if (live) timer = window.setTimeout(fetchOffers, 4000)
        }
        void fetchOffers()
        return () => {
            live = false
            clearInterval(clock)
            clearTimeout(timer)
        }
    }, [token, revision])
    async function decide(o: Offer, action: 'accept' | 'decline') {
        if (working) return
        const reason =
            action === 'decline'
                ? (await decision.input('Reason for declining this order', { value: '', min: 1, max: 500 }))?.trim()
                : undefined
        if (action === 'decline' && (!reason || reason.length > 500)) {
            if (reason !== undefined)
                warn('Enter a reason between 1 and 500 characters.')
            return
        }
        lock(true)
        warn('')
        try {
            await api('business/offers/' + o.id + '/' + action, token, {
                expectedVersion: o.version,
                ...(action === 'decline' ? { reason } : {}),
            })
            set((rows) => rows.filter((r) => r.id !== o.id))
            if (action === 'accept')
                window.dispatchEvent(new Event('kitchen-accepted'))
        } catch {
            warn(
                'Offer expired, accepted elsewhere or no longer available. Check kitchen orders.',
            )
        } finally {
            lock(false)
            reload((n) => n + 1)
        }
    }
    return (
        <section className="yp-card" aria-label="Kitchen offers">
            <h2>Orders awaiting acceptance</h2>
            {error && <p role="alert">{error}</p>}
            {!offers.length && <p>No open offers</p>}
            {offers.map((o) => {
                const seconds = Math.max(
                    0,
                    Math.ceil((Date.parse(o.expiresAt) - now) / 1000),
                )
                return (
                    <article key={o.id}>
                        <strong>
                            {o.branchName} · {seconds}s
                        </strong>
                        <p>
                            {o.cashDue == null
                                ? 'Paid online'
                                : 'Cash on delivery · ' +
                                  new Intl.NumberFormat('en-AT', {
                                      style: 'currency',
                                      currency: 'EUR',
                                  }).format(o.cashDue / 100)}
                        </p>
                        {!!o.allergens?.length && (
                            <p>Allergens - {o.allergens.join(', ')}</p>
                        )}
                        {o.scheduledAt && (
                            <p>{new Date(o.scheduledAt).toLocaleString()}</p>
                        )}
                        <p>
                            {[
                                ...Object.entries(o.items).map(
                                    ([id, n]) => n + ' × #' + id,
                                ),
                                ...o.configuredItems.map(
                                    (l) => l.quantity + ' × ' + l.name,
                                ),
                            ].join(' · ')}
                        </p>
                        <div className="yp-bar">
                            <UiButton data-yp-control=""
                                type="button"
                                isDisabled={!seconds || working}
                                onPress={() => void decide(o, 'accept')}
                            >
                                Accept order
                            </UiButton>
                            <UiButton data-yp-control=""
                                className="minor"
                                type="button"
                                isDisabled={!seconds || working}
                                onPress={() => void decide(o, 'decline')}
                            >
                                Decline
                            </UiButton>
                        </div>
                    </article>
                )
            })}
        </section>
    )
}
