import NotificationsPage from "../page";
// Links from the offline prototype now open the signed-in inbox.
export default NotificationsPage;
export function generateStaticParams(){
 return ["order-cancelled","order-successful","new-services","card-connected","account-setup"].map(notificationId=>({notificationId}));
}
