import { Choice } from '@/features/shared/Choice'
import { Button as UiButton } from '@heroui/react'
import { useEffect, useState } from 'react'
import {
    TbBuildingStore,
    TbCoin,
    TbReceiptRefund,
    TbShoppingBagCheck,
    TbRefresh,
} from 'react-icons/tb'
import { Avatar, Button, Card, ProgressCircle } from '@heroui/react'
import Chart from '@/components/shared/Chart'
import { group, money, today, type Report } from '../finance/Finance'
import { api } from '../../panel-api'

const periods = [7, 14, 30]
const sourceNames: Record<string, string> = {
    stripe: 'Stripe',
    stripe_test: 'Stripe test',
    simulation: 'Simulation',
    legacy: 'Legacy',
}
const metrics = [
    { title: 'Net sales', icon: TbCoin, bg: 'bg-sky-200' },
    { title: 'Orders', icon: TbShoppingBagCheck, bg: 'bg-emerald-200' },
    { title: 'Refunds', icon: TbReceiptRefund, bg: 'bg-purple-200' },
]
const dayOf = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Vienna' })
function measures(rows: Report['orders']) {
    return [
        rows.reduce((n, r) => n + r.captured - r.refunded, 0),
        rows.length,
        rows.reduce((n, r) => n + r.refunded, 0),
    ]
}
export default function PanelDashboard({
    token,
    navigate,
}: {
    token: string
    navigate: (page: string) => void
}) {
    const [report, setReport] = useState<Report>()
    const [error, fail] = useState(false)
    const [revision, reload] = useState(0)
    const [period, choose] = useState(7)
    const [selected, select] = useState(0)
    const [filter, setFilter] = useState('')
    useEffect(() => {
        let active = true
        api<Report>('admin/finance?day=' + today(), token)
            .then((r) => {
                if (active) setReport(r)
            })
            .catch(() => {
                if (active) fail(true)
            })
        return () => {
            active = false
        }
    }, [token, revision])
    const refresh = () => {
        setReport(undefined)
        fail(false)
        reload((x) => x + 1)
    }
    if (error)
        return (
            <Card>
                <p role="alert">Could not load the dashboard.</p>
                <Button onPress={refresh}>Try again</Button>
            </Card>
        )
    if (!report)
        return (
            <Card>
                <p role="status">Loading overview…</p>
            </Card>
        )
    const sources = [...new Set(report.orders.map(group))].sort()
    const preferred = sources.find((s) => s.startsWith('stripe · '))
    const source = sources.includes(filter) ? filter : (preferred ?? sources[0])
    const all = report.orders.filter(
        (x) => x.delivered_at && group(x) === source,
    )
    const currency = all[0]?.currency
    const fmt = (n: number, i = selected) =>
        i === 1 ? n.toLocaleString() : currency ? money(n, currency) : '—'
    const end = Date.parse(today() + 'T12:00Z')
    const days = Array.from({ length: period * 2 }, (_, i) =>
        new Date(end - (period * 2 - 1 - i) * 86400000)
            .toISOString()
            .slice(0, 10),
    )
    const buckets = new Map<string, Report['orders']>(
        days.map((day) => [day, []]),
    )
    for (const row of all)
        buckets.get(dayOf.format(new Date(row.delivered_at)))?.push(row)
    const current = days.slice(period)
    const orders = current.flatMap((d) => buckets.get(d)!)
    const values = measures(orders),
        prev = measures(days.slice(0, period).flatMap((d) => buckets.get(d)!))
    const matched = orders.filter((o) => o.reconciled).length
    const counts = new Map<string, number>()
    for (const o of orders)
        counts.set(o.branch_id, (counts.get(o.branch_id) ?? 0) + 1)
    const top = report.branches
        .filter((b) => counts.has(b.id))
        .sort((a, b) => counts.get(b.id)! - counts.get(a.id)!)
        .slice(0, 5)
    const percent = orders.length
        ? Math.round((matched * 100) / orders.length)
        : 0
    return (
        <div className="yp-dash">
            <div className="grid gap-4 min-w-0 content-start">
                <Card className="min-w-0">
                    <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
                        <h1 className="text-xl">Overview</h1>
                        <div className="flex gap-2 flex-wrap items-center min-w-0 max-sm:order-last max-sm:w-full sm:ml-auto">
                            {source && (
                                <Choice
                                    className="yp-filter max-sm:grow"
                                    aria-label="Payment source and currency"
                                    value={source}
                                    onChange={(selectedValue) =>
                                        setFilter(selectedValue)
                                    }
                                    options={[
                                        ...sources.map((s) => {
                                            const [name, code] = s.split(' · ')
                                            return {
                                                id: s,
                                                label: [
                                                    sourceNames[name] ?? name,
                                                    ' ·',
                                                    ' ',
                                                    code,
                                                ].join(''),
                                            }
                                        }),
                                    ]}
                                />
                            )}
                            <Choice
                                className="yp-filter max-sm:grow"
                                aria-label="Reporting period"
                                value={period}
                                onChange={(selectedValue) =>
                                    choose(Number(selectedValue))
                                }
                                options={[
                                    ...periods.map((p) => ({
                                        id: p,
                                        label: ['Last ', p, ' days'].join(''),
                                    })),
                                ]}
                            />
                        </div>
                        <Button
                            size="sm"
                            isIconOnly
                            aria-label="Refresh dashboard"
                            onPress={refresh}
                        >
                            <TbRefresh />
                        </Button>
                    </div>
                    <div className="grid gap-1 rounded-2xl bg-gray-100 p-3 sm:grid-cols-3">
                        {metrics.map(({ title, icon: Icon, bg }, i) => {
                            const change = prev[i]
                                ? ((values[i] - prev[i]) * 100) / prev[i]
                                : null
                            return (
                                <UiButton
                                    data-yp-control=""
                                    type="button"
                                    key={title}
                                    aria-pressed={selected === i}
                                    className={
                                        'flex items-center sm:items-start sm:flex-col gap-2 rounded-2xl p-3 text-left min-w-0 ' +
                                        (selected === i
                                            ? 'bg-white shadow-md'
                                            : 'hover:bg-white/60')
                                    }
                                    onPress={() => select(i)}
                                >
                                    <span
                                        className={
                                            'flex items-center justify-center w-12 h-12 shrink-0 rounded-full text-2xl text-gray-900 ' +
                                            bg
                                        }
                                    >
                                        <Icon />
                                    </span>
                                    <span className="font-semibold">
                                        {title}
                                    </span>
                                    <span className="font-bold text-gray-900 text-lg xl:text-2xl break-all ml-auto sm:ml-0 sm:mt-1">
                                        {fmt(values[i], i)}
                                    </span>
                                    <span className="hidden sm:block text-xs">
                                        {change !== null ? (
                                            <>
                                                <b
                                                    className={
                                                        change >= 0
                                                            ? 'text-emerald-600'
                                                            : 'text-red-500'
                                                    }
                                                >
                                                    {change > 0 ? '+' : ''}
                                                    {change.toFixed(1)}%
                                                </b>{' '}
                                                vs prior {period} days
                                            </>
                                        ) : (
                                            'No prior activity'
                                        )}
                                    </span>
                                </UiButton>
                            )
                        })}
                    </div>
                    <Chart
                        type="line"
                        height={290}
                        series={[
                            {
                                name: metrics[selected].title,
                                data: current.map(
                                    (day) =>
                                        measures(buckets.get(day)!)[selected] /
                                        (selected === 1 ? 1 : 100),
                                ),
                            },
                        ]}
                        customOptions={{
                            colors: ['#4687f6'],
                            xaxis: {
                                categories: current.map((d) =>
                                    d.slice(5).replace('-', '/'),
                                ),
                                tickAmount: Math.min(period - 1, 6),
                            },
                            yaxis: {
                                min: 0,
                                max: values[selected] ? undefined : 1,
                                decimalsInFloat: selected === 1 ? 0 : 2,
                            },
                            tooltip: {
                                y: {
                                    formatter: (n) =>
                                        fmt(
                                            Math.round(
                                                n * (selected === 1 ? 1 : 100),
                                            ),
                                        ),
                                },
                            },
                        }}
                    />
                    <p className="text-sm">
                        {orders.length
                            ? 'Delivered orders by date in Vienna. Net sales include deposits and exclude refunds.'
                            : 'No deliveries in this period.'}
                    </p>
                </Card>
                <Card className="min-w-0">
                    <div className="flex items-center justify-between mb-4">
                        <h4>Recent deliveries</h4>
                        <Button
                            size="sm"
                            onPress={() => navigate('Operations')}
                        >
                            Open orders
                        </Button>
                    </div>
                    {orders.length ? (
                        <div className="overflow-x-auto">
                            <table className="table-default w-full text-left whitespace-nowrap">
                                <thead>
                                    <tr>
                                        <th>Order</th>
                                        <th>Branch</th>
                                        <th>Delivered</th>
                                        <th>Net sales</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {[...orders]
                                        .sort(
                                            (a, b) =>
                                                Date.parse(b.delivered_at) -
                                                Date.parse(a.delivered_at),
                                        )
                                        .slice(0, 6)
                                        .map((o) => (
                                            <tr key={o.reference}>
                                                <td
                                                    className="font-bold text-gray-900"
                                                    title={o.reference}
                                                >
                                                    #
                                                    {o.reference
                                                        .slice(2, 10)
                                                        .toUpperCase()}
                                                </td>
                                                <td>{o.branch}</td>
                                                <td>
                                                    {new Date(
                                                        o.delivered_at,
                                                    ).toLocaleDateString(
                                                        'en-GB',
                                                        {
                                                            timeZone:
                                                                'Europe/Vienna',
                                                        },
                                                    )}
                                                </td>
                                                <td>
                                                    {fmt(
                                                        o.captured - o.refunded,
                                                        0,
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <p>Delivered orders will appear here.</p>
                    )}
                </Card>
            </div>
            <div className="grid gap-4 content-start min-w-0">
                <Card>
                    <div className="flex items-center justify-between gap-2">
                        <h4>Reconciliation</h4>
                        <Button size="sm" onPress={() => navigate('Finance')}>
                            View
                        </Button>
                    </div>
                    <div className="flex items-center justify-between mt-6">
                        <div>
                            <h2>
                                {matched}{' '}
                                <span className="text-base text-gray-500">
                                    / {orders.length}{' '}
                                    {orders.length === 1 ? 'order' : 'orders'}
                                </span>
                            </h2>
                            <p>
                                {source?.startsWith('simulation')
                                    ? 'Simulated orders'
                                    : 'Matched deliveries'}
                            </p>
                        </div>
                        <div className="shrink-0 w-20">
                            <ProgressCircle
                                value={percent}
                                aria-label="Progress"
                                size="lg"
                            >
                                <ProgressCircle.Track>
                                    <ProgressCircle.TrackCircle />
                                    <ProgressCircle.FillCircle />
                                </ProgressCircle.Track>
                            </ProgressCircle>
                        </div>
                    </div>
                </Card>
                <Card>
                    <div className="flex items-center justify-between mb-5 gap-2">
                        <h4>Top branches</h4>
                        <Button
                            size="sm"
                            onPress={() => navigate('Restaurants')}
                        >
                            View all
                        </Button>
                    </div>
                    <div className="grid gap-5">
                        {top.map((b) => (
                            <div key={b.id} className="flex items-center gap-3">
                                <Avatar className="bg-gray-100 text-gray-700 shrink-0">
                                    <Avatar.Fallback>
                                        <TbBuildingStore />
                                    </Avatar.Fallback>
                                </Avatar>
                                <div className="flex-1 min-w-0 break-words">
                                    <span className="font-bold text-gray-900">
                                        {b.name}
                                    </span>
                                    <p>{b.restaurant}</p>
                                </div>
                                <span className="rounded-lg bg-emerald-100 text-emerald-700 px-2 py-1 font-bold">
                                    {counts.get(b.id)}
                                </span>
                            </div>
                        ))}
                        {!top.length && (
                            <p>No branch activity in this period.</p>
                        )}
                    </div>
                </Card>
            </div>
        </div>
    )
}
