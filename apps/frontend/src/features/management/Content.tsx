import { Choice } from '@/features/shared/Choice'
import { useState } from 'react'
import { Button, Form, Input, TextArea } from '@heroui/react'
import { Feedback, time, useReport } from './shared'

type Version = {
    version: number
    headline: string
    message: string
    action: string
    at: string
    name: string
    expires?: string
}
export function Content({ token }: { token: string }) {
    const [channel, select] = useState('home/en'),
        [draft, edit] = useState<Version>()
    const [slot, locale] = channel.split('/')
    const rows = useReport<Version[]>(
        'admin/content?slot=' + slot + '&locale=' + locale,
        token,
    )
    const latest = rows.data?.[0]
    const active = rows.data?.find((r) => r.action !== 'draft')
    return (
        <div className="ops">
            <div className="ops-tools">
                <Choice
                    value={channel}
                    aria-label="Placement"
                    onChange={(selectedValue) => {
                        select(selectedValue)
                        edit(undefined)
                    }}
                    options={[
                        { id: 'home/en', label: 'Yespiz · English' },
                        { id: 'home/de', label: 'Yespiz · Deutsch' },
                        { id: 'courier/en', label: 'YesRide · Alerts' },
                    ]}
                />
                <Feedback {...rows} />
            </div>
            <div className="ops-split">
                <section className="ops-panel">
                    <h3>Announcement</h3>
                    <p>
                        {active?.action === 'publish' &&
                        (!active.expires ||
                            Date.parse(active.expires) >
                                Date.parse(new Date().toISOString()))
                            ? 'Live · revision ' + active.version
                            : 'No live announcement'}
                    </p>
                    <Form
                        key={
                            channel +
                            '-' +
                            draft?.version +
                            '-' +
                            latest?.version
                        }
                        onSubmit={(e) => {
                            e.preventDefault()
                            const fields = Object.fromEntries(
                                new FormData(e.currentTarget),
                            )
                            void rows.send(
                                'admin/content',
                                {
                                    slot,
                                    locale,
                                    version: latest?.version ?? 0,
                                    ...fields,
                                    expires: fields.expires
                                        ? new Date(
                                              String(fields.expires),
                                          ).toISOString()
                                        : undefined,
                                },
                                () => edit(undefined),
                            )
                        }}
                    >
                        <label>
                            Headline
                            <Input
                                required
                                name="headline"
                                maxLength={70}
                                defaultValue={
                                    draft?.headline ?? latest?.headline
                                }
                            />
                        </label>
                        <label>
                            Message
                            <TextArea
                                required
                                rows={4}
                                name="message"
                                maxLength={300}
                                defaultValue={draft?.message ?? latest?.message}
                            />
                        </label>
                        <label>
                            Expires · optional, local time
                            <Input name="expires" type="datetime-local" />
                        </label>
                        <Choice
                            name="action"
                            label="Visibility"
                            options={[
                                { id: 'draft', label: 'Save draft' },
                                { id: 'publish', label: 'Publish' },
                                { id: 'withdraw', label: 'Withdraw' },
                            ]}
                        />
                        <Button
                            type="submit"
                            isDisabled={!rows.data || rows.busy}
                        >
                            Save revision
                        </Button>
                    </Form>
                </section>
                <section className="ops-panel">
                    <h3>Revision history</h3>
                    {rows.data?.map((r) => (
                        <div key={r.version} className="ops-log">
                            <small>
                                v{r.version} · {r.action} · {r.name} ·{' '}
                                {time(r.at)}
                            </small>
                            <h4>{r.headline}</h4>
                            <p>{r.message}</p>
                            <Button variant="secondary" onPress={() => edit(r)}>
                                Restore to editor
                            </Button>
                        </div>
                    ))}
                </section>
            </div>
        </div>
    )
}
