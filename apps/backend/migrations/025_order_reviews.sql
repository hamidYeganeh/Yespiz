CREATE TABLE order_reviews (
 reference text PRIMARY KEY REFERENCES orders,
 rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5),
 content text NOT NULL CHECK(char_length(content)<=2000),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
