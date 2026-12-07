# Owner checklist (what only the owner can provide)

Tick these before showing the business to a buyer. I (the developer assistant) can draft documents but cannot decide ownership or give legal advice: have a Fiji lawyer review the legal items.

## 1. Who owns what

- [ ] **Owner of the code and brand:** Street Level Digital Engagement Pte Ltd. The product is developed by **Digital Bure, the development division of Street Level Digital Engagement Pte Ltd.** A division is not a separate legal entity, so contracts, the domain, accounts and any sale are in the company's name. Confirm this is right, and if Digital Bure is (or will be) its own company, say so here and move the assets to it.
- [ ] The name **Frilensa**, the logo and the domain **frilensa.com** are registered to that company. Consider a trade mark search and filing.
- [ ] Written confirmation that every person who wrote code, design, copy or images for Frilensa (employees, contractors, freelancers) has assigned their rights to the company. Keep signed copies.
- [ ] Any code, templates or images from outside (stock images, templates, AI Studio starter code) have a licence that allows commercial use and transfer. Keep the receipts.
- [ ] The GitHub repository (`digitalbure/frilensa`) is owned by the company's organisation, with at least two admins.

## 2. Accounts under the company, not a personal login

- [ ] Google Cloud, Firebase, Secret Manager, Cloud Scheduler
- [ ] Domain registrar and DNS
- [ ] Email provider (Resend/SendGrid), PayPal, Anthropic, Google AI, Cloudflare, Facebook Page
- [ ] Company email addresses for admin and support, so a buyer is not given a personal inbox
- [ ] A password manager entry for each, shared with a second trusted person

## 3. Legal documents

- [ ] Terms of service and privacy policy for users, covering what is stored, AI use, payments, deletion and export. Fiji and any country with users.
- [ ] Data handling statement: what personal data is held, where (Google Cloud region), who can access it, how long it is kept, how deletion works (see ARCHITECTURE.md).
- [ ] Customer agreements for Concierge Mode and any partner or reseller deals.
- [ ] Supplier terms accepted for each service in THIRD_PARTY_SERVICES.md (note anything that cannot be transferred).
- [ ] Marketplace and directory terms (who is responsible for listings and rentals).
- [ ] Check what Fiji data and tax rules apply to storing customers' financial records.

## 4. Business records a buyer will ask for

- [ ] Revenue and costs by month (cloud, AI, email, domains), and the plan's profit per customer
- [ ] Users: signed up, active, paying, churned (Admin → Analytics)
- [ ] Any liabilities, refunds, disputes or complaints
- [ ] Insurance, if any
- [ ] Who runs the platform day to day and what would need handing over (RUNBOOK.md)

## 5. Technical clean-up already done or to do

- [x] Personal email removed from demo data in the app source
- [ ] Rotate every secret and remove personal accounts from services before the hand-over
- [ ] Run `npm audit` and update flagged packages; regenerate LICENSES.md
- [ ] Practise one restore into a scratch project
