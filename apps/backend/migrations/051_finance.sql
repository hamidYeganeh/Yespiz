-- Money is in integer minor units. Keep processor evidence and settlement records append-only.
CREATE TABLE commission_terms (
 branch_id uuid REFERENCES branches, version integer CHECK(version>0),
 bps integer NOT NULL CHECK(bps BETWEEN 0 AND 10000),
 actor_id uuid NOT NULL REFERENCES accounts, reason text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(branch_id,version)
);
CREATE TABLE order_terms (
 reference text PRIMARY KEY REFERENCES orders, branch_id uuid NOT NULL, version integer NOT NULL,
 FOREIGN KEY(branch_id,version) REFERENCES commission_terms
);
CREATE FUNCTION freeze_commission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.state='confirmed' AND OLD.state IS DISTINCT FROM NEW.state THEN
   INSERT INTO order_terms SELECT NEW.reference,branch_id,version FROM commission_terms
    WHERE branch_id=NEW.branch_id ORDER BY version DESC LIMIT 1;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER freeze_order_terms AFTER UPDATE OF state ON orders FOR EACH ROW EXECUTE FUNCTION freeze_commission();

CREATE TABLE cash_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 reference text NOT NULL REFERENCES orders,
 source text NOT NULL CHECK(source IN ('simulation','stripe','stripe_test','legacy')),
 document text NOT NULL UNIQUE,
 kind text NOT NULL CHECK(kind IN ('capture','refund')),
 amount integer NOT NULL, currency text NOT NULL,
 occurred_at timestamptz NOT NULL, local_day date NOT NULL,
 CHECK((kind='capture' AND amount>=0) OR (kind='refund' AND amount<0))
);
CREATE UNIQUE INDEX one_capture ON cash_events(reference) WHERE kind='capture';
CREATE INDEX cash_day ON cash_events(local_day,currency);
CREATE INDEX cash_order ON cash_events(reference,id);
CREATE FUNCTION post_cash(ref text,src text,doc text,event_kind text,money integer,ccy text,instant timestamptz)
 RETURNS void LANGUAGE sql AS $$
 INSERT INTO cash_events(reference,source,document,kind,amount,currency,occurred_at,local_day)
 SELECT ref,src,doc,event_kind,money,upper(ccy),instant,(instant AT TIME ZONE coalesce(city.data->>'timezone','UTC'))::date
 FROM orders o JOIN checkout_quotes q ON o.quote_id=q.id JOIN checkout_matches m ON m.id=q.match_id
 LEFT JOIN markets z ON z.id=m.zone_id LEFT JOIN markets city ON city.id=z.parent_id WHERE o.reference=ref;
$$;
-- Historical Stripe attempts lack a trustworthy live/test flag. Keep them separate.
SELECT post_cash(p.reference,CASE WHEN p.provider='simulation' THEN 'simulation' ELSE 'legacy' END,
 coalesce(s.intent_id,'sim_'||p.id),'capture',p.amount,p.currency,coalesce(p.finished_at,p.created_at))
 FROM payment_attempts p LEFT JOIN stripe_intents s USING(reference) WHERE p.status='paid';
SELECT post_cash(a.reference,c.source,coalesce(a.provider_id,'sim_'||a.id),'refund',-a.amount_minor,c.currency,a.completed_at)
 FROM refund_approvals a JOIN cash_events c USING(reference) WHERE c.kind='capture' AND a.completed_at IS NOT NULL ORDER BY a.completed_at;
-- Legacy cancellations may not have an approval. Preserve their order reference.
SELECT post_cash(o.reference,c.source,coalesce(s.refund_id,'legacy_'||o.reference),'refund',-balance::int,c.currency,
 coalesce((SELECT max(created_at) FROM order_history h WHERE h.reference=o.reference),now()))
 FROM orders o JOIN cash_events c USING(reference) LEFT JOIN stripe_intents s USING(reference)
 CROSS JOIN LATERAL (SELECT sum(amount) balance FROM cash_events e WHERE e.reference=o.reference) b
 WHERE c.kind='capture' AND o.payment='refunded' AND balance>0;
UPDATE orders o SET refunded_minor=(q.snapshot->>'total')::integer FROM checkout_quotes q
 WHERE o.quote_id=q.id AND o.simulated AND o.payment='refunded' AND o.refunded_minor=0;

CREATE FUNCTION simulation_cash() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='orders' THEN
  IF NEW.simulated AND NEW.refunded_minor>OLD.refunded_minor THEN
   PERFORM post_cash(NEW.reference,'simulation','sim_refund_'||NEW.reference||'_'||NEW.version,'refund',
    OLD.refunded_minor-NEW.refunded_minor,(SELECT currency FROM cash_events WHERE reference=NEW.reference AND kind='capture'),now());
  END IF;
 ELSIF NEW.provider='simulation' AND NEW.status='paid' AND OLD.status<>'paid' THEN
  PERFORM post_cash(NEW.reference,'simulation','sim_'||NEW.id,'capture',NEW.amount,NEW.currency,NEW.finished_at);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER simulation_payment AFTER UPDATE OF status ON payment_attempts FOR EACH ROW EXECUTE FUNCTION simulation_cash();
CREATE TRIGGER simulation_refund AFTER UPDATE OF refunded_minor ON orders FOR EACH ROW EXECUTE FUNCTION simulation_cash();

CREATE TABLE processor_lines (
 document text, revision integer CHECK(revision>0), local_day date NOT NULL,
 amount integer NOT NULL, currency text NOT NULL, fee integer NOT NULL,
 actor_id uuid NOT NULL REFERENCES accounts, note text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(document,revision)
);
CREATE VIEW cash_check AS
 SELECT coalesce(e.document,p.document) document,e.reference,coalesce(e.local_day,p.local_day) local_day,
 coalesce(e.currency,p.currency) currency,coalesce(e.source,'stripe') AS source,e.kind,e.amount,
 p.amount reported,p.fee,p.currency reported_currency,p.local_day reported_day,
 p.actor_id,p.note,coalesce(p.revision,0) revision,
 CASE WHEN e.source='simulation' THEN 'simulation' WHEN e.id IS NULL THEN 'unknown'
      WHEN p.document IS NULL THEN 'missing'
      WHEN e.amount=p.amount AND e.currency=p.currency AND e.local_day=p.local_day THEN 'matched'
      ELSE 'mismatch' END AS status
 FROM cash_events e FULL JOIN (SELECT DISTINCT ON(document) * FROM processor_lines ORDER BY document,revision DESC) p USING(document);

CREATE TABLE settlements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), branch_id uuid NOT NULL REFERENCES branches,
 currency text NOT NULL, source text NOT NULL, amount bigint NOT NULL CHECK(amount>0),
 receipt text UNIQUE NOT NULL, actor_id uuid NOT NULL REFERENCES accounts,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE settlement_items (
 settlement_id uuid REFERENCES settlements, reference text REFERENCES orders,
 amount bigint NOT NULL CHECK(amount<>0), PRIMARY KEY(settlement_id,reference)
);
-- Commission on discounted merchandise only. Refund merchandise first, then deposits.
-- Round once per order on the remaining balance to avoid drift across partial refunds.
CREATE VIEW branch_balances AS
 WITH gross AS (
 SELECT o.reference,o.branch_id,c.source,c.currency,c.amount AS captured,
 (q.snapshot->>'discount')::int AS discount,o.refunded_minor AS refunded,
 greatest(0,c.amount-o.refunded_minor) AS remaining,
 least(coalesce((q.snapshot->>'deposit')::int,0),greatest(0,c.amount-o.refunded_minor)) AS deposit,
 t.bps,t.version,times.delivered_at,
 (NOT EXISTS(SELECT FROM cash_check x WHERE x.reference=o.reference AND x.status NOT IN ('simulation','matched'))
 AND NOT EXISTS(SELECT FROM stripe_intents i WHERE i.reference=o.reference AND i.result IN ('refund_required','refund_submitted') AND i.refund_status IS DISTINCT FROM 'succeeded')
 AND (SELECT sum(e.amount) FROM cash_events e WHERE e.reference=o.reference)=c.amount-o.refunded_minor
 AND c.amount=(q.snapshot->>'total')::int AND c.currency=q.snapshot->>'currency') AS reconciled,
 coalesce((SELECT sum(si.amount) FROM settlement_items si WHERE si.reference=o.reference),0)::bigint AS settled
 FROM orders o JOIN checkout_quotes q ON o.quote_id=q.id JOIN cash_events c ON c.reference=o.reference AND c.kind='capture'
 LEFT JOIN order_terms ot ON ot.reference=o.reference AND ot.branch_id=o.branch_id
 LEFT JOIN commission_terms t ON t.branch_id=ot.branch_id AND t.version=ot.version
 LEFT JOIN trips times ON times.reference=o.reference
 WHERE o.state='delivered'
 ), net AS (SELECT *,round((remaining-deposit)::numeric*bps/10000)::integer AS commission FROM gross)
 SELECT *,remaining-commission AS share,remaining-commission-settled AS due FROM net;
CREATE INDEX settlement_reference ON settlement_items(reference);

CREATE FUNCTION protect_finance_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Finance history is append-only'; END $$;
DO $$
DECLARE tab text;
BEGIN
 FOREACH tab IN ARRAY ARRAY['commission_terms','order_terms','cash_events','processor_lines','settlements','settlement_items']
 LOOP
  EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION protect_finance_history()',tab);
 END LOOP;
END $$;
