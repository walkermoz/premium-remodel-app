# Workflow-configured CAPTCHA

CAPTCHA is configured on the **Website form submitted** or **Inbound webhook**
trigger in Automation. Each organization's published workflow selects its own
encrypted secret, exact allowed hostnames, verification action and payload token
field. No business inherits another organization's CAPTCHA configuration.

## Configure a business

1. Create a Cloudflare Turnstile widget for that business's actual website and
   intended preview hostnames. Put the public site key in the website's widget.
2. Save the private secret in that organization's **Workflow secrets** settings.
   The workflow stores only the secret ID; the private value stays encrypted.
3. Open the intake workflow, select its form/webhook trigger, and enable
   **Require CAPTCHA for this trigger**. Choose the saved secret, list exact
   hostnames (including `www` if used), and set the expected action/token field.
4. Save and publish. Draft changes do not affect live intake. Publishing rejects
   missing or foreign organization secrets and incomplete CAPTCHA settings.
5. Have the website generate a fresh token using the matching site key/action.
   Send it in the configured JSON field. The integration example includes that
   field when CAPTCHA is enabled.

New businesses use their own workflow's existing secret intake URL and a server
or form handler. Keep the intake URL and optional header/HMAC credentials on the
server; do not put those credentials in browser code. The URL resolves the
organization on the server, so a submitted organization ID cannot select someone
else's workflow or keys. Existing inbound authentication and SMS consent checks
remain required.

The legacy `/api/leads` URL remains compatible with the existing website and its
signed client portal flow. It reads the primary organization's published Website
lead intake trigger instead of a global CAPTCHA policy. New businesses use the
organization-scoped workflow intake integration rather than this legacy URL.

## Enforcement

The trigger's check runs synchronously at admission, **before saving a new lead or
queueing a new inbound workflow event**. It is not an asynchronous action after
lead creation: an invalid submission cannot trigger notifications first.

Siteverify must return success, the configured action and an exact permitted
hostname. If an Origin is provided, it must also match the verified hostname.
Server-side form handlers can omit Origin, but the verified hostname must still
be permitted. Missing/expired tokens, deleted secrets and provider errors fail
closed. Invalid secret-key responses are unavailable-connection errors.

Transient tokens are removed before building saved fields, event payloads and
retry identity. Exact retries of an already accepted submission return the saved
receipt without redeeming the single-use token again; a different payload with
the same inbound idempotency key is rejected. Rejected requests do not enqueue a
workflow run. If several intake triggers define guards, all enabled guards apply;
identical guards share one verification and different checks need different
token fields.

## Upgrade the existing deployment

Apply `202612010001_workflow_intake_captcha.sql` before deploying the code. It adds
a service-role-only import RPC, not a public configuration endpoint.
Confirm encrypted Workflow secrets storage is ready before deploying. The import
uses `WORKFLOW_SECRET_ENCRYPTION_KEY` or the existing supported encryption-key
fallback; protected intake fails closed if storage is unavailable.

When the primary deployment still has `WEBSITE_LEAD_CAPTCHA_ENABLED=true`, the
first workflow/intake access imports its existing `TURNSTILE_SECRET_KEY` into that
organization's vault and attaches an enabled policy to its website trigger.
Hostnames come from the saved business website (apex and `www`). Add any extra
preview hostname in the workflow editor and Cloudflare before testing previews.

The import is atomic and repeatable. It creates a new published version and a new
draft version, preserving historical graphs and any unrelated unpublished edits.
It increments the draft revision so a stale editor cannot overwrite the import.
Existing explicit CAPTCHA settings, including an explicit disabled setting, are
not overwritten. Import failure blocks protected intake instead of accepting
unverified leads. Other organizations never read the deployment secret.

After import, the published trigger is authoritative. The old environment flag
and key are compatibility import inputs, not a per-business enforcement switch.
They can be removed after confirming the saved workflow policy and vault entry.
For rollback, keep the primary company's legacy environment connection active.
The previous server cannot enforce new per-workflow guards on other businesses'
webhook URLs: pause those intakes before rolling back, or fix forward. Do not
remove saved policies or secrets as part of a server rollback.

No website form layout, Google tags, attribution, consent fields, durable lead
capture or background delivery behavior changes in this update.

Tests use mocked provider responses and an isolated PostgreSQL instance for the
import transaction. They never write production records or send real messages.

References: [server validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
and [widget configuration](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/widget-configurations/).
