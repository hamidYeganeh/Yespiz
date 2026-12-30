import { Choice } from '@/features/shared/Choice'
import { useState } from 'react'
import { Button, Form, Input, TextArea } from '@heroui/react'
import { type Context, Feedback, download, time, useReport } from './shared'

type Case = {
    id: string
    title: string
    reference: string
    version: number
    state: string
    kind: string
    priority: string
    overdue: boolean
    due: string
    branch: string
    customer: string
    assignee: string
    mine: boolean
    history: { action: string; note: string; by: string; at: string }[]
}
export function Cases({ admin, token }: Context) {
    const base = admin ? 'admin' : 'business',
        path = base + '/cases'
    const rows = useReport<Case[]>(path, token, 30000),
        branches = useReport<{
            venues: { id: string; branch: string; restaurant: string }[]
        }>(base + '/insights?days=1', token)
    const [show, change] = useState('active'),
        [query, filter] = useState('')
    const visible = rows.data?.filter(
        (c) =>
            (show === 'all' ||
                (show === 'mine'
                    ? c.mine
                    : show === 'active'
                      ? c.state !== 'resolved'
                      : show === 'overdue'
                        ? c.overdue
                        : c.state === show)) &&
            [c.customer, c.title, c.reference, c.branch, c.assignee]
                .join(' ')
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
    )
    return (
        <div className="ops">
            <div className="ops-tools">
                <Choice
                    value={show}
                    aria-label="Case status"
                    onChange={(selectedValue) => change(selectedValue)}
                    options={[
                        ...[
                            'active',
                            'open',
                            'working',
                            'overdue',
                            'mine',
                            'resolved',
                            'all',
                        ].map((s) => ({ id: s, label: s })),
                    ]}
                />
                <Input
                    placeholder="Account, branch, order or title"
                    aria-label="Find cases"
                    value={query}
                    onChange={(e) => filter(e.target.value)}
                />
                <Feedback {...rows} />
                <Button
                    isDisabled={!visible?.length}
                    onPress={() => download('cases', visible)}
                >
                    Export cases
                </Button>
            </div>
            <details className="ops-panel">
                <summary>Create case</summary>
                <Form
                    onSubmit={(e) => {
                        e.preventDefault()
                        const form = e.currentTarget
                        const d = Object.fromEntries(new FormData(form))
                        void rows.send(
                            path,
                            {
                                ...d,
                                branchId: d.branchId || undefined,
                                customer: d.customer || undefined,
                                reference: d.reference || undefined,
                                hours: Number(d.hours),
                            },
                            () => {
                                form.reset()
                                change('active')
                                filter('')
                            },
                        )
                    }}
                >
                    <label>
                        Title
                        <Input
                            required
                            name="title"
                            minLength={3}
                            maxLength={150}
                        />
                    </label>
                    <div className="ops-tools">
                        <Choice
                            name="kind"
                            label="Category"
                            options={[
                                ...[
                                    'quality',
                                    'delivery',
                                    'service',
                                    'operations',
                                    'feedback',
                                ].map((k) => ({ id: k, label: k })),
                            ]}
                        />
                        <Choice
                            name="priority"
                            label="Priority"
                            options={[
                                { id: 'normal', label: 'normal' },
                                { id: 'urgent', label: 'urgent' },
                            ]}
                        />
                        <label>
                            Due in hours
                            <Input
                                required
                                name="hours"
                                type="number"
                                defaultValue="24"
                                min={1}
                                max={720}
                            />
                        </label>
                    </div>
                    <Choice
                        name="branchId"
                        label="Visible to branch"
                        options={[
                            {
                                id: '',
                                label: admin
                                    ? 'Admin only unless linked to an order'
                                    : 'Choose a branch or enter an order',
                            },
                            ...(branches.data?.venues ?? []).map((b) => ({
                                id: b.id,
                                label: [b.restaurant, ' · ', b.branch].join(''),
                            })),
                        ]}
                    />
                    <label>
                        Order reference · sets the branch automatically
                        <Input name="reference" />
                    </label>
                    {admin && (
                        <label>
                            Account ID · optional
                            <Input name="customer" />
                        </label>
                    )}
                    <label>
                        Note · visible to the selected restaurant
                        <TextArea name="note" maxLength={800} />
                    </label>
                    <Button type="submit" isDisabled={rows.busy}>
                        Save case
                    </Button>
                </Form>
            </details>
            <p>
                {visible?.length ?? 0} matching cases · up to 500 current
                records
            </p>
            {visible?.map((c) => (
                <article key={c.id} className="ops-panel">
                    <div className="ops-tools">
                        <span
                            className="ops-tag"
                            data-bad={c.overdue || c.priority === 'urgent'}
                        >
                            {c.state} · {c.priority}
                        </span>
                        <b>{c.kind}</b>
                        <small>
                            {c.overdue ? 'Overdue' : 'Due'} {time(c.due)}
                        </small>
                    </div>
                    <h3>{c.title}</h3>
                    <p>
                        {c.branch || 'Admin only'} ·{' '}
                        {c.assignee || 'Unassigned'} {c.reference} {c.customer}
                    </p>
                    {c.history.map((h, i) => (
                        <div key={i} className="ops-log">
                            <small>
                                {time(h.at)} · {h.by} · {h.action}
                            </small>
                            <p>{h.note}</p>
                        </div>
                    ))}
                    <Form
                        key={c.version}
                        onSubmit={(e) => {
                            e.preventDefault()
                            void rows.send(path + '/' + c.id, {
                                version: c.version,
                                ...Object.fromEntries(
                                    new FormData(e.currentTarget),
                                ),
                            })
                        }}
                    >
                        <div className="ops-tools">
                            <Choice
                                name="action"
                                aria-label="Next step"
                                options={[
                                    ...(c.state === 'resolved'
                                        ? ['reopen']
                                        : [
                                              ...(!c.assignee ||
                                              (admin && !c.mine)
                                                  ? ['claim']
                                                  : []),
                                              'note',
                                              'escalate',
                                              ...(c.state === 'working' &&
                                              (admin || c.mine)
                                                  ? ['resolve']
                                                  : []),
                                          ]
                                    ).map((id) => ({ id, label: id })),
                                ]}
                            />
                            <Input
                                required
                                name="note"
                                minLength={2}
                                maxLength={800}
                                placeholder="Action note"
                                aria-label="Action note"
                            />
                            <Button type="submit" isDisabled={rows.busy}>
                                Update case
                            </Button>
                        </div>
                    </Form>
                </article>
            ))}
        </div>
    )
}
