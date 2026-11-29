# Paperwork actions

`lib/paperwork-actions.ts` is the fixed action registry and display policy for paperwork. `components/paperwork-action-bar.tsx` renders it in registry order, including DOM and keyboard order. Do not hand-code paperwork action rows or reorder them with CSS.

`components/paperwork-document-card.tsx` owns the staff card layout for both default templates and saved documents. Both always include Details & history, including before the first preview. Signers appear as labeled role, actual name, and email on both cards. Default cards use the same recipient defaults as the editing form; saved copies use the stored recipients. A blank name displays Not assigned, never the role name. The MSA has company and customer roles; quote acceptance has only a customer role. Saved copies also show their version, completion date, and permitted management actions. Do not create a separate template-card layout that gains sections only after saving.

Each action has a stable identifier, label, and emphasis. Screens bind an identifier to its existing endpoint, handler, or URL. A screen may choose a business capability, but cannot set a different order. The staff draft order is Edit details, Preview, Sign in person, Send to portal. Portal recipients see Preview followed by Sign document, Complete form, or Review document, according to the configured completion type. Preview dialog headers use Download PDF followed by Close.

The state policies omit editing for shared copies and omit signing/sending for completed or voided copies. History lists offer reference actions. Portal policies omit staff actions and withhold completion controls until the recipient is eligible. After the recipient completes their part, only Preview remains on their card. Downloads remain in document previews and history, rather than current staff cards.

These are presentation policies, not authorization. Existing server handlers continue to enforce organization access, recipient identity, frozen document revisions, company-first signing, consent, and final completion. A preview never submits a signature. Final submission still requires the signer to enter or draw their signature and give consent. No production signatures are submitted by verification.

The existing template configuration remains the document object: document kind, completion type, audience, delivery capabilities, fields, variables, and ordered recipient roles. This change does not create another document store or signing engine.

When adding a paperwork surface, use the shared action renderer and the appropriate policy. Add a registry entry only for a new semantic action. State matrix tests live in `tests/paperwork-actions.spec.ts`; local browser coverage exercises current/default cards, previews, historical copies, portal forms, portal signatures, in-person signatures, and mobile action layout.
