// Preview builds must never migrate the production database.
const checkOnly = process.argv.includes('--check');
if (process.env.VERCEL_ENV === 'production' || checkOnly) {
  const ride = process.env.YESRIDE_NEON === '1';
  if (ride) {
    await import('../src/neon.ts');
    process.env.MIGRATION_DATABASE_URL = process.env.DATABASE_URL;
  }
  // An explicit 0 enables accounts and the public menu. Keep release:check
  // and existing order-taking installations strict.
  const catalogOnly = !checkOnly && process.env.YESPIZ_CATALOG_ONLY === '1';
  const { missingOrderingConfig } = await import('../src/ordering-config.ts');
  const full = checkOnly || ride || process.env.YESPIZ_CATALOG_ONLY !== '0';
  process.env.MIGRATION_DATABASE_URL ||= process.env.DATABASE_URL_UNPOOLED;
  const required = [
    'DATABASE_URL',
    'MIGRATION_DATABASE_URL',
    'WEB_ORIGINS',
  ];
  if (!catalogOnly) required.push(
    'OTP_SECRET',
    'RESEND_API_KEY',
    'RESEND_FROM',
  );
  if (!catalogOnly && full) required.push('GOOGLE_CLIENT_ID', 'APPLE_SERVICE_ID');
  const missing = required.filter((key) => !process.env[key]?.trim());
  if (process.env.AUTO_INVITE_FIRST_ADMIN === 'true') {
    const origin = process.env.ADMIN_ORIGIN;
    if (
      !origin ||
      !process.env.WEB_ORIGINS?.split(',')
        .map((x) => x.trim())
        .includes(origin)
    )
      missing.push('ADMIN_ORIGIN in WEB_ORIGINS');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.FIRST_ADMIN_EMAIL || ''))
      missing.push('FIRST_ADMIN_EMAIL');
  }
  if (!catalogOnly && full) missing.push(...missingOrderingConfig(true));
  if (missing.length)
    throw Error('Missing production variables: ' + missing.join(', '));
  if (!catalogOnly && (
    (process.env.CRON_SECRET && process.env.CRON_SECRET.trim().length < 16) ||
    process.env.OTP_SECRET.trim().length < 32 ||
    process.env.CRON_SECRET === process.env.OTP_SECRET
  ))
    throw Error('Use distinct random secrets for cron (16+) and OTP (32+)');
  for (const origin of process.env.WEB_ORIGINS.split(',')) {
    const url = new URL(origin.trim());
    if (url.protocol !== 'https:' || url.origin !== origin.trim())
      throw Error(
        'WEB_ORIGINS requires HTTPS origins without a trailing slash',
      );
  }
  if (!catalogOnly && process.env.YESRIDE_DELIVERY_CENTS && !/^[1-9]\d{0,6}$/.test(process.env.YESRIDE_DELIVERY_CENTS))
    throw Error('Delivery fee must be specified in positive euro cents');
  if (checkOnly) console.log('Production variable checks passed');
  else {
    await import('./migrate.mjs');
    const { default: pg } = await import('pg');
    const client = new pg.Client({
      connectionString: process.env.DATABASE_URL,
      connectionTimeoutMillis: 10000,
    });
    await client.connect();
    try {
      const {
        rows: [check],
      } = await client.query(`SELECT
        has_table_privilege('dispatch_worker','INSERT') AND has_table_privilege('dispatch_worker','UPDATE')
        AND has_table_privilege('kitchen_offers','INSERT') AND has_table_privilege('orders','UPDATE')
        AND has_table_privilege('trip_position','DELETE') AND has_table_privilege('stripe_intents','UPDATE')
        AND has_table_privilege('ride_cash','INSERT') AND has_table_privilege('ride_cash','UPDATE')
        AND has_table_privilege('ride_journeys','INSERT') AND has_table_privilege('ride_journeys','DELETE')
        AND has_table_privilege('work_cases','INSERT') AND has_table_privilege('case_history','INSERT')
        AND has_table_privilege('food_checks','INSERT') AND has_table_privilege('content_versions','INSERT')
        AND has_table_privilege('app_satisfaction','INSERT') AND has_table_privilege('accounts','SELECT') AS ready`);
      if (!check.ready)
        throw Error(
          'Missing runtime database grants. Check the application role.',
        );
      const { storeDrafts, publishAppMenu } = await import('./store-drafts.ts');
      const { readFileSync } = await import('node:fs');
      const drafts = JSON.parse(
        readFileSync(new URL('./menu-drafts.json', import.meta.url), 'utf8'),
      );
      await client.query('BEGIN');
      try {
        console.log('Unpublished products:', await storeDrafts(client, drafts));
        if (!catalogOnly && !full) {
          const missing = missingOrderingConfig();
          if (missing.length && (await client.query(`
            SELECT FROM (SELECT DISTINCT ON (city_id) items FROM catalog_releases
              ORDER BY city_id,revision DESC) live WHERE jsonb_array_length(items)>0 LIMIT 1`)).rowCount)
            throw Error('Live ordering needs ' + missing.join(', '));
          const revision = await publishAppMenu(client, 'cb30d861-0137-479d-9219-78c31f2d3db5', drafts);
          console.log('Vienna app menu revision', revision);
        }
        const release = process.env.YESPIZ_VIENNA_RELEASE_SHA;
        if (catalogOnly && release && /^[a-f0-9]{40}$/.test(release) &&
            release === process.env.VERCEL_GIT_COMMIT_SHA) {
          const { initializeVienna } = await import('./vienna.mjs');
          await initializeVienna(client);
        }
        if (catalogOnly) {
          const { rows } = await client.query(`
            SELECT d.kind, count(*)::int AS matching
            FROM city_catalog_drafts d JOIN markets m ON m.id=d.city_id
            JOIN jsonb_to_recordset($1::jsonb) AS a(id text,ordinal integer,kind text,source jsonb,rules jsonb)
              ON (d.id,d.ordinal,d.kind,d.source,d.rules)=(a.id,a.ordinal,a.kind,a.source,a.rules)
            WHERE m.kind='cities' AND m.data->>'name'='Wien'
            GROUP BY d.kind ORDER BY d.kind`, [JSON.stringify(drafts)]);
          console.log('Vienna matching application drafts:', JSON.stringify(rows));
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    } finally {
      await client.end();
    }
    // Opt in for one reviewed release. A redeploy cannot replace a live invitation.
    const inviteRelease = process.env.YESPIZ_ADMIN_INVITE_RELEASE_SHA;
    if (catalogOnly && inviteRelease && /^[a-f0-9]{40}$/.test(inviteRelease) &&
        inviteRelease === process.env.VERCEL_GIT_COMMIT_SHA) {
      if (!process.env.FIRST_ADMIN_EMAIL || !process.env.RESEND_API_KEY ||
          !process.env.RESEND_FROM || (process.env.OTP_SECRET?.length ?? 0) < 32 ||
          !process.env.WEB_ORIGINS.split(',').map(o => o.trim()).includes(process.env.ADMIN_ORIGIN))
        throw Error('Administrator email configuration incomplete');
      await import('./invite-admin.mjs');
    }
  }
}
