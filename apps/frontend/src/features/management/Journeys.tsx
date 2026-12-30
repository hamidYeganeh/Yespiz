import { Choice } from '@/features/shared/Choice'
import { useMemo, useState } from 'react'
import { Button, Input } from '@heroui/react'
import { api } from '../../panel-api'
import { Stat, Grid, download, time, useReport, Feedback } from './shared'

type EventRow = {
    session: string
    cursor: string
    seq: number
    at: string
    userId: string
    page: string
    action: string
    app: string
    elapsedMs: number | null
}
type Link = { from: string; to: string; count: number }
function Sankey({ links }: { links: Link[] }) {
    if (!links.length) return <p>No consecutive page views yet.</p>
    const top = links.sort((a, b) => b.count - a.count).slice(0, 18)
    const total = top.reduce((n, e) => n + e.count, 0)
    const left = new Map<string, number>(),
        right = new Map<string, number>()
    for (const e of top) {
        left.set(e.from, (left.get(e.from) || 0) + e.count)
        right.set(e.to, (right.get(e.to) || 0) + e.count)
    }
    const scale = 220 / total
    const height = 260 + Math.max(left.size, right.size) * 22
    function layout(nodes: Map<string, number>, x: number) {
        let y = 12
        const position = new Map<string, number>()
        const bars = Array.from(nodes, ([label, count]) => {
            const first = y
            position.set(label, y)
            y += scale * count + 22
            return (
                <g key={label}>
                    <rect
                        fill={x < 300 ? '#2353ba' : '#078474'}
                        x={x}
                        y={first}
                        width="8"
                        height={Math.max(count * scale, 1)}
                        rx="2"
                    />
                    <text
                        x={x < 300 ? x - 10 : x + 18}
                        y={first + (count * scale) / 2 + 4}
                        textAnchor={x < 300 ? 'end' : 'start'}
                    >
                        {label} · {count}
                    </text>
                </g>
            )
        })
        return { position, bars }
    }
    const a = layout(left, 170),
        b = layout(right, 602)
    function take(map: Map<string, number>, label: string, width: number) {
        const value = map.get(label)!
        map.set(label, value + width)
        return value + width / 2
    }
    return (
        <div className="ops-scroll">
            <svg
                viewBox={'0 0 780 ' + height}
                style={{ minWidth: 640, maxHeight: 550, width: '100%' }}
                role="img"
                aria-label="Sankey of the most frequent transitions"
            >
                <defs>
                    <linearGradient
                        id="flow"
                        gradientUnits="userSpaceOnUse"
                        x1="178"
                        x2="602"
                        y1="0"
                        y2="0"
                    >
                        <stop stopColor="#4174dc" />
                        <stop offset="1" stopColor="#13a895" />
                    </linearGradient>
                </defs>
                {top.map((e) => {
                    const w = e.count * scale,
                        y = take(a.position, e.from, w),
                        z = take(b.position, e.to, w)
                    return (
                        <path
                            key={e.from + '-' + e.to}
                            d={
                                'M178 ' +
                                y +
                                ' C410 ' +
                                y +
                                ' 370 ' +
                                z +
                                ' 602 ' +
                                z
                            }
                            stroke="url(#flow) #4174dc"
                            strokeWidth={w}
                            opacity=".48"
                            fill="none"
                        >
                            <title>
                                {e.from} → {e.to} · {e.count}
                            </title>
                        </path>
                    )
                })}
                {a.bars}
                {b.bars}
            </svg>
        </div>
    )
}
export function Journeys({ token }: { token: string }) {
    const [app, select] = useState('customer'),
        [user, filter] = useState(''),
        [extra, append] = useState<EventRow[]>([]),
        [error, warn] = useState(''),
        [busy, wait] = useState(false)
    const url = 'admin/yesride/journeys'
    const result = useReport<EventRow[]>(url, token)
    const data = useMemo(
        () =>
            [...(result.data || []), ...extra].filter(
                (e) => e.app === app && e.userId.includes(user.trim()),
            ),
        [result.data, app, extra, user],
    )
    const steps =
        app === 'customer'
            ? ['Home', 'Dish', 'Basket', 'Checkout', 'order']
            : ['Offer', 'accept', 'pickup', 'deliver']
    const counts = steps.map(() => 0),
        sessions = new Map<string, EventRow[]>(),
        links = new Map<string, Link>()
    for (const e of data) {
        const k = e.userId + e.session
        if (!sessions.has(k)) sessions.set(k, [])
        sessions.get(k)!.push(e)
    }
    for (const rows of sessions.values()) {
        let prev = '',
            stage = 0
        for (const e of rows.sort((x, y) => x.seq - y.seq)) {
            if (
                (e.action === 'view' ? e.page : e.action) === steps[stage] ||
                (steps[stage] === 'accept' && e.action === 'batch')
            )
                counts[stage++]++
            if (e.action !== 'view') continue
            if (prev && prev !== e.page) {
                const k = prev + '-' + e.page
                const link = links.get(k) || {
                    from: prev,
                    to: e.page,
                    count: 0,
                }
                link.count++
                links.set(k, link)
            }
            prev = e.page
        }
    }
    const loads = data
        .filter((e) => e.action === 'load' && e.elapsedMs != null)
        .map((e) => e.elapsedMs!)
        .sort((a, b) => a - b)
    const cursor = extra.at(-1)?.cursor || result.data?.at(-1)?.cursor
    return (
        <div className="ops">
            <div className="ops-tools">
                <Choice
                    aria-label="Application"
                    value={app}
                    onChange={(selectedValue) => select(selectedValue)}
                    options={[
                        { id: 'customer', label: 'Yespiz' },
                        { id: 'courier', label: 'YesRide' },
                    ]}
                />
                <Input
                    placeholder="Filter by account ID"
                    aria-label="Account ID"
                    value={user}
                    onChange={(e) => filter(e.target.value)}
                />
                <Feedback
                    error={error || result.error}
                    refresh={() => {
                        append([])
                        warn('')
                        result.refresh()
                    }}
                />
                <Button
                    isDisabled={!data.length}
                    onPress={() => download('events', data)}
                >
                    Export events
                </Button>
            </div>
            <p>
                Consenting accounts · last 30 days ·{' '}
                {(result.data?.length || 0) + extra.length} events loaded across
                both apps. All calculations use the loaded records.
            </p>
            <div className="ops-stats">
                <Stat
                    label="Accounts"
                    value={new Set(data.map((e) => e.userId)).size}
                />
                <Stat label="Sessions" value={sessions.size} />
                <Stat
                    label="App & API errors"
                    value={
                        data.filter((e) => e.action.endsWith('error')).length
                    }
                />
                <Stat
                    label="Page load · p75"
                    value={
                        loads.length
                            ? loads[Math.ceil(loads.length * 0.75) - 1] + ' ms'
                            : '—'
                    }
                />
            </div>
            <div className="ops-split">
                <section className="ops-panel">
                    <h3>Ordered funnel</h3>
                    <p>Sessions reaching each step in order.</p>
                    {steps.map((s, i) => (
                        <div key={s} className="ops-step">
                            <b>{s}</b>
                            <span>
                                {counts[i]} ·{' '}
                                {counts[0]
                                    ? Math.round(
                                          (counts[i] * 100) / counts[0],
                                      ) + '%'
                                    : '—'}
                            </span>
                            <progress value={counts[i]} max={counts[0] || 1} />
                        </div>
                    ))}
                </section>
                <section className="ops-panel">
                    <h3>Page transitions · top 18</h3>
                    <Sankey links={Array.from(links.values())} />
                </section>
            </div>
            <Grid
                title="Activity · latest 200"
                columns={['Time', 'Account', 'Session', 'Page', 'Action', 'ms']}
                rows={data
                    .slice(0, 200)
                    .map((e) => [
                        time(e.at),
                        e.userId,
                        e.session.slice(0, 8),
                        e.page,
                        e.action,
                        e.elapsedMs,
                    ])}
            />
            {cursor &&
                (result.data?.length || 0) + extra.length > 0 &&
                ((result.data?.length || 0) + extra.length) % 2000 === 0 && (
                    <Button
                        isDisabled={busy}
                        onPress={async () => {
                            wait(true)
                            try {
                                const rows = await api<EventRow[]>(
                                    url + '?before=' + cursor,
                                    token,
                                )
                                if (rows.length)
                                    append((prev) => prev.concat(rows))
                                else warn('All records loaded.')
                            } catch {
                                warn('Cannot load older events.')
                            } finally {
                                wait(false)
                            }
                        }}
                    >
                        Load older events
                    </Button>
                )}
        </div>
    )
}
