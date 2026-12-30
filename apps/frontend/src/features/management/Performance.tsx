import { Choice } from '@/features/shared/Choice'
import { useState } from 'react'
import { Button, Input } from '@heroui/react'
import {
    type Context,
    Grid,
    Feedback,
    Stat,
    download,
    eur,
    time,
    useReport,
} from './shared'

type Venue = {
    id: string
    restaurant: string
    branch: string
    orders: number
    delivered: number
    net: string
    cancelled: number
    missed: number
    prep: number | null
    score: number | null
    delayed: number
    checks: number
    holds: number
    reviews: number
    unavailable: number
}
type Data = {
    csat: {
        samples: number
        average: number | null
        positive: number | null
        low: number
    } | null
    audience: { buyers: number; repeat: number } | null
    products: {
        branch: string
        name: string
        sku: string
        revision: number
        units: number
        orders: number
        score: number | null
        reviews: number
    }[]
    venues: Venue[]
    couriers: {
        name: string
        id: string
        assigned: number
        minutes: number
        returned: number
        score: number
        reviews: number
        timed: number
        ontime: number
        incidents: number
        delivered: number
    }[]
    customers: {
        id: string
        name: string
        orders: number
        latest: string
        spend: string
        issues: number
        support: string
    }[]
    recent: {
        reference: string
        branch: string
        state: string
        at: string
        delay: number
        cents: number
        payment: string
        rating: number
        courierRating: number
    }[]
    food: {
        at: string
        reference: string
        branch: string
        passed: boolean
        seal: boolean
        recipe: boolean
        condition: boolean
        note: string
    }[]
    satisfaction: {
        customer: string
        category: string
        at: string
        stars: number
        note: string
    }[]
}
export function Performance({ admin, token }: Context) {
    const [days, range] = useState('30'),
        [branch, select] = useState(''),
        [search, filter] = useState('')
    const path = (admin ? 'admin' : 'business') + '/insights?days=' + days
    const summary = useReport<Data>(
        path + (branch ? '&branch=' + branch : ''),
        token,
    )
    const { data } = summary
    const [options, set] = useState<Venue[]>([])
    const venues = branch ? options : data?.venues || []
    const sum = (key: keyof Venue) =>
        data?.venues.reduce((n, r) => n + Number(r[key]), 0) ?? 0
    const match = (s: string) =>
        s.toLowerCase().includes(search.toLowerCase().trim())
    return (
        <div className="ops">
            <div className="ops-tools">
                <Choice
                    aria-label="Period"
                    value={days}
                    onChange={(selectedValue) => range(selectedValue)}
                    options={[
                        ...[1, 7, 30, 90, 365].map((n) => ({
                            id: n,
                            label: [
                                'Last ',
                                n,
                                ' day',
                                n === 1 ? '' : 's',
                            ].join(''),
                        })),
                    ]}
                />
                <Choice
                    aria-label="Branch"
                    value={branch}
                    onChange={(selectedValue) => {
                        set(venues)
                        select(selectedValue)
                    }}
                    options={[
                        { id: '', label: 'All branches' },
                        ...venues.map((r) => ({
                            id: r.id,
                            label: [r.restaurant, ' · ', r.branch].join(''),
                        })),
                    ]}
                />
                <Feedback {...summary} />
                <Button
                    isDisabled={!data}
                    onPress={() => download('performance', data)}
                >
                    Export JSON
                </Button>
            </div>
            {data && (
                <>
                    <div className="ops-stats">
                        <Stat
                            label="Delivered"
                            value={sum('delivered')}
                            detail={
                                sum('orders') +
                                ' orders · ' +
                                sum('cancelled') +
                                ' cancelled'
                            }
                        />
                        <Stat
                            label="Delivered value"
                            value={eur(sum('net'))}
                            detail="After recorded refunds"
                        />
                        <Stat
                            label="Delayed orders"
                            value={sum('delayed')}
                            detail={sum('missed') + ' missed kitchen offers'}
                        />
                        <Stat
                            label="Quality holds"
                            value={sum('holds')}
                            detail={sum('checks') + ' orders inspected'}
                        />
                    </div>
                    {admin && (
                        <div className="ops-stats">
                            {data.audience && (
                                <Stat
                                    label="Repeat customers"
                                    value={
                                        data.audience.buyers
                                            ? Math.round(
                                                  (100 * data.audience.repeat) /
                                                      data.audience.buyers,
                                              ) + '%'
                                            : '—'
                                    }
                                    detail={
                                        data.audience.repeat +
                                        ' of ' +
                                        data.audience.buyers +
                                        ' customers had 2+ deliveries'
                                    }
                                />
                            )}
                            {data.csat && (
                                <>
                                    <Stat
                                        label="App satisfaction"
                                        value={
                                            data.csat.positive === null
                                                ? '—'
                                                : data.csat.positive + '%'
                                        }
                                        detail={
                                            '4 or 5 stars · ' +
                                            data.csat.samples +
                                            (data.csat.samples === 1
                                                ? ' response'
                                                : ' responses')
                                        }
                                    />
                                    <Stat
                                        label="Average app rating"
                                        value={
                                            data.csat.average === null
                                                ? '—'
                                                : data.csat.average + ' / 5'
                                        }
                                        detail={
                                            data.csat.low +
                                            (data.csat.low === 1
                                                ? ' response'
                                                : ' responses') +
                                            ' of 1 or 2 stars'
                                        }
                                    />
                                </>
                            )}
                        </div>
                    )}
                    <p>
                        Based on order creation date. Test orders and pending
                        payments are excluded.
                    </p>
                    <Grid
                        title="Kitchen performance"
                        columns={[
                            'Restaurant',
                            'Branch',
                            'Delivered',
                            'Delayed',
                            'Missed offers',
                            'Prep min',
                            'Food / 5',
                            'Reviews',
                            'Unavailable now',
                            'Value',
                        ]}
                        rows={data.venues.map((v) => [
                            v.restaurant,
                            v.branch,
                            v.delivered,
                            v.delayed,
                            v.missed,
                            v.prep,
                            v.score,
                            v.reviews,
                            v.unavailable,
                            eur(v.net),
                        ])}
                    />
                    <Grid
                        title="Delivered dishes · top 500 by branch and menu revision"
                        columns={[
                            'Branch',
                            'Dish',
                            'SKU',
                            'Revision',
                            'Units',
                            'Orders',
                            'Order rating / 5',
                            'Reviews',
                        ]}
                        rows={data.products.map((p) => [
                            p.branch,
                            p.name,
                            p.sku,
                            p.revision,
                            p.units,
                            p.orders,
                            p.score,
                            p.reviews,
                        ])}
                    />
                    <Grid
                        title="Courier performance"
                        columns={[
                            'Courier',
                            'Account ID',
                            'Assigned',
                            'Delivered',
                            'On time',
                            'Ride min',
                            'Incidents',
                            'Returned',
                            'Rating / 5',
                            'Reviews',
                        ]}
                        rows={data.couriers.map((c) => [
                            c.name,
                            c.id,
                            c.assigned,
                            c.delivered,
                            c.timed
                                ? Math.round((c.ontime * 100) / c.timed) + '%'
                                : null,
                            c.minutes,
                            c.incidents,
                            c.returned,
                            c.score,
                            c.reviews,
                        ])}
                    />
                    <Input
                        aria-label="Find customer or order"
                        placeholder={
                            admin
                                ? 'Search customer, order or branch'
                                : 'Search order or branch'
                        }
                        value={search}
                        onChange={(e) => filter(e.target.value)}
                    />
                    {admin && (
                        <Grid
                            title="Customer relationships · latest 500"
                            columns={[
                                'Customer',
                                'Account ID',
                                'Orders',
                                'Last order',
                                'Value',
                                'Open cases',
                                'Support',
                            ]}
                            rows={data.customers
                                .filter((c) => match(c.name + c.id))
                                .map((c) => [
                                    c.name,
                                    c.id,
                                    c.orders,
                                    time(c.latest),
                                    eur(c.spend),
                                    c.issues,
                                    c.support,
                                ])}
                        />
                    )}
                    <Grid
                        title="Orders · latest 500"
                        columns={[
                            'Created',
                            'Reference',
                            'Branch',
                            'Stage',
                            'Payment',
                            'Total',
                            'Delay min',
                            'Food',
                            'Courier',
                        ]}
                        rows={data.recent
                            .filter((c) => match(c.reference + c.branch))
                            .map((c) => [
                                time(c.at),
                                c.reference,
                                c.branch,
                                c.state,
                                c.payment,
                                eur(c.cents),
                                c.delay,
                                c.rating,
                                c.courierRating,
                            ])}
                    />
                    <Grid
                        title="Food inspections · latest 500"
                        columns={[
                            'Checked',
                            'Reference',
                            'Branch',
                            'Result',
                            'Issues',
                            'Notes',
                        ]}
                        rows={data.food.map((f) => [
                            time(f.at),
                            f.reference,
                            f.branch,
                            f.passed ? 'Passed' : 'Held',
                            [
                                !f.seal && 'Seal',
                                !f.recipe && 'Recipe',
                                !f.condition && 'Condition',
                            ]
                                .filter(Boolean)
                                .join(', '),
                            f.note,
                        ])}
                    />
                    {admin && !branch && (
                        <Grid
                            title="App satisfaction · latest 500"
                            columns={[
                                'Date',
                                'Account ID',
                                'Category',
                                'Stars / 5',
                                'Feedback',
                            ]}
                            rows={data.satisfaction.map((s) => [
                                time(s.at),
                                s.customer,
                                s.category,
                                s.stars,
                                s.note,
                            ])}
                        />
                    )}
                </>
            )}
        </div>
    )
}
