import { useDecision } from '../shared/DecisionDialog'
import { Choice } from '@/features/shared/Choice'
import {
    Input as UiInput,
    Button as UiButton,
    Form as UiForm,
    TextArea as UiTextArea,
} from '@heroui/react'
import { useEffect, useState } from 'react'
import { Button } from '@heroui/react'
import { api } from '../../panel-api'

type Money = number | string
type Order = {
    branch: string
    branch_id: string
    source: string
    currency: string
    reference: string
    captured: number
    discount: number
    refunded: number
    deposit: number
    bps: number | null
    commission: number | null
    share: number | null
    settled: Money
    due: Money | null
    reconciled: boolean
    delivered_at: string
}
type Cash = {
    document: string
    reference: string
    source: string
    currency: string
    amount: number | null
    reported: number | null
    fee: number | null
    deposit: number | null
    revision: number
    status: string
    owner: string
    local_day: string
    reported_day: string
    reported_currency: string
    note: string
}
export type Report = {
    cash: {
        branch_id: string
        day: string
        stops: number
        collected: string
        received: string
        outstanding: string
    }[]
    branches: {
        id: string
        name: string
        restaurant: string
        version: number
        bps: number | null
    }[]
    history: {
        branch_id: string
        version: number
        bps: number
        reason: string
        actor: string
        created_at: string
    }[]
    orders: Order[]
    payouts: {
        id: string
        branch_id: string
        amount: Money
        currency: string
        source: string
        receipt: string
        created_at: string
        items: { reference: string; amount: number }[]
    }[]
    events: Cash[]
    exceptions: Cash[]
}
export const money = (value: Money | null, ccy: string) =>
    value == null
        ? '—'
        : new Intl.NumberFormat('en-AT', {
              style: 'currency',
              currency: ccy,
          }).format(Number(value) / 100)
export const group = (x: { source: string; currency: string }) =>
    x.source + ' · ' + x.currency
const date = (v: string) => new Date(v).toLocaleString()
export const today = () =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna' }).format(
        new Date(),
    )
function download(name: string, rows: object[]) {
    const columns = Object.keys(rows[0])
    const csv = [columns, ...rows.map((r) => Object.values(r))]
        .map((row) =>
            row
                .map((v) => {
                    const s = String(v ?? '')
                    return (
                        '"' +
                        (/^[=+@\t\r-]/.test(s) && !/^-[0-9]+$/.test(s)
                            ? "'"
                            : '') +
                        s.replaceAll('"', '""') +
                        '"'
                    )
                })
                .join(','),
        )
        .join('\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(
        new Blob([csv], { type: 'text/csv;charset=utf-8' }),
    )
    link.download = name + '.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
function Table({
    title,
    columns,
    rows,
}: {
    title: string
    columns: string[]
    rows: (string | number | null)[][]
}) {
    return (
        <div className="scroll" tabIndex={0} role="region" aria-label={title}>
            <table>
                <thead>
                    <tr>
                        {columns.map((c) => (
                            <th key={c}>{c}</th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row, i) => (
                        <tr key={i}>
                            {row.map((v, j) => (
                                <td key={j} data-label={columns[j]}>
                                    {v ?? '—'}
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}
function Ledger({ rows }: { rows: Cash[] }) {
    return (
        <Table
            title="Processor comparison"
            columns={[
                'Local day',
                'Document',
                'Order',
                'Status',
                'Amount',
                'Deposit',
                'Reported',
                'Fee',
                'Report day',
                'Revision',
                'Owner',
                'Note',
            ]}
            rows={rows.map((x) => [
                x.local_day.slice(0, 10),
                x.document,
                x.reference,
                x.status,
                money(x.amount, x.currency),
                money(x.deposit, x.currency),
                money(x.reported, x.reported_currency),
                money(x.fee, x.reported_currency),
                x.reported_day?.slice(0, 10),
                x.revision,
                x.owner,
                x.note,
            ])}
        />
    )
}
export default function Finance({
    token,
    admin,
}: {
    token: string
    admin: boolean
}) {
    const decision = useDecision()
    const [day, changeDay] = useState(today)
    const [branch, select] = useState('')
    const [data, set] = useState<Report>()
    const [error, fail] = useState('')
    const [message, notify] = useState('')
    const [busy, wait] = useState(false)
    const [version, refresh] = useState(0)
    useEffect(() => {
        let active = true
        api<Report>(
            admin ? 'admin/finance?day=' + day : 'business/finance',
            token,
        )
            .then((r) => {
                if (active) set(r)
            })
            .catch(() => {
                if (active)
                    fail('Could not load finance. Check access and refresh.')
            })
        return () => {
            active = false
        }
    }, [admin, day, token, version])
    function reload() {
        set(undefined)
        fail('')
        refresh((v) => v + 1)
    }
    async function save(payload: object, success: string) {
        if (busy) return
        wait(true)
        fail('')
        notify('')
        try {
            await api('admin/finance', token, payload)
            notify(success)
            reload()
        } catch (e) {
            fail(
                e instanceof Error && e.message === '422'
                    ? 'Check the amounts, date and document reference.'
                    : 'Could not confirm the change. Refresh and verify the latest records before retrying.',
            )
        } finally {
            wait(false)
        }
    }
    const current =
        data?.branches.find((b) => b.id === branch) ?? data?.branches[0]
    const cash = data?.cash?.filter((c) => c.branch_id === current?.id) ?? []
    const orders = data?.orders.filter((o) => o.branch_id === current?.id) ?? []
    const payouts =
        data?.payouts.filter((p) => p.branch_id === current?.id) ?? []
    return (
        <fieldset className="yp-finance" disabled={busy}>
            <div className="yp-bar">
                {admin && (
                    <label>
                        Local trading day
                        <UiInput
                            data-yp-control=""
                            type="date"
                            value={day}
                            onChange={(e) => {
                                if (e.target.value) {
                                    changeDay(e.target.value)
                                    reload()
                                }
                            }}
                        />
                    </label>
                )}
                <UiButton
                    data-yp-control=""
                    type="button"
                    className="minor"
                    onClick={reload}
                >
                    Refresh finance
                </UiButton>
            </div>
            {error && <p role="alert">{error}</p>}
            <p role="status">
                {busy
                    ? 'Saving…'
                    : message || (!data && !error ? 'Loading finance…' : '')}
            </p>
            {admin && data && (
                <>
                    <article>
                        <h2>Daily ledger</h2>
                        {!data.events.length && (
                            <p>No payments or refunds on this date.</p>
                        )}
                        {[...new Set(data.events.map(group))].map((g) => {
                            const rows = data.events.filter(
                                (x) => group(x) === g,
                            )
                            const fmt = (n: number) =>
                                money(n, rows[0].currency)
                            const captures = rows.reduce(
                                (n, r) => n + Math.max(0, Number(r.amount)),
                                0,
                            )
                            const refunds = rows.reduce(
                                (n, r) => n + Math.min(0, Number(r.amount)),
                                0,
                            )
                            const deposit = rows.reduce(
                                (n, r) => n + Number(r.deposit),
                                0,
                            )
                            const fees = rows.reduce(
                                (n, r) =>
                                    n +
                                    (r.status === 'matched'
                                        ? Number(r.fee)
                                        : 0),
                                0,
                            )
                            const open = rows.some(
                                (r) =>
                                    !['matched', 'simulation'].includes(
                                        r.status,
                                    ),
                            )
                            return (
                                <div key={g}>
                                    <strong>{g}</strong>
                                    <div className="metrics">
                                        {Object.entries({
                                            Received: fmt(captures),
                                            Refunds: fmt(refunds),
                                            'Net deposits': fmt(deposit),
                                            'Reported fees': fmt(fees),
                                            'After fees': open
                                                ? 'Pending'
                                                : fmt(
                                                      captures + refunds - fees,
                                                  ),
                                        }).map(([k, v]) => (
                                            <div key={k}>
                                                <small>{k}</small>
                                                <strong>{v}</strong>
                                            </div>
                                        ))}
                                    </div>
                                    <Ledger rows={rows} />
                                </div>
                            )
                        })}
                        {!!data.events.length && (
                            <UiButton
                                data-yp-control=""
                                type="button"
                                className="minor"
                                onPress={() =>
                                    download('ledger-' + day, data.events)
                                }
                            >
                                Export day · CSV in cents
                            </UiButton>
                        )}
                        <details open={!!data.exceptions.length}>
                            <summary>
                                Open differences · all dates (
                                {data.exceptions.length})
                            </summary>
                            {data.exceptions.length ? (
                                <Ledger rows={data.exceptions} />
                            ) : (
                                <p>No open differences.</p>
                            )}
                        </details>
                        <details>
                            <summary>Import or correct Stripe records</summary>
                            <p>
                                Paste up to 300 lines without a header. Use
                                PaymentIntent or Refund IDs, the local date,
                                currency, signed amount and fee in cents, then
                                the current revision (0 for new rows). Refunds
                                are negative. The import is recorded under your
                                name.
                            </p>
                            <UiForm
                                data-yp-control=""
                                onSubmit={(e) => {
                                    e.preventDefault()
                                    const form = new FormData(e.currentTarget)
                                    const parts = String(form.get('rows'))
                                        .trim()
                                        .split(/\r?\n/)
                                        .map((x) =>
                                            x.split(',').map((s) => s.trim()),
                                        )
                                    if (
                                        parts.some(
                                            (p) =>
                                                p.length !== 6 ||
                                                !p
                                                    .slice(3)
                                                    .every((n) =>
                                                        /^-?\d+$/.test(n),
                                                    ),
                                        )
                                    ) {
                                        fail(
                                            'Each line needs six comma-separated fields and integer amounts.',
                                        )
                                        return
                                    }
                                    const lines = parts.map(
                                        ([
                                            document,
                                            day,
                                            currency,
                                            amount,
                                            fee,
                                            revision,
                                        ]) => ({
                                            document,
                                            day,
                                            currency,
                                            amount: Number(amount),
                                            fee: Number(fee),
                                            revision: Number(revision),
                                        }),
                                    )
                                    void save(
                                        {
                                            action: 'statement',
                                            lines,
                                            note: form.get('note'),
                                        },
                                        'Statement saved.',
                                    )
                                }}
                            >
                                <label>
                                    Statement rows
                                    <UiTextArea
                                        data-yp-control=""
                                        required
                                        name="rows"
                                        rows={4}
                                        placeholder={
                                            'pi_example,' +
                                            day +
                                            ',EUR,1900,45,0'
                                        }
                                    />
                                </label>
                                <label>
                                    Statement reference or correction reason
                                    <UiInput
                                        data-yp-control=""
                                        required
                                        name="note"
                                        minLength={3}
                                        maxLength={240}
                                    />
                                </label>
                                <UiButton data-yp-control="" type="submit">
                                    Reconcile records
                                </UiButton>
                            </UiForm>
                        </details>
                    </article>
                </>
            )}
            {data && (
                <article>
                    <h2>Branch statements</h2>
                    <p>
                        All deliveries and adjustments to date. A negative
                        balance carries forward to the next settlement.
                    </p>
                    {!current ? (
                        <p>No branches available.</p>
                    ) : (
                        <>
                            <Choice
                                value={current.id}
                                onChange={(selectedValue) =>
                                    select(selectedValue)
                                }
                                label="Branch"
                                options={[
                                    ...data.branches.map((b) => ({
                                        id: b.id,
                                        label: [
                                            b.restaurant,
                                            ' · ',
                                            b.name,
                                        ].join(''),
                                    })),
                                ]}
                            />
                            <p>
                                Commission ·{' '}
                                {current.bps == null
                                    ? 'Awaiting approved rate'
                                    : current.bps / 100 + '%'}
                            </p>
                            {admin && (
                                <details key={current.id}>
                                    <summary>Commission agreement</summary>
                                    <p>
                                        The first rate covers unrated orders.
                                        Later changes apply to newly accepted
                                        orders. Deposits are excluded.
                                    </p>
                                    <UiForm
                                        data-yp-control=""
                                        onSubmit={async (e) => {
                                            e.preventDefault()
                                            const f = new FormData(
                                                e.currentTarget,
                                            )
                                            const bps = Math.round(
                                                Number(f.get('rate')) * 100,
                                            )
                                            if (
                                                await decision.confirm('Save commission',
                                                    'Apply ' +
                                                        bps / 100 +
                                                        '% commission to ' +
                                                        current.name +
                                                        '?',
                                                )
                                            )
                                                void save(
                                                    {
                                                        action: 'rate',
                                                        branch: current.id,
                                                        version:
                                                            current.version,
                                                        bps,
                                                        reason: f.get('reason'),
                                                    },
                                                    'Commission saved.',
                                                )
                                        }}
                                    >
                                        <label>
                                            Commission (%)
                                            <UiInput
                                                data-yp-control=""
                                                required
                                                type="number"
                                                step="0.01"
                                                min="0"
                                                max="100"
                                                name="rate"
                                            />
                                        </label>
                                        <label>
                                            Contract reference or reason
                                            <UiInput
                                                data-yp-control=""
                                                required
                                                name="reason"
                                                minLength={3}
                                                maxLength={240}
                                            />
                                        </label>
                                        <UiButton
                                            data-yp-control=""
                                            type="submit"
                                        >
                                            Save commission
                                        </UiButton>
                                    </UiForm>
                                    {data.history
                                        .filter(
                                            (x) => x.branch_id === current.id,
                                        )
                                        .map((x) => (
                                            <p key={x.version}>
                                                {date(x.created_at)} ·{' '}
                                                {x.bps / 100}% · {x.actor} ·{' '}
                                                {x.reason}
                                            </p>
                                        ))}
                                </details>
                            )}
                            {cash.length > 0 && (
                                <details>
                                    <summary>
                                        Cash on delivery ·{' '}
                                        {money(
                                            cash.reduce(
                                                (sum, c) =>
                                                    sum + Number(c.outstanding),
                                                0,
                                            ),
                                            'EUR',
                                        )}{' '}
                                        awaiting receipt
                                    </summary>
                                    <p>
                                        Grouped by collection day in Vienna.
                                        Tips stay with the courier. Confirm
                                        handovers in Courier accounts.
                                    </p>
                                    <div className="ops-scroll">
                                        <table>
                                            <thead>
                                                <tr>
                                                    {[
                                                        'Day',
                                                        'Stops',
                                                        'Collected',
                                                        'Confirmed',
                                                        'Outstanding',
                                                    ].map((label) => (
                                                        <th key={label}>
                                                            {label}
                                                        </th>
                                                    ))}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {cash.map((c) => (
                                                    <tr key={c.day}>
                                                        <td data-label="Day">
                                                            {c.day}
                                                        </td>
                                                        <td data-label="Stops">
                                                            {c.stops}
                                                        </td>
                                                        <td data-label="Collected">
                                                            {money(
                                                                c.collected,
                                                                'EUR',
                                                            )}
                                                        </td>
                                                        <td data-label="Confirmed">
                                                            {money(
                                                                c.received,
                                                                'EUR',
                                                            )}
                                                        </td>
                                                        <td data-label="Outstanding">
                                                            {money(
                                                                c.outstanding,
                                                                'EUR',
                                                            )}
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                    <Button
                                        onPress={() =>
                                            download('cash-' + current.id, cash)
                                        }
                                    >
                                        Export cash · CSV in cents
                                    </Button>
                                </details>
                            )}
                            {!orders.length && !cash.length && (
                                <p>No delivered orders yet.</p>
                            )}
                            {[...new Set(orders.map(group))].map((g) => {
                                const rows = orders.filter(
                                    (o) => group(o) === g,
                                )
                                const { currency, source } = rows[0]
                                const fmt = (n: Money | null) =>
                                    money(n, currency)
                                const open = rows.filter(
                                    (o) =>
                                        o.due == null ||
                                        Number(o.due) !== 0 ||
                                        !o.reconciled,
                                )
                                const amount = open.reduce(
                                    (n, o) => n + Number(o.due),
                                    0,
                                )
                                const held = open.some(
                                    (o) => o.due == null || !o.reconciled,
                                )
                                return (
                                    <div key={current.id + g}>
                                        <h2>{g}</h2>
                                        <p>
                                            {held
                                                ? 'On hold · check rates, refunds and reconciliation.'
                                                : 'Outstanding balance · ' +
                                                  fmt(amount)}
                                        </p>
                                        <Table
                                            title="Orders"
                                            columns={[
                                                'Delivered',
                                                'Order',
                                                'Received',
                                                'Discount',
                                                'Refunded',
                                                'Deposit left',
                                                'Rate',
                                                'Commission',
                                                'Share',
                                                'Settled',
                                                'Balance',
                                                'Review',
                                            ]}
                                            rows={rows.map((o) => [
                                                date(o.delivered_at),
                                                o.reference,
                                                fmt(o.captured),
                                                fmt(o.discount),
                                                fmt(o.refunded),
                                                fmt(o.deposit),
                                                o.bps == null
                                                    ? '—'
                                                    : o.bps / 100 + '%',
                                                fmt(o.commission),
                                                fmt(o.share),
                                                fmt(o.settled),
                                                fmt(o.due),
                                                o.reconciled ? 'OK' : 'Pending',
                                            ])}
                                        />
                                        {admin && !held && amount > 0 && (
                                            <UiForm
                                                data-yp-control=""
                                                onSubmit={async (e) => {
                                                    e.preventDefault()
                                                    const receipt =
                                                        new FormData(
                                                            e.currentTarget,
                                                        ).get('receipt')
                                                    if (
                                                        await decision.confirm('Record settlement',
                                                            'Record ' +
                                                                fmt(amount) +
                                                                ' for ' +
                                                                current.name +
                                                                ' (' +
                                                                source +
                                                                ')? No funds will be sent.',
                                                        )
                                                    )
                                                        void save(
                                                            {
                                                                action: 'settle',
                                                                branch: current.id,
                                                                source,
                                                                currency,
                                                                amount,
                                                                receipt,
                                                                expected:
                                                                    open.map(
                                                                        (
                                                                            o,
                                                                        ) => ({
                                                                            reference:
                                                                                o.reference,
                                                                            due: Number(
                                                                                o.due,
                                                                            ),
                                                                        }),
                                                                    ),
                                                            },
                                                            'Settlement recorded.',
                                                        )
                                                }}
                                            >
                                                <label>
                                                    External transfer reference
                                                    <UiInput
                                                        data-yp-control=""
                                                        required
                                                        name="receipt"
                                                        pattern={String.raw`[a-zA-Z0-9][a-zA-Z0-9._\/\-]{2,119}`}
                                                    />
                                                </label>
                                                <UiButton
                                                    data-yp-control=""
                                                    type="submit"
                                                >
                                                    Record{' '}
                                                    {source === 'simulation'
                                                        ? 'simulated '
                                                        : ''}
                                                    settlement · {fmt(amount)}
                                                </UiButton>
                                            </UiForm>
                                        )}
                                    </div>
                                )
                            })}
                            {!!orders.length && (
                                <UiButton
                                    data-yp-control=""
                                    type="button"
                                    className="minor"
                                    onPress={() =>
                                        download('branch-' + current.id, orders)
                                    }
                                >
                                    Export orders · CSV in cents
                                </UiButton>
                            )}
                            <h2>Settlement history</h2>
                            {!payouts.length && <p>No settlements recorded.</p>}
                            {payouts.map((p) => (
                                <details key={p.id}>
                                    <summary>
                                        {date(p.created_at)} · {p.source} ·{' '}
                                        {p.receipt} ·{' '}
                                        {money(p.amount, p.currency)}
                                    </summary>
                                    {p.items.map((i) => (
                                        <p key={i.reference}>
                                            {i.reference} ·{' '}
                                            {money(i.amount, p.currency)}
                                        </p>
                                    ))}
                                    <UiButton
                                        data-yp-control=""
                                        type="button"
                                        className="minor"
                                        onPress={() =>
                                            download(
                                                'settlement-' + p.id,
                                                p.items.map((i) => ({
                                                    ...i,
                                                    receipt: p.receipt,
                                                    currency: p.currency,
                                                    source: p.source,
                                                    created_at: p.created_at,
                                                })),
                                            )
                                        }
                                    >
                                        Export receipt · CSV in cents
                                    </UiButton>
                                </details>
                            ))}
                        </>
                    )}
                </article>
            )}
        </fieldset>
    )
}
