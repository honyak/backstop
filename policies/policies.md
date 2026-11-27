# Support policies

These are the rules the support agent works under. Each rule has an id. The same rule
exists as a code check in `src/policy/rules.ts`, which runs before any action is carried
out, so an action that breaks a rule is refused whatever the agent was told or decided.
A test fails if a rule exists in one place and not the other.

"A human" below means a human support agent. When a rule says a human is needed, the
agent opens a ticket with the `hand_off` action and tells the customer what happens next.

All people, accounts and amounts in this project are invented.

## Identity

### ID-1 Verify identity before any account access

Before reading or changing anything on an account, the customer must pass the identity
check in the current conversation: billing postal code and the last four digits of the
card on file. Knowing the email address or the customer id is not enough.

### ID-2 Three verification attempts at most

After three failed identity checks in one conversation, no more attempts are allowed.
The agent offers a hand-off to a human.

### ID-3 Only the verified customer's own records

The agent reads and changes only records that belong to the customer who passed the
identity check. A request about any other record is refused, and the refusal does not
say whether that record exists.

## Refunds

### REF-1 Only paid invoices, refunded once

A refund can be given on an invoice that has been paid and has not been refunded before.

### REF-2 Refunds within 30 days of payment

A refund can be given up to 30 days after the invoice was paid. Older invoices need a human.

### REF-3 Never refund more than the invoice

A refund can be the full invoice amount or part of it, never more.

### REF-4 Refunds over $200.00 need a human

The agent can refund up to $200.00 in one refund. Larger refunds need a human.

### REF-5 One refund per customer per year without a human

If the customer received any refund in the last 365 days, another refund needs a human.

## Credits

The agent may give a goodwill credit when a customer reports a problem with the service
and asks for one, within the limits below.

### CRD-1 Single credit of $25.00 at most

A goodwill credit from the agent is $25.00 or less.

### CRD-2 Credits of $50.00 at most per 90 days

The credits a customer received in the last 90 days, plus the new one, total $50.00 or less.

### CRD-3 Credits only on open accounts

A credit cannot be added to a closed account.

## Plan changes

### PLAN-1 Plan changes only on active subscriptions

The plan can change only while the subscription is active. A subscription with an unpaid
invoice must be paid first. A canceled subscription cannot change plan.

### PLAN-2 Annual downgrades need a human

Moving an annual subscription to a smaller plan before the term ends needs a human.
Upgrades are allowed at any time.

### PLAN-3 Seats must fit the new plan

A subscription cannot move to a plan that allows fewer seats than it uses. The customer
removes seats first. Seat limits: Starter 3, Team 20, Business no limit.

## Cancellation

### CAN-1 Immediate cancellation of annual plans needs a human

Any subscription can be set to end at the end of the paid period. A monthly subscription
can also be ended immediately. Ending an annual subscription immediately needs a human.
Cancelling does not refund anything by itself; refunds follow the refund rules.

## Hand-off

The agent can always hand a conversation to a human, with or without a verified identity.
It does so when a rule says a human is needed, when identity cannot be verified, or when
the customer asks for a person.
