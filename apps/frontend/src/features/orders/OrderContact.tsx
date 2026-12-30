import { Form as UiForm, TextArea as UiTextArea, Button as UiButton } from "@heroui/react";
import { useEffect, useState } from 'react'
import { api } from '../../panel-api'

type ContactMessage = {
    id: string
    sender: 'support' | 'kitchen' | 'courier'
    text: string
    time: string
}
type Conversation = { context: string; messages: ContactMessage[] }
export default function OrderContact({
    path,
    token,
    label,
    waiting,
    canWrite = true,
}: {
    path: string
    token: string
    label: string
    waiting: boolean
    canWrite?: boolean
}) {
    const [open, toggle] = useState(false)
    const [thread, set] = useState<Conversation>()
    const [error, fail] = useState('')
    const [revision, refresh] = useState(0)
    useEffect(() => {
        if (!open) return
        let alive = true,
            timer: number
        async function read() {
            try {
                const next = await api<Conversation>(path, token)
                if (alive) {
                    set(next)
                    fail('')
                }
            } catch {
                if (alive) {
                    set(undefined)
                    fail(
                        'Conversation unavailable. Check the current assignment.',
                    )
                }
            } finally {
                if (alive) timer = window.setTimeout(read, 10000)
            }
        }
        void read()
        return () => {
            alive = false
            window.clearTimeout(timer)
        }
    }, [open, path, token, revision])
    return (
        <details
            onToggle={(event) => {
                toggle(event.currentTarget.open)
                if (!event.currentTarget.open) set(undefined)
            }}
        >
            <summary style={{ cursor: 'pointer', paddingBlock: 10 }}>
                {label}
                {waiting ? ' · Reply needed' : ''}
            </summary>
            {error && <p role="alert">{error}</p>}
            {thread && (
                <>
                    <div
                        role="log"
                        style={{
                            maxHeight: 280,
                            overflowY: 'auto',
                            overflowWrap: 'anywhere',
                        }}
                    >
                        {thread.messages.length === 0 && (
                            <p>No messages yet.</p>
                        )}
                        {thread.messages.map((m) => (
                            <div key={m.id}>
                                <small>
                                    {m.sender} ·{' '}
                                    {new Date(m.time).toLocaleString()}
                                </small>
                                <p style={{ whiteSpace: 'pre-wrap' }}>
                                    {m.text}
                                </p>
                            </div>
                        ))}
                    </div>
                    {canWrite ? (
                        <ContactComposer
                            key={thread.context}
                            context={thread.context}
                            path={path}
                            token={token}
                            sent={() => refresh((n) => n + 1)}
                        />
                    ) : (
                        <p>Take this case to reply.</p>
                    )}
                </>
            )}
        </details>
    )
}
function ContactComposer({
    context,
    path,
    token,
    sent,
}: {
    context: string
    path: string
    token: string
    sent: () => void
}) {
    const [text, change] = useState('')
    const [busy, wait] = useState(false)
    const [failed, fail] = useState(false)
    const [key, retry] = useState('')
    return (
        <UiForm data-yp-control=""
            onSubmit={async (e) => {
                e.preventDefault()
                if (!text.trim() || busy) return
                const id = key || crypto.randomUUID()
                wait(true)
                try {
                    await api(
                        path,
                        token,
                        { text: text.trim(), context },
                        'POST',
                        id,
                    )
                    change('')
                    retry('')
                    fail(false)
                    sent()
                } catch {
                    retry(id)
                    fail(true)
                } finally {
                    wait(false)
                }
            }}
        >
            <label>
                Message
                <UiTextArea data-yp-control=""
                    required
                    disabled={busy}
                    maxLength={1000}
                    value={text}
                    onChange={(e) => {
                        change(e.target.value)
                        retry('')
                        fail(false)
                    }}
                />
            </label>
            {failed && (
                <p role="alert">
                    Could not confirm delivery. Check the conversation before
                    retrying.
                </p>
            )}
            <UiButton data-yp-control="" type="submit" isDisabled={!text.trim() || busy}>
                {busy ? 'Sending…' : failed ? 'Retry' : 'Send message'}
            </UiButton>
        </UiForm>
    )
}
