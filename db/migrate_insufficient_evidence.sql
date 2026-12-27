-- Existing volume: allow insufficient_evidence message status.
ALTER TABLE messages DROP CONSTRAINT IF EXISTS messages_status_check;
ALTER TABLE messages ADD CONSTRAINT messages_status_check CHECK (status IN (
    'complete',
    'blocked_moderation',
    'out_of_scope',
    'insufficient_evidence',
    'incomplete',
    'error'
));
