# Reversible Reserve pilot scope

The owner chose calls 1:1, free posts, and subscriptions to exclusive posts. Other Reserve products remain implemented and stored, but are not offered during this pilot. Physical group testing is deliberately skipped for this scope, not certified or failed.

Release boundary: this change is integrated directly on main with the public-cover visibility adjustment. The separate draft-video and timed-room closure work from the QA branch is not included; the enhanced QA deployment also contains that work. No production API or database activation is implied by merging this reversible switch.

The application flag is `VITE_RESERVE_CALLS_ONLY=true`. It narrows the offer picker to `video-call` in all creator categories, hides other Reserve products and venue/group controls, narrows custom proposals to one-to-one virtual sessions, and adjusts the main marketing/profile descriptions. Creator forms keep price, duration, availability/time zone, conditions, cancellation information, preview and publication. Published new calls use automatic acceptance and require payment for confirmation; custom proposals still require creator acceptance before payment.

This flag defaults false. The default and stored historical booking access are intentionally unchanged. Other Reserve code, catalogue data, routes, integrations and translations remain present. Existing reservations are not cancelled, charged, migrated or deleted by this switch. Financial percentages, cancellation/refund policy, gifts, content and subscription access controls are not modified.

## Database enforcement

`20270101190000_reserve_offer_switch.sql` adds a private `reserve_private.offer_policy` row with `calls_only=false` by default, row-level security and no client grants. The installed category catalogue is copied to a private function before wrapping its result, so the false branch restores that environment's original catalogue without hardcoding another environment's migration history.

When explicitly enabled, triggers reject active non-call offers and insertion of new non-call bookings, including direct requests bypassing the interface. A call must be virtual, private, one participant, online and have a duration. `experience_id='custom'` is the existing custom-proposal sentinel; no table constraint or stored identifier format is changed. Updates to existing bookings remain under the existing rules so history, fulfilment, cancellations and refunds stay available.

The migration was applied **only to Supabase QA** `pcxblbctafwmijfcwgdd`, followed by an explicit QA setting change to true. Vercel's independent QA project `fansreserve-reserve-qa` has the frontend flag true. Its environment target named `production` is that QA project's stable alias; it is not the main Fans Reserve project. No production deployment or production database update was performed.

## Reactivating later

1. Review the intended expanded scope and repeat the skipped group/provider/payment tests in QA.
2. Set the private database policy to false in the intended test environment and set `VITE_RESERVE_CALLS_ONLY=false` in the matching Vercel project, then rebuild that project.
3. Verify existing catalogue, creator forms, fan booking controls, capacity and old booking history together before approving a public release. A coordinated switch matters: hiding controls alone is not authorization, and changing only one layer produces inconsistent offers.

Example SQL for an administrator in the explicitly selected environment:

```sql
update reserve_private.offer_policy set calls_only=false where singleton;
```

No such reactivation has been performed outside rolled-back QA tests. No automatic charge, subscription, reminder, refund or payout is enabled by either flag.

## Validation

`npm run test:reserve-calls-only` tests real helpers and builds the offline app twice, with the switch false and true. On mobile and desktop it checks restoration of the old catalogue/form, simplified call publishing, one saved offer with automatic acceptance, and the three-step proposal form. It uses only local demo identities and blocks external requests.

Separate rolled-back QA SQL tests exercised both flag states and the actual `reserve_request_custom_in_zone` / `reserve_create_booking_in_zone` functions. Published QA browser tests used existing synthetic accounts without creating any bookings or posts. QA typecheck/build, API/config/media preservation, client-bundle secret checks and critical-severity Supabase checks passed. Detailed evidence is in the owner's workspace output `piloto-reserve-1a1-2027-01-01`; these checks do not certify unrelated application flows or all security warnings.
