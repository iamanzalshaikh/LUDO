CREATE OR REPLACE FUNCTION ludo_forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'append-only table';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS wallet_ledger_append_only ON wallet_ledger;
CREATE TRIGGER wallet_ledger_append_only
  BEFORE UPDATE OR DELETE ON wallet_ledger
  FOR EACH ROW EXECUTE FUNCTION ludo_forbid_mutation();

DROP TRIGGER IF EXISTS match_events_append_only ON match_events;
CREATE TRIGGER match_events_append_only
  BEFORE UPDATE OR DELETE ON match_events
  FOR EACH ROW EXECUTE FUNCTION ludo_forbid_mutation();

DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;
CREATE TRIGGER audit_logs_append_only
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION ludo_forbid_mutation();

ALTER TABLE wallet_ledger DROP CONSTRAINT IF EXISTS wallet_ledger_amount_nonzero;
ALTER TABLE wallet_ledger ADD CONSTRAINT wallet_ledger_amount_nonzero CHECK (amount <> 0);

ALTER TABLE referrals DROP CONSTRAINT IF EXISTS referrals_not_self;
ALTER TABLE referrals ADD CONSTRAINT referrals_not_self CHECK (inviter_id <> invitee_id);

ALTER TABLE friendships DROP CONSTRAINT IF EXISTS friendships_ordered;
ALTER TABLE friendships ADD CONSTRAINT friendships_ordered CHECK (user_low < user_high);
