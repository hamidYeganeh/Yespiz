import { PageTransition } from "../../features/shared-ui/page-transition";
import { Header, NotificationList } from "../../features/notifications/notifications";

export default function NotificationsPage() {
  return <PageTransition effect="slide" pageKey="notifications">
    <main className="notifications-page min-h-dvh bg-surface px-(--page-gutter) py-4">
      <Header />
      <NotificationList />
    </main>
  </PageTransition>;
}
