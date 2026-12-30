import { Button as UiButton } from '@heroui/react'
import { useEffect, useState, type ReactNode } from 'react'
import {
    TbAlignLeft,
    TbBell,
    TbBuildingStore,
    TbChartPie,
    TbChevronDown,
    TbCreditCard,
    TbHeadset,
    TbMap2,
    TbMenu2,
    TbMotorbike,
    TbPizza,
    TbReceipt,
    TbSearch,
    TbShoppingCart,
    TbUserShield,
    TbLogout,
} from 'react-icons/tb'
import Header from '@/components/template/Header'
import { Avatar, Drawer, Modal, Input } from '@heroui/react'
import { DecisionProvider } from '../shared/DecisionDialog'

const monitoring = {
    title: 'Management tools',
    links: [
        ['Insights', 'Performance', TbChartPie],
        ['Cases', 'Cases & tasks', TbHeadset],
        ['Cashbook', 'Courier accounts', TbReceipt],
    ],
} as const
const adminGroups = [
    {
        title: 'Dashboard',
        links: [
            ['Dashboard', 'Overview', TbChartPie],
            ['Journeys', 'User journeys', TbMap2],
            ['Content', 'Announcements', TbBell],
        ],
    },
    monitoring,
    {
        title: 'Management',
        links: [
            ['Access', 'Access', TbUserShield],
            ['Markets', 'Markets', TbMap2],
            ['Restaurants', 'Restaurants', TbBuildingStore],
            ['Menu', 'Menu', TbPizza],
        ],
    },
    {
        title: 'Orders',
        links: [
            ['Operations', 'Operations', TbShoppingCart],
            ['Delivery', 'Delivery', TbMotorbike],
            ['Support', 'Support', TbHeadset],
        ],
    },
    {
        title: 'Billing',
        links: [
            ['Payments', 'Payments', TbCreditCard],
            ['Finance', 'Finance', TbReceipt],
        ],
    },
] as const
const businessGroups = [
    monitoring,
    {
        title: 'Business',
        links: [
            ['Kitchen', 'Kitchen queue', TbPizza],
            ['Access', 'Restaurants', TbBuildingStore],
            ['Finance', 'Finance', TbReceipt],
        ],
    },
] as const

function Brand({ compact = false }) {
    return (
        <div
            className="flex items-center gap-2 text-gray-800"
            aria-label="Yespiz"
        >
            <span className="yp-mark">
                <TbPizza aria-hidden />
            </span>
            {!compact && (
                <span className="font-bold text-[26px] tracking-tight">
                    Yespiz
                </span>
            )}
        </div>
    )
}

export function AuthScreen({ children }: { children: ReactNode }) {
    return (
        <main className="yp-auth">
            <div className="yp-login-layout">
                <section className="yp-login">
                    <img className="yp-wordmark" src="/img/yespiz/yespiz-wordmark.png" alt="Yespiz" />
                    {children}
                </section>
                <div className="yp-login-art" aria-hidden="true">
                    <img src="/img/yespiz/pizza.webp" alt="" />
                </div>
            </div>
        </main>
    )
}

type Props = {
    page: string
    admin: boolean
    catalogOnly?: boolean
    active?: boolean
    email?: string
    busy: boolean
    signOut: () => void
    navigate: (page: string) => void
    children: ReactNode
}

export default function PanelLayout({
    page,
    admin,
    catalogOnly,
    active,
    email,
    busy,
    signOut,
    navigate,
    children,
}: Props) {
    const [collapsed, collapse] = useState(false)
    const [mobile, open] = useState(false)
    const [search, show] = useState(false)
    const [query, filter] = useState('')
    const groups = admin && catalogOnly
        ? [{ title: 'Catalog', links: [['Menu', 'Menu', TbPizza]] as const }]
        : admin ? adminGroups : active ? businessGroups : []
    const links = groups.flatMap((g) => [...g.links])
    const results = links.filter(([, label]) =>
        label.toLowerCase().includes(query.trim().toLowerCase()),
    )
    function close() {
        show(false)
        filter('')
        open(false)
    }
    function go(key: string) {
        close()
        navigate(key)
        if (key === page) window.scrollTo(0, 0)
    }
    useEffect(() => {
        if (!email) return
        function key(e: KeyboardEvent) {
            if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
                e.preventDefault()
                show(true)
            }
        }
        window.addEventListener('keydown', key)
        return () => window.removeEventListener('keydown', key)
    }, [email])
    if (!email) return <AuthScreen>{children}</AuthScreen>
    function nav(compact: boolean) {
        return (
            <nav aria-label="Sections" className="yp-sections px-4" data-compact={compact}>
                {groups.map((g) => (
                    <div key={g.title} className="mb-5">
                        {!compact && (
                            <div className="px-3 py-2 uppercase font-semibold text-gray-500">
                                {g.title}
                            </div>
                        )}
                        {g.links.map(([key, label, Icon]) => (
                            <UiButton
                                data-yp-control=""
                                key={key}
                                type="button"
                                className={
                                    'menu-item menu-item-hoverable h-12 ' +
                                    (compact ? 'justify-center ' : '') +
                                    (page === key ? 'menu-item-active' : '')
                                }
                                aria-current={page === key ? 'page' : undefined}
                                aria-label={label}
                                onPress={() => go(key)}
                            >
                                <Icon
                                    aria-hidden
                                    className="shrink-0 text-[23px]"
                                />
                                {!compact && label}
                            </UiButton>
                        ))}
                    </div>
                ))}
            </nav>
        )
    }
    const action = 'header-action-item header-action-item-hoverable text-[23px]'
    return (
        <div className="yp-shell flex min-h-dvh">
            <aside
                className="side-nav side-nav-light hidden lg:flex"
                style={{ width: collapsed ? 80 : 286, flexGrow: 0 }}
            >
                <div className="flex items-center h-16 px-5">
                    <Brand compact={collapsed} />
                </div>
                <div className="side-nav-content pt-2">{nav(collapsed)}</div>
            </aside>
            <div className="flex-1 min-w-0">
                <Header
                    className="border-b border-gray-200"
                    headerStart={
                        <>
                            <UiButton
                                data-yp-control=""
                                type="button"
                                className={action + ' hidden lg:block'}
                                aria-label="Toggle sidebar"
                                aria-expanded={!collapsed}
                                onPress={() => collapse(!collapsed)}
                            >
                                <TbAlignLeft />
                            </UiButton>
                            <UiButton
                                data-yp-control=""
                                type="button"
                                className={action + ' lg:hidden'}
                                aria-label="Open navigation"
                                onPress={() => open(true)}
                            >
                                <TbMenu2 />
                            </UiButton>
                            {!!links.length && (
                                <UiButton
                                    data-yp-control=""
                                    type="button"
                                    className={action}
                                    aria-label="Search pages"
                                    onPress={() => show(true)}
                                >
                                    <TbSearch />
                                </UiButton>
                            )}
                        </>
                    }
                    headerEnd={
                        <>
                            {admin && !catalogOnly && (
                                <UiButton
                                    data-yp-control=""
                                    type="button"
                                    className={action}
                                    aria-label="Show dispatch alerts"
                                    onPress={() => go('Delivery')}
                                >
                                    <TbBell />
                                </UiButton>
                            )}
                            <UiButton
                                data-yp-control=""
                                type="button"
                                className="flex items-center gap-2 p-1 rounded-full hover:bg-gray-100"
                                aria-label="Account options"
                                onPress={() =>
                                    document
                                        .getElementById('account-options')
                                        ?.togglePopover()
                                }
                            >
                                <Avatar
                                    size="sm"
                                    className="bg-blue-100 text-blue-800"
                                >
                                    <Avatar.Fallback>
                                        {email.charAt(0).toUpperCase()}
                                    </Avatar.Fallback>
                                </Avatar>
                                <TbChevronDown />
                            </UiButton>
                            <div
                                popover="auto"
                                id="account-options"
                                className="fixed top-14 left-auto right-4 m-0 bg-white rounded-xl border border-gray-200 p-3 shadow-lg max-w-[90vw]"
                            >
                                <div className="px-3 py-2 text-gray-900 font-bold">
                                    {admin ? 'Administrator' : 'Business'}
                                    <div className="text-sm break-all font-normal text-gray-500">
                                        {email}
                                    </div>
                                </div>
                                <UiButton
                                    data-yp-control=""
                                    type="button"
                                    isDisabled={busy}
                                    className="menu-item menu-item-hoverable h-10"
                                    onClick={signOut}
                                >
                                    <TbLogout size={20} />
                                    Sign out
                                </UiButton>
                            </div>
                        </>
                    }
                />
                <main className="yp-content">
                    <DecisionProvider>{children}</DecisionProvider>
                </main>
            </div>
            <Drawer.Backdrop
                isOpen={mobile}
                onOpenChange={(open) => {
                    if (!open) close()
                }}
            >
                <Drawer.Content placement="left">
                    <Drawer.Dialog aria-label="Navigation" className="max-w-72">
                        <Drawer.Header>
                            <Brand />
                            <Drawer.CloseTrigger />
                        </Drawer.Header>
                        <Drawer.Body className="p-0">{nav(false)}</Drawer.Body>
                    </Drawer.Dialog>
                </Drawer.Content>
            </Drawer.Backdrop>
            <Modal.Backdrop
                isOpen={search}
                onOpenChange={(open) => {
                    if (!open) close()
                }}
            >
                <Modal.Container>
                    <Modal.Dialog aria-label="Search pages" className="p-6">
                        <Modal.CloseTrigger />
                        <Modal.Heading className="mb-5">
                            Search pages
                        </Modal.Heading>
                        <Input
                            autoFocus
                            placeholder="Search pages"
                            aria-label="Find page"
                            value={query}
                            onChange={(e) => filter(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && results.length)
                                    go(results[0][0])
                            }}
                        />
                        <div className="mt-3 overflow-y-auto max-h-[50dvh]">
                            {results.map(([key, label, Icon]) => (
                                <UiButton
                                    data-yp-control=""
                                    type="button"
                                    key={key}
                                    className="menu-item menu-item-hoverable h-11"
                                    onPress={() => go(key)}
                                >
                                    <Icon size={20} />
                                    {label}
                                </UiButton>
                            ))}
                            {!results.length && <p>No matching pages.</p>}
                        </div>
                    </Modal.Dialog>
                </Modal.Container>
            </Modal.Backdrop>
        </div>
    )
}
