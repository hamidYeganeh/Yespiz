import { Choice } from '@/features/shared/Choice'
import {
    Button as UiButton,
    Form as UiForm,
    TextArea as UiTextArea,
} from '@heroui/react'
import { useEffect, useState } from 'react'
import { api } from '../../panel-api'

type Thread = {
    id: string
    reference: string | null
    zoneId: string | null
    zone: string | null
    city: string | null
    customer: string
    state: string
    version: number
    updatedAt: string
    assignee?: string
    mine: boolean
}
type Message = {
    id: string
    text: string
    sender: string
    kind: string
    time: string
    url?: string
}
const root = 'admin/support/threads'
export default function SupportInbox({
    token,
    initialThread = '',
}: {
    token: string
    initialThread?: string
}) {
    const [rows, set] = useState<Thread[]>()
    const [selected, select] = useState(initialThread)
    const [region, filter] = useState('')
    const zones = new Map(
        rows
            ?.filter((t) => t.zoneId)
            .map((t) => [
                t.zoneId!,
                [t.city, t.zone].filter(Boolean).join(' · '),
            ]),
    )
    const visible = rows?.filter(
        (t) => !region || (t.zoneId ?? 'general') === region,
    )
    const [messages, display] = useState<Message[]>([])
    const [error, fail] = useState('')
    const [busy, wait] = useState(false)
    const [revision, reload] = useState(0)
    const current = rows?.find((t) => t.id === selected)
    const version = current?.version
    useEffect(() => {
        let alive = true,
            timer: number
        async function refresh() {
            try {
                const items = await api<Thread[]>(root, token)
                if (alive) set(items)
            } catch {
                if (alive) fail('Unable to load support requests.')
            } finally {
                if (alive) timer = window.setTimeout(refresh, 10000)
            }
        }
        void refresh()
        return () => {
            alive = false
            clearTimeout(timer)
        }
    }, [token, revision])
    useEffect(() => {
        if (!selected) return
        let alive = true
        api<Message[]>(root + '/' + selected + '/messages', token)
            .then((items) => {
                if (alive) display(items)
            })
            .catch(() => {
                if (alive) fail('Unable to read messages.')
            })
        return () => {
            alive = false
        }
    }, [token, selected, version, revision])
    async function send(action: string, text?: string) {
        if (!current) return
        wait(true)
        fail('')
        try {
            await api(root + '/' + current.id + '/' + action, token, {
                expectedVersion: current.version,
                text,
            })
            reload((n) => n + 1)
            return true
        } catch {
            fail(
                'This request may have changed. Refresh and check before retrying.',
            )
            return false
        } finally {
            wait(false)
        }
    }
    async function download(m: Message) {
        try {
            const res = await fetch(
                '/api/v1/admin/support/chat/messages/' +
                    encodeURIComponent(m.id) +
                    '/attachment',
                {
                    headers: { Authorization: 'Bearer ' + token },
                    cache: 'no-store',
                },
            )
            if (!res.ok) throw Error()
            const a = document.createElement('a')
            a.href = URL.createObjectURL(await res.blob())
            a.download =
                'support-' +
                m.id +
                '.' +
                ({
                    'audio/webm': 'webm',
                    'video/webm': 'webm',
                    'audio/ogg': 'ogg',
                    'video/mp4': 'mp4',
                    'audio/mp4': 'm4a',
                    'audio/mpeg': 'mp3',
                    'image/png': 'png',
                    'image/jpeg': 'jpg',
                    'image/webp': 'webp',
                    'application/pdf': 'pdf',
                }[res.headers.get('Content-Type')?.split(';')[0] ?? ''] ??
                    'bin')
            a.click()
            setTimeout(() => URL.revokeObjectURL(a.href), 30000)
        } catch {
            fail('Unable to download attachment.')
        }
    }
    return (
        <fieldset className="yp-card" disabled={busy}>
            <div className="yp-bar">
                <h2>
                    Support ·{' '}
                    {visible?.filter((r) => r.state === 'OPEN').length ?? '…'}{' '}
                    open
                </h2>
                <UiButton
                    data-yp-control=""
                    type="button"
                    className="minor"
                    onPress={() => {
                        fail('')
                        reload((n) => n + 1)
                    }}
                >
                    Refresh
                </UiButton>
            </div>
            {error && <p role="alert">{error}</p>}
            <Choice
                value={region}
                onChange={(selectedValue) => {
                    filter(selectedValue)
                    select('')
                    display([])
                }}
                label="Region"
                options={[
                    { id: '', label: 'All regions' },
                    { id: 'general', label: 'No region' },
                    ...Array.from(zones, ([id, label]) => ({
                        id: id,
                        label: label,
                    })),
                ]}
            />
            {visible?.length === 0 && (
                <p className="yp-empty">No conversations yet.</p>
            )}
            <div className="yp-grid">
                <section>
                    {visible?.map((t) => (
                        <article key={t.id}>
                            <b>
                                {t.customer} · {t.state}
                            </b>
                            {t.reference && (
                                <p>
                                    #{t.reference.slice(2, 10).toUpperCase()} ·{' '}
                                    {t.city} · {t.zone}
                                </p>
                            )}
                            <p>
                                {new Date(t.updatedAt).toLocaleString()} ·{' '}
                                {t.assignee ?? 'Unassigned'}
                            </p>
                            <UiButton
                                data-yp-control=""
                                type="button"
                                className={selected === t.id ? '' : 'minor'}
                                onPress={() => {
                                    if (selected !== t.id) {
                                        display([])
                                        select(t.id)
                                        fail('')
                                    }
                                }}
                            >
                                View conversation
                            </UiButton>
                        </article>
                    ))}
                </section>
                {current && (
                    <section key={current.id}>
                        <h3>
                            {current.customer}{' '}
                            {current.reference &&
                                ' · #' +
                                    current.reference
                                        .slice(2, 10)
                                        .toUpperCase()}
                        </h3>
                        {messages.map((m) => (
                            <article key={m.id}>
                                <small>
                                    {m.sender === 'support'
                                        ? 'Yespiz support'
                                        : current.customer}{' '}
                                    · {new Date(m.time).toLocaleString()}
                                </small>
                                {m.url ? (
                                    <UiButton
                                        data-yp-control=""
                                        type="button"
                                        className="minor"
                                        onPress={() => void download(m)}
                                    >
                                        Download {m.kind} · {m.text}
                                    </UiButton>
                                ) : (
                                    <p
                                        style={{
                                            whiteSpace: 'pre-wrap',
                                            overflowWrap: 'anywhere',
                                        }}
                                    >
                                        {m.text}
                                    </p>
                                )}
                            </article>
                        ))}
                        {current.state !== 'CLOSED' &&
                            (!current.assignee || current.mine) && (
                                <>
                                    {!current.mine && (
                                        <UiButton
                                            data-yp-control=""
                                            type="button"
                                            onPress={() => void send('claim')}
                                        >
                                            Assign to me
                                        </UiButton>
                                    )}
                                    <UiForm
                                        data-yp-control=""
                                        onSubmit={async (e) => {
                                            e.preventDefault()
                                            const form = e.currentTarget
                                            const text = String(
                                                new FormData(form).get('reply'),
                                            ).trim()
                                            if (
                                                text &&
                                                (await send('reply', text))
                                            )
                                                form.reset()
                                        }}
                                    >
                                        <label>
                                            Reply
                                            <UiTextArea
                                                data-yp-control=""
                                                required
                                                name="reply"
                                                maxLength={4000}
                                            />
                                        </label>
                                        <UiButton
                                            data-yp-control=""
                                            type="submit"
                                        >
                                            Send reply
                                        </UiButton>
                                        <UiButton
                                            data-yp-control=""
                                            className="minor"
                                            type="button"
                                            onPress={() => void send('close')}
                                        >
                                            Close request
                                        </UiButton>
                                    </UiForm>
                                </>
                            )}
                    </section>
                )}
            </div>
        </fieldset>
    )
}
