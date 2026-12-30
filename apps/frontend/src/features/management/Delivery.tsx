import { useDecision } from '../shared/DecisionDialog'
import { Choice } from '@/features/shared/Choice'
import { Input as UiInput } from '@heroui/react'
import { useState } from 'react'
import { Button, Form, Input, TextArea } from '@heroui/react'
import { api } from '../../panel-api'
import {
    type Context,
    Feedback,
    download,
    time,
    eur,
    useReport,
} from './shared'

type Board = {
    pauses: {
        id: string
        orders: string[]
        branch: string
        courier: string
        note: string
        reason: string
        createdAt: string
    }[]
    offers: {
        id: string
        branch: string
        reference: string
        offerId: string
        priorityUntil: string
        offerUntil: string
        couriers: { id: string; name: string; capacity: number }[]
    }[]
}
export function Dispatch({ token }: { token: string }) {
    const rows = useReport<Board>('admin/delivery/board', token, 7000)
    return (
        <div className="ops">
            <div className="ops-tools">
                <h3>Dispatch</h3>
                <Feedback {...rows} />
            </div>
            {rows.data?.pauses.map((c) => (
                <article key={c.id} className="ops-panel">
                    <span className="ops-tag" data-bad="true">
                        Safety pause · {time(c.createdAt)}
                    </span>
                    <h3>
                        {c.reason} · {c.courier} · {c.branch}
                    </h3>
                    <p>{c.orders.join(', ')}</p>
                    <p>{c.note}</p>
                    <Form
                        onSubmit={(e) => {
                            e.preventDefault()
                            void rows.send(
                                'admin/delivery/safety/' + c.id + '/resolve',
                                Object.fromEntries(
                                    new FormData(e.currentTarget),
                                ),
                            )
                        }}
                    >
                        <label>
                            Confirm that the courier is safe before resuming.
                            Record the agreed plan.
                            <TextArea
                                required
                                name="resolution"
                                maxLength={500}
                            />
                        </label>
                        <Button type="submit" isDisabled={rows.busy}>
                            Resolve safety pause
                        </Button>
                    </Form>
                </article>
            ))}
            {rows.data?.offers.map((t) => (
                <article key={t.offerId} className="ops-panel">
                    <h3>{t.branch}</h3>
                    <p>
                        {t.reference} · Expires {time(t.offerUntil)}
                    </p>
                    {t.priorityUntil ? (
                        <p>
                            Priority window ends {time(t.priorityUntil)}.
                            Unaccepted offers return to the pool.
                        </p>
                    ) : t.couriers.length ? (
                        <Form
                            onSubmit={(e) => {
                                e.preventDefault()
                                void rows.send(
                                    'admin/delivery/dispatch/' + t.id,
                                    {
                                        offerId: t.offerId,
                                        shiftId: new FormData(
                                            e.currentTarget,
                                        ).get('shiftId'),
                                    },
                                )
                            }}
                        >
                            <div className="ops-tools">
                                <Choice
                                    required
                                    name="shiftId"
                                    aria-label="Eligible couriers"
                                    defaultValue=""
                                    options={[
                                        {
                                            id: '',
                                            label: 'Select courier',
                                            disabled: true,
                                        },
                                        ...t.couriers.map((c) => ({
                                            id: c.id,
                                            label: [
                                                c.name,
                                                ' · capacity ',
                                                c.capacity,
                                            ].join(''),
                                        })),
                                    ]}
                                />
                                <Button type="submit" isDisabled={rows.busy}>
                                    Offer priority for 30s
                                </Button>
                            </div>
                        </Form>
                    ) : (
                        <p>No eligible courier</p>
                    )}
                </article>
            ))}
            {rows.data &&
                !rows.data.offers.length &&
                !rows.data.pauses.length && (
                    <p>No open offers or safety pauses.</p>
                )}
        </div>
    )
}

type Receipt = {
    id: string
    reference: string
    cents: number
    branch: string
    name: string
    userId: string
    handed: string
    received: string
    collected: string
}
type Transfer = {
    id: string
    user_id: string
    method: string
    cents: number
    created_at: string
    forwarded_at: string
}
type Desk = {
    tickets: { id: string; subject: string; body: string; created_at: string }[]
    payouts: Transfer[]
    deposits: Transfer[]
}
export function Cashbook({ admin, token }: Context) {
    const cash = useReport<Receipt[]>(
        admin ? 'admin/yesride/cash' : 'business/ride-cash',
        token,
        20000,
    )
    return (
        <div className="ops">
            <div className="ops-tools">
                <h3>Cash custody</h3>
                <Feedback {...cash} />
                <Button
                    isDisabled={!cash.data?.length}
                    onPress={() => download('cash', cash.data)}
                >
                    Export cash
                </Button>
            </div>
            <p>
                Open handovers and the last 30 days of confirmed receipts. Tips
                are excluded.
            </p>
            {cash.data?.map((c) => (
                <section key={c.id} className="ops-panel">
                    <b>
                        {c.name} · {c.branch} · {eur(c.cents)}
                    </b>
                    <p>
                        {c.reference} · {time(c.collected)}
                    </p>
                    {c.received ? (
                        'Settled · ' + time(c.received)
                    ) : !c.handed ? (
                        'Held by courier'
                    ) : admin ? (
                        'Awaiting restaurant confirmation'
                    ) : (
                        <Form
                            onSubmit={(e) => {
                                e.preventDefault()
                                void cash.send(
                                    'business/ride-cash/' + c.id + '/receive',
                                    { cents: c.cents },
                                )
                            }}
                        >
                            <label>
                                Amount received (€)
                                <Input
                                    required
                                    type="number"
                                    step="0.01"
                                    min={c.cents / 100}
                                    max={c.cents / 100}
                                />
                            </label>
                            <Button type="submit" isDisabled={cash.busy}>
                                Confirm cash receipt
                            </Button>
                        </Form>
                    )}
                </section>
            ))}
            {admin && <CourierDesk token={token} />}
        </div>
    )
}
function CourierDesk({ token }: { token: string }) {
    const decision = useDecision()
    const rows = useReport<Desk>('admin/yesride', token, 25000)
    return (
        <>
            <div className="ops-tools">
                <h3>Courier support & wallet</h3>
                <Feedback {...rows} />
            </div>
            <details className="ops-panel">
                <summary>Credit an optional bonus</summary>
                <Form
                    onSubmit={async (e) => {
                        e.preventDefault()
                        const form = e.currentTarget
                        const { userId, amount, description } =
                            Object.fromEntries(new FormData(form))
                        if (
                            await decision.confirm('Credit bonus',
                                'Credit ' +
                                    eur(Math.round(Number(amount) * 100)) +
                                    ' to ' +
                                    userId +
                                    '?',
                            )
                        )
                            void rows.send(
                                'admin/yesride',
                                {
                                    action: 'bonus',
                                    userId,
                                    cents: Math.round(Number(amount) * 100),
                                    description,
                                },
                                () => form.reset(),
                            )
                    }}
                >
                    <label>
                        Courier account ID
                        <Input required name="userId" />
                    </label>
                    <label>
                        Amount (€)
                        <Input
                            required
                            type="number"
                            min="0.01"
                            step="0.01"
                            name="amount"
                        />
                    </label>
                    <label>
                        Bonus reason
                        <Input
                            required
                            name="description"
                            minLength={3}
                            maxLength={240}
                        />
                    </label>
                    <Button isDisabled={rows.busy} type="submit">
                        Credit bonus
                    </Button>
                </Form>
            </details>
            {rows.data?.tickets.map((t) => (
                <section key={t.id} className="ops-panel">
                    <h3>{t.subject}</h3>
                    <p>{t.body}</p>
                    <Form
                        onSubmit={(e) => {
                            e.preventDefault()
                            void rows.send('admin/yesride', {
                                action: 'reply',
                                id: t.id,
                                reply: new FormData(e.currentTarget).get(
                                    'reply',
                                ),
                            })
                        }}
                    >
                        <TextArea
                            required
                            aria-label="Reply"
                            minLength={3}
                            maxLength={240}
                            name="reply"
                        />
                        <Button type="submit" isDisabled={rows.busy}>
                            Send reply
                        </Button>
                    </Form>
                </section>
            ))}
            {(['deposits', 'payouts'] as const).map((type) =>
                rows.data?.[type].map((t) => (
                    <article key={t.id} className="ops-panel">
                        <h3>
                            {type === 'deposits' ? 'Deposit' : 'Withdrawal'} ·{' '}
                            {eur(t.cents)} · {t.method}
                        </h3>
                        <p>
                            {t.user_id} · {time(t.created_at)}
                        </p>
                        {type === 'payouts' && !t.forwarded_at && (
                            <Button
                                variant="secondary"
                                isDisabled={rows.busy}
                                onPress={() =>
                                    void rows.send('admin/yesride', {
                                        id: t.id,
                                        action: 'forward',
                                    })
                                }
                            >
                                Forward to finance
                            </Button>
                        )}
                        <Form
                            onSubmit={async (e) => {
                                e.preventDefault()
                                const outcome = Object.fromEntries(new FormData(e.currentTarget))
                                if (
                                    await decision.confirm('Record result',
                                        'Record this result? No bank transfer will be initiated.',
                                    )
                                )
                                    void rows.send('admin/yesride', {
                                        action:
                                            type === 'deposits'
                                                ? 'reconcile'
                                                : 'settle',
                                        id: t.id,
                                        ...outcome,
                                    })
                            }}
                        >
                            <label>
                                Verified bank or branch receipt / rejection
                                reason
                                <Input
                                    required
                                    minLength={3}
                                    maxLength={240}
                                    name="receipt"
                                />
                            </label>
                            <Choice
                                required
                                aria-label="Outcome"
                                name="status"
                                defaultValue=""
                                options={[
                                    {
                                        id: '',
                                        label: 'Choose outcome',
                                        disabled: true,
                                    },
                                    { id: 'paid', label: 'Paid' },
                                    { id: 'rejected', label: 'Rejected' },
                                ]}
                            />
                            <Button type="submit" isDisabled={rows.busy}>
                                Record outcome
                            </Button>
                        </Form>
                    </article>
                )),
            )}
        </>
    )
}

export function Inspection({
    token,
    reference,
}: {
    token: string
    reference: string
}) {
    const [status, set] = useState(''),
        [busy, wait] = useState(false)
    return (
        <details className="ops-panel">
            <summary>Food quality check</summary>
            <Form
                onSubmit={async (e) => {
                    e.preventDefault()
                    const fields = new FormData(e.currentTarget)
                    wait(true)
                    try {
                        const res = await api<{ passed: boolean }>(
                            'business/quality/' + reference,
                            token,
                            {
                                recipe: fields.has('recipe'),
                                seal: fields.has('seal'),
                                condition: fields.has('condition'),
                                note: fields.get('note'),
                            },
                        )
                        set(
                            res.passed
                                ? 'Passed. Packing can continue.'
                                : 'Order on hold. Correct the issue and repeat the inspection.',
                        )
                    } catch {
                        set('Unable to save the check. Refresh and retry.')
                    } finally {
                        wait(false)
                    }
                }}
            >
                <label>
                    <UiInput data-yp-control="" type="checkbox" name="recipe" />{' '}
                    Recipe and modifications match
                </label>
                <label>
                    <UiInput
                        data-yp-control=""
                        type="checkbox"
                        name="condition"
                    />{' '}
                    Condition checked
                </label>
                <label>
                    <UiInput data-yp-control="" type="checkbox" name="seal" />{' '}
                    Packaging intact
                </label>
                <TextArea
                    aria-label="Inspection notes"
                    name="note"
                    maxLength={500}
                />
                <Button type="submit" isDisabled={busy}>
                    Save inspection
                </Button>
                <p role="status">{status}</p>
            </Form>
        </details>
    )
}
