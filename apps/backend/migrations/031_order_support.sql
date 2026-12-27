ALTER TABLE orders ADD UNIQUE(reference,user_id);
ALTER TABLE support_threads DROP CONSTRAINT support_threads_customer_key,
 ADD COLUMN reference text,
 ADD FOREIGN KEY (reference,customer) REFERENCES orders(reference,user_id);
CREATE UNIQUE INDEX support_conversation ON support_threads(customer,coalesce(reference,''));
ALTER TABLE account_notices ADD COLUMN support_reference text,
 ADD FOREIGN KEY (support_reference,user_id) REFERENCES orders(reference,user_id);
