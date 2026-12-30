import { Button, Form, Input, Modal } from '@heroui/react'
import {
    createContext,
    useContext,
    useLayoutEffect,
    useRef,
    useState,
    type ReactNode,
} from 'react'

type Question = {
    action: string
    message: string
    field?: { value: string; min: number; max: number; decimal?: boolean }
}
type Ask = (question: Question) => Promise<string | null>
const Decision = createContext<Ask | null>(null)

export function useDecision() {
    const ask = useContext(Decision)
    if (!ask) throw new Error('Missing DecisionProvider')
    return {
        confirm: async (action: string, message: string) =>
            (await ask({ action, message })) !== null,
        input: (message: string, field: NonNullable<Question['field']>) =>
            ask({ action: 'Continue', message, field }),
    }
}

export function DecisionProvider({ children }: { children: ReactNode }) {
    const [question, show] = useState<Question>()
    const pending = useRef<((answer: string | null) => void) | null>(null)
    const [value, edit] = useState('')
    const ask: Ask = (next) =>
        new Promise((resolve) => {
            if (pending.current) return resolve(null)
            pending.current = resolve
            edit(next.field?.value ?? '')
            show(next)
        })
    function finish(answer: string | null) {
        const resolve = pending.current
        pending.current = null
        show(undefined)
        edit('')
        resolve?.(answer)
    }
    useLayoutEffect(
        () => () => {
            pending.current?.(null)
            pending.current = null
        },
        [],
    )
    const field = question?.field
    return (
        <Decision.Provider value={ask}>
            {children}
            {question && (
                <Modal.Backdrop
                    isOpen
                    onOpenChange={(open) => {
                        if (!open) finish(null)
                    }}
                >
                    <Modal.Container>
                        <Modal.Dialog
                            aria-label={question.action}
                            className="p-6"
                        >
                            <Modal.Heading className="mb-4 text-xl font-bold">
                                {field ? 'Enter details' : question.action}
                            </Modal.Heading>
                            <Form
                                className="grid gap-5"
                                onSubmit={(event) => {
                                    event.preventDefault()
                                    if (
                                        !field ||
                                        value.trim().length >= field.min
                                    )
                                        finish(value.trim())
                                }}
                            >
                                {field ? (
                                    <label className="grid gap-3">
                                        {question.message}
                                        <Input
                                            autoFocus
                                            required
                                            value={value}
                                            maxLength={field.max}
                                            inputMode={
                                                field.decimal
                                                    ? 'decimal'
                                                    : 'text'
                                            }
                                            onChange={(event) =>
                                                edit(event.target.value)
                                            }
                                        />
                                    </label>
                                ) : (
                                    <p className="whitespace-pre-line break-words">
                                        {question.message}
                                    </p>
                                )}
                                <div className="flex flex-wrap justify-end gap-3">
                                    <Button
                                        type="button"
                                        autoFocus={!field}
                                        variant="secondary"
                                        onPress={() => finish(null)}
                                    >
                                        Cancel
                                    </Button>
                                    <Button
                                        type="submit"
                                        variant={field ? 'primary' : 'danger'}
                                        isDisabled={
                                            !!field &&
                                            value.trim().length < field.min
                                        }
                                    >
                                        {question.action}
                                    </Button>
                                </div>
                            </Form>
                        </Modal.Dialog>
                    </Modal.Container>
                </Modal.Backdrop>
            )}
        </Decision.Provider>
    )
}
