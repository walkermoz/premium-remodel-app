# Gmail signatures in plain emails

New Gmail authorizations request `gmail.send` and `gmail.settings.basic`. Existing
send-only connections remain valid for branded emails. A plain email preview or
send with a connection lacking signature permission shows a reconnect message
before claiming a delivery or sending anything.

The selected sender's `users.settings.sendAs.get` signature is read fresh for
each preview/send. HTML is sanitized with explicit tags, attributes, URL schemes
and CSS properties. Plain-style messages with a signature use a text/HTML MIME
alternative to retain the Gmail formatting, with no branded header or company
logo attachment. Senders without a signature keep genuine text/plain delivery.

The exact sanitized HTML and text signature are captured on the delivery when
claimed. Historical previews use that snapshot, including an empty signature for
legacy deliveries, rather than fetching the sender's current signature. The
approved message keeps its complete closing and printed name, even when that
name also appears in the Gmail signature. Preview and delivery use the same body.

Disconnecting a Marketing sender does not revoke its Google grant while a
connected Google Calendar uses the same Google account. This avoids breaking
calendar syncing when reconnecting email to approve the new signature scope.

Google Mail keeps its registered canonical callback URI. OAuth state records the
explicitly allowed browser origin, and the canonical callback relays the code and
state back to that origin before reading/deleting the host-only OAuth cookie or
requiring the workspace session. The original state/profile/organization and
PKCE checks still happen there. Only exact configured app origins are eligible;
the callback path is fixed and arbitrary query parameters are discarded. Success
and error pages stay on that browser origin, avoiding a second workspace login.
