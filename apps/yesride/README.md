# YesRide

The web app uses Next.js. The Android and iOS apps bundle a local static build via Capacitor with the ID `com.yespiz.yesride`. See [the installation and testing guide](../../docs/yespiz/PHASE-4.fa.md).

Set `NEXT_PUBLIC_YESPIZ_API_URL` to your HTTPS API including `/api/v1` in the build environment. Run `npm run android:sync` or `npm run ios:sync` here after client or endpoint changes. The native output lives in `.next-native`. Android USB debugging also supports `http://localhost:7030/api/v1` with `adb reverse tcp:7030 tcp:7030`. Use a separate environment for the web build so its default same-origin proxy stays intact.

[Courier workflows, QA and deployment settings (Persian)](../../docs/yespiz/YESRIDE.fa.md)

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

Courier sessions stay in memory. Location sharing is foreground only and started by the courier. If QR scanning is unavailable, use the handoff PIN.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
