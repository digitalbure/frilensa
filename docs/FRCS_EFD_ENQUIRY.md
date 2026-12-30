# Email to FRCS about fiscal invoices (VMS)

Draft for the owner to review and send. Fill in the square brackets. Send the compliance questions to `efdenquiry@frcs.org.fj` and the software questions to `efdcompliance@frcs.org.fj` (FRCS's own FAQ gives these two addresses for compliance and for POS and SDC developer accreditation), or send one email to both. Keep FRCS's answers in `docs/DUE_DILIGENCE/` for a buyer. This is not legal advice.

---

**To:** efdenquiry@frcs.org.fj; efdcompliance@frcs.org.fj
**Subject:** Does the EFD / VMS requirement apply to invoices from cloud invoicing software? Developer accreditation enquiry

Dear VMS team,

I am writing for [Street Level Digital Engagement Pte Ltd, TIN ____], the developer of Frilensa (frilensa.com), an invoicing and bookkeeping web application for freelancers and small businesses in Fiji. Users create quotes, invoices, receipts and credit notes, calculate VAT, and prepare VAT return figures. Frilensa does not take card payments for its users' sales and has no point-of-sale or till.

I have read the VMS Frequently Asked Questions on your website. I would be grateful for your guidance on the following.

**A. Who is covered**
1. The FAQ lists groups of businesses under Regulation 28 (including accounting firms, law firms, architecture and engineering, construction, real estate agents and others). Does the requirement to issue fiscal invoices apply to a sole trader or freelancer in one of those industries who sends invoices for services, with no point-of-sale?
2. Is there a minimum annual turnover or VAT-registration condition for a business to fall under the requirement? We understand the VAT registration threshold is FJ$100,000. Please confirm.
3. Where can we find the current gazetted list of groups, the compliance dates for each, and any extensions? Is it correct that VMS version 2 stops and compliance is due on 31 December 2026 for businesses in the later groups?

**B. Invoicing software**
4. Are invoices issued from a cloud-based invoicing application (not a POS) required to be fiscal invoices for businesses in the listed groups?
5. May a business use a separate FRCS-accredited service to sign its invoices (for example through a Virtual SDC with its own digital certificate) while the invoice itself is created in another application? What would you expect that application to store or print (fiscal number, QR code, verification link)?
6. How should credit notes, cancelled invoices and refunds be handled?

**C. Developer accreditation**
7. What is the process, cost and typical timeline for a software developer to be accredited, and how do we register for the accreditation sandbox and receive the technical specification?
8. Does accreditation apply to a web application that sends invoice data to an SDC service, as opposed to a POS device?

**D. Checking receipts our users receive from suppliers**
Many of our users are small businesses that claim input VAT on purchases. Receipts from VMS-connected shops carry a QR code that opens the verification page at vms.frcs.org.fj ("Invoice is verified"). We would like to help users check a supplier's receipt and keep the proof with the expense, and we want to do it in a way FRCS is comfortable with.
9. Is the QR verification link intended for use by the public and by software? We understand its content to be the fiscal proof fields (the SDC and requester identifiers, the two counters, the total amount, the SDC time and the signature) and that the seller's TIN, name, address and the invoice items are shown only on the verification page. Please correct us if that is wrong.
10. May a business's software read those proof fields from the QR on the user's own device, for example to flag the same fiscal invoice being entered twice and to compare the total and date with what the user typed? We would not alter or resend anything.
11. Is there an official, documented way for accredited or registered software to look up an invoice from its verification link or its fiscal number (an API, with terms of use and rate limits), so that we can show the seller's TIN and the VAT on the invoice? If not, please tell us whether you would prefer that we do not fetch the verification page automatically, in which case we will only store the link for the user to open.
12. Is there a public certificate or documented method for checking the signature in the QR, so that software can tell a genuine fiscal invoice from a made-up one?
13. Is the seller's TIN on the verification page public information that a buyer's software may store with the expense?

**E. Confirming the basics**
14. Please confirm the current standard VAT rate in Fiji and the effective date of any change.

Until we hear from you, we are telling Frilensa users in the listed industries to check with FRCS or their accountant, and that invoices created in Frilensa are not fiscal invoices.

Thank you for your help.

Kind regards,
[Name]
[Position], [Street Level Digital Engagement Pte Ltd]
[Phone] · [Email]
