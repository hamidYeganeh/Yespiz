import { lazy, Suspense } from 'react'
const Invite = lazy(() => import('./Invite'))
const Panel = lazy(() => import('./Panel'))
const panel = location.pathname.match(/^\/(admin|business)(?:\/|$)/)?.[1]
import { BrowserRouter } from 'react-router'
import Theme from '@/components/template/Theme'
import Layout from '@/components/layouts'
import { AuthProvider } from '@/auth'
import Views from '@/views'
import appConfig from './configs/app.config'
import './locales'
import './panel.css'

if (import.meta.env.DEV && !panel && appConfig.enableMock) {
    import('./mock')
}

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
    if (import.meta.env.PROD)
        return (
            <main className="yp-panel">
                <header>
                    <strong>
                        yespiz<span>.</span>
                    </strong>
                </header>
                <section className="yp-login">
                    <h1>Sign in</h1>
                    <nav className="yp-bar">
                        <a href="/business">Business</a>
                        <a href="/admin">Administration</a>
                    </nav>
                </section>
            </main>
        )
    return (
        <Theme>
            <BrowserRouter>
                <AuthProvider>
                    <Layout>
                        <Views />
                    </Layout>
                </AuthProvider>
            </BrowserRouter>
        </Theme>
    )
}

export default App
