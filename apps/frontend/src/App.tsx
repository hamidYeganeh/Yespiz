import { lazy, Suspense } from 'react'
import { AuthScreen } from './features/shell/PanelLayout'
import './features/shell/panel.css'

const Invite = lazy(() => import('./features/access/Invite'))
const Panel = lazy(() => import('./features/shell/Panel'))
const panel = location.pathname.match(/^\/(admin|business)(?:\/|$)/)?.[1]

const Preview = import.meta.env.DEV
    ? lazy(() => import('./DevelopmentPreview'))
    : null

function App() {
    if (/^\/admin\/invite\/?$/.test(location.pathname))
        return (
            <Suspense fallback={null}>
                <Invite />
            </Suspense>
        )
    if (panel)
        return (
            <Suspense fallback={<p>Loading…</p>}>
                <Panel admin={panel === 'admin'} />
            </Suspense>
        )
    if (!Preview)
        return (
            <AuthScreen>
                <h1 className="yp-title">Sign in</h1>
                <nav className="yp-bar">
                    <a href="/business">Business</a>
                    <a href="/admin">Administration</a>
                </nav>
            </AuthScreen>
        )
    return (
        <Suspense fallback={null}>
            <Preview />
        </Suspense>
    )
}

export default App
