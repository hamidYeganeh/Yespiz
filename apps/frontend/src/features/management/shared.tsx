import { useEffect, useState, useCallback } from 'react'
import { api } from '../../panel-api'
import { Button, Card } from '@heroui/react'

export type Context = { token: string; admin: boolean }
export function useReport<T>(path: string, token: string, interval = 0) {
    const [state, set] = useState<{ path: string; data: T }>()
    const [error, warn] = useState('')
    const [revision, tick] = useState(0)
    const [busy, wait] = useState(false)
    const refresh = useCallback(() => tick((n) => n + 1), [])
    useEffect(() => {
        let active = true
        let serial = 0
        async function load() {
            const n = ++serial
            try {
                const data = await api<T>(path, token)
                if (active && n === serial) {
                    set({ path, data })
                    warn('')
                }
            } catch {
                if (active && n === serial)
                    warn('Cannot load current records. Retry to refresh.')
            }
        }
        void load()
        const id = interval
            ? setInterval(() => {
                  if (!document.hidden) void load()
              }, interval)
            : undefined
        return () => {
            active = false
            clearInterval(id)
        }
    }, [path, token, revision, interval])
    async function send(url: string, data: object, after?: () => void) {
        if (busy) return
        wait(true)
        try {
            await api(url, token, data)
            after?.()
            refresh()
        } catch (e) {
            warn(
                e instanceof Error && e.message === '409'
                    ? 'Already changed or invalid transition. Refresh before retrying.'
                    : 'Could not save. Check the latest record and try again.',
            )
        } finally {
            wait(false)
        }
    }
    return {
        data: state?.path === path ? state.data : undefined,
        busy,
        refresh,
        send,
        error,
    }
}
export const eur = (n: number | string) =>
    new Intl.NumberFormat('en-AT', {
        style: 'currency',
        currency: 'EUR',
    }).format(Number(n) / 100)
export const time = (s: string) =>
    new Date(s).toLocaleString('en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
    })
export function download(name: string, data: unknown) {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
    )
    a.download =
        'yespiz-' + name + '-' + new Date().toISOString().slice(0, 10) + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function Stat({
    label,
    value,
    detail,
}: {
    label: string
    value: string | number
    detail?: string
}) {
    return (
        <Card className="ops-stat">
            <Card.Header>
                <Card.Description>{label}</Card.Description>
                <Card.Title>{value}</Card.Title>
            </Card.Header>
            {detail && <small>{detail}</small>}
        </Card>
    )
}
export function Feedback({
    error,
    refresh,
}: {
    error: string
    refresh: () => void
}) {
    return (
        <div className="ops-tools">
            {error && <span role="alert">{error}</span>}
            <Button variant="secondary" onPress={refresh}>
                Refresh
            </Button>
        </div>
    )
}
export function Grid({
    title,
    columns,
    rows,
}: {
    title: string
    columns: string[]
    rows: (string | number | null | undefined)[][]
}) {
    return (
        <section className="ops-panel">
            <h3>{title}</h3>
            {rows.length ? (
                <div className="ops-scroll">
                    <table>
                        <thead>
                            <tr>
                                {columns.map((v) => (
                                    <th key={v}>{v}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row, i) => (
                                <tr key={i}>
                                    {row.map((v, j) => (
                                        <td key={j}>{v ?? '—'}</td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p>No records in this period.</p>
            )}
        </section>
    )
}
