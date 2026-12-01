# Website lead CAPTCHA

The initial deployment described below is superseded by
[workflow-configured CAPTCHA](./workflow-intake-captcha.md). The environment
variables now serve only to import the existing primary company's connection;
each published intake trigger controls its own organization's enforcement.

`POST /api/leads` verifies `turnstile_token` with Cloudflare Siteverify before any
new unsigned lead is captured when `WEBSITE_LEAD_CAPTCHA_ENABLED=true`.

Set `TURNSTILE_SECRET_KEY` only in the backend environment. There is no public
secret or client-side-only enforcement. Enabled intake fails closed on missing
keys, bad tokens, failed HTTP responses, invalid proof hostname/action, network
errors and the five-second verification timeout. Public dummy secrets are rejected
when `VERCEL_ENV=production`. No token or secret is logged or stored.

Successful proofs must match the exact submitting Origin hostname and the
`lead_form` action. Origin validation alone is not bot protection. No dashboard
Origin, preview Origin, query flag, or client-supplied field bypasses CAPTCHA.
Only server-validated signed client portal requests retain their existing flow.
Exact duplicate submission receipts remain retryable without redeeming the
original token again: they perform no new writes or follow-up deliveries.

The parser excludes the transient proof from saved extra fields and submission
identity. A fresh proof on retry therefore does not conflict with the same lead
ID. Existing durable capture, background delivery, and consent handling remain.

## Rollout (requires linked website PR)

1. Create a **Managed** widget in Cloudflare with the real website hostnames and
   intended exact preview hostnames allowed. Keep localhost off production keys.
2. Deploy this backend PR with `WEBSITE_LEAD_CAPTCHA_ENABLED=false` and add the
   matching `TURNSTILE_SECRET_KEY` in ServiceBuddy's Vercel settings.
3. Configure the website's public `VITE_TURNSTILE_SITE_KEY`, rebuild and deploy its
   PR. This produces `turnstile_token` on every new submission.
4. Set this backend's `WEBSITE_LEAD_CAPTCHA_ENABLED=true` and redeploy. Only now
   is enforcement active. Old cached website tabs need a reload.
5. With authorization, check a real lead and a missing/invalid-token rejection.
   Do not deploy merely to review these PRs. For rollback, disable backend
   enforcement and redeploy before reverting the frontend.

Run `tests/website-lead-captcha.spec.ts` for provider success/failure, production
test-key rejection, payload isolation and timeout behavior. These tests mock the
provider and do not create leads or call production services. Cloudflare's dummy
secret intentionally does not satisfy our real hostname/action binding; use
mocked realistic proof fixtures rather than weakening those checks for previews.

[Cloudflare server validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
and [test key documentation](https://developers.cloudflare.com/turnstile/troubleshooting/testing/).
