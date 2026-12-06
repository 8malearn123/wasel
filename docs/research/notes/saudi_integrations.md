# Saudi integration ecosystem for a multi-tenant phone-shop POS and e-commerce SaaS (PIXA), as of December 2026

_Compiled 2026-12-06 from five parallel research passes plus coordinator spot-checks (Moyasar, Nearpay, ZATCA, identity). The five passes covered: online payments; in-store cards and BNPL; messaging; shipping and addresses; and accounting, Salla/Zid and e-invoicing._

_Confidence tags inside sections:_
- _[fetched]/[F]: page read directly._
- _[snippet]/[S]: search-result summary only (lower confidence)._
- _[index]: provider docs index (llms.txt)._
- _[title]: only a title or link was seen._
- _[3P]/[3rd-party]: not a primary source._
- _[stale]: before 2024._

_The session's shared web-search limit (200 searches per turn across all agents) ran out mid-research, so several providers are covered only partly. Each Gaps list says what is missing._

## Online payment gateways in KSA (Moyasar, HyperPay, Tap, PayTabs, Checkout.com, Geidea, Amazon Payment Services)

### Takeaway
Tap is the only KSA gateway found with a documented platform model: marketplace keys, sub-businesses created through its Businesses API and checked by Tap (KYC), and a `destinations` object that splits each charge. Access depends on Tap's eligibility review. PayTabs "split payouts" and HyperPay "HyperSplit" work differently: the platform's own account collects the money and then pays it out. Moyasar documents no sub-merchant or connected-account API at all. Moyasar does fit PIXA's own billing for subscriptions and extra branches: it can save mada, Visa, Mastercard, Amex and UnionPay cards as tokens, charges a saved card without 3DS by default, and has webhooks and test/live keys. But it has no documented subscription scheduler, so PIXA must run the billing loop itself. For shop storefronts, the lowest-risk design is for each shop to have its own merchant account (the shop's own keys), with Tap Marketplace as the platform alternative. Stripe does not serve Saudi-registered businesses. Moyasar publishes no price list (rates are quoted by its sales team) and describes itself as SAMA-supervised with a Major EMI licence. Other providers' fees, SAMA caps on mada e-commerce fees, how SAMA treats "payment facilitators", and the exact onboarding document lists were not verified in this pass.

### Cited Findings
Legend: "seen 2026-12-06" = page fetched and read on that date. "(snippet)" = known only from a search-result summary, not read in full; treat these as lower confidence.

#### Moyasar (covered in most depth; PIXA's planned billing provider)
- Payment methods in the docs index (seen 2026-12-06): card payments, Apple Pay (web + iOS), Samsung Pay (web + Android), STC Pay (the docs still call it "STC Pay"), Google Pay (one "Google Pay Web" page only) and SADAD Bill. — [Source](https://docs.moyasar.com/llms.txt)
- Card networks that can be tokenized (saved): Mada, Visa, Mastercard, Amex, UnionPay. — [Source](https://docs.moyasar.com/docs/guides/tokenization/overview.md)
- Tabby/Tamara: the docs index has no page for either, so the docs show no embedded BNPL inside Moyasar. — [Source](https://docs.moyasar.com/llms.txt)
- Three ways to tokenize a card:
  - `source.save_card: true` on any payment, which charges and saves in one step (the recommended way).
  - `POST /v1/tokens` (default flow), which saves the card without charging; a 1 SAR authorization is voided automatically.
  - `POST /v1/tokens` with `save_only: true`, where the backend then starts a 3DS payment for the real amount.
  — [Source](https://docs.moyasar.com/docs/guides/tokenization/overview.md)
- The Create Token API is described as tokenizing "a Mada or credit card" from the frontend using the publishable key. — [Source](https://docs.moyasar.com/llms.txt)
- Token statuses: `initiated` (the cardholder hasn't finished verification), `active` (can be used for recurring charges), `inactive` (verification failed or the card expired), `expired`. — [Source](https://docs.moyasar.com/docs/guides/tokenization/overview.md)
- Charging a token: `POST /v1/payments` with `source.type: "token"` and `source.token: "token_..."`. Optional fields:
  - `source.3ds`: default `false`; "Set to `true` to force a 3DS challenge".
  - `source.manual`: default `false`; turns on manual capture.
  - `source.cvc`: "Some issuers require it for recurring charges".
  — [Source](https://docs.moyasar.com/docs/guides/tokenization/tokenized-cards.md)
- Rules for charging a token:
  - "Only `active` tokens can be used for payments."
  - "By default, 3DS is not triggered for token payments."
  - Tokens created with `save_only` "always trigger 3DS".
  - Tokens are invalidated automatically when the underlying card expires.
  - `DELETE /v1/tokens/:id` returns 204; `GET /v1/tokens/:id` returns brand, last 4 digits and expiry.
  — [Source](https://docs.moyasar.com/docs/guides/tokenization/tokenized-cards.md)
- The "charge with a token" guide documents no scheduler, no subscription object and no mada-specific rule for merchant-initiated charges; recurring billing means the merchant charges the stored token itself. No endpoint to list all saved cards for a customer is shown. — [Source](https://docs.moyasar.com/docs/guides/tokenization/tokenized-cards.md)
- Subscriptions exist only at the plugin level: a WooCommerce "Subscriptions" page covers recurring billing setup and renewals. — [Source](https://docs.moyasar.com/llms.txt)
- Invoices can be created from the dashboard or the API, and the dashboard can SMS an invoice (a payment link) to a Saudi mobile number. — [Source](https://docs.moyasar.com/llms.txt)
- Payment intents "let your backend approve a charge before the card is collected". Authorization, capture, void and refund are documented. — [Source](https://docs.moyasar.com/llms.txt)
- Payouts API: introduction, payout accounts and their verification, quick start, and sandbox testing. It is described as sending transfers "from a bank account or digital wallet to any beneficiary", and idempotency is documented to prevent duplicate payouts. — [Source](https://docs.moyasar.com/llms.txt)
- Platform/marketplace: the docs index has no pages on platforms, marketplaces, partners, sub-merchants or connected accounts, and no split-payments page. The only "split" mention is an Android SDK changelog line about "payment splitting features" (context not read). — [Source](https://docs.moyasar.com/llms.txt)
- Two settlement models:
  - "Aggregation merchants" are settled by Moyasar "twice weekly", with email reports and an API: the Transfers endpoints (List Transfers, Show Transfer, List Transfer Lines) and a `balance_transferred` settlement webhook. — [Source](https://docs.moyasar.com/llms.txt)
  - "Facilitation merchants (direct bank merchants)" get settlement data from their own acquiring bank by giving their Merchant ID and requesting a POS report. — [Source](https://docs.moyasar.com/docs/guides/settlements/facilitation-merchants.md)
- Auth and security: HTTP Basic Auth with the secret key, a publishable key for the frontend, secret-key rotation, and an allowed-IP list. — [Source](https://docs.moyasar.com/llms.txt)
- Webhooks:
  - Created through an API that takes a shared secret; a "Verify Webhook" step confirms URL ownership with a one-time code.
  - Delivery attempts can be listed and fetched.
  - The verification mechanics (signature vs. secret in the payload) were not read.
  — [Source](https://docs.moyasar.com/llms.txt)
- Gotcha: a declined charge returns HTTP 201 with a failure message, so a 2xx response does not mean the payment succeeded. — [Source](https://docs.moyasar.com/llms.txt)
- Testing and SDKs:
  - Separate test and live environments, test cards, and testing guides for Apple Pay, Samsung Pay, STC Pay, SADAD and a payouts sandbox.
  - SDKs for iOS, Android, React Native and Flutter.
  — [Source](https://docs.moyasar.com/llms.txt)
- Apple Pay on the web:
  1. Register the domain in Dashboard → Settings → Apple Pay Domains, using the exact (sub)domain the payment starts from (for `store.company.com` you "must register this domain name instead of company.com").
  2. Host the downloaded file at `/.well-known/apple-developer-merchantid-domain-association`, with no file extension.
  3. Click Validate, then Register.

  No Apple Developer account is needed for web (mobile needs one). Only dashboard registration is described: no domain-registration API endpoint, no stated limit on the number of domains, and no guidance for platforms that register domains for many merchants. — [Source](https://docs.moyasar.com/docs/guides/apple-pay/web-registration.md)
- Fees: the docs index has no pricing page, and `https://moyasar.com/en/pricing/` returned HTTP 404 on 2026-12-06. — [Source](https://docs.moyasar.com/llms.txt)
- Moyasar's English home page (fetched 2026-12-06) publishes no fee table: "Our sales team will provide you with all the details you need, including pricing and applicable fees." No dedicated pricing page is linked, so mada, card, Apple Pay and STC Pay rates have to be obtained as a quote. — [Moyasar](https://moyasar.com/en/)
- Licensing and compliance claims on the same page: the footer says Moyasar is "Under the Control and Supervision of the Saudi Central Bank"; the FAQ says it is "PCI-DSS compliant and follows SAMA regulations"; a blog headline says it obtained an Electronic Money Institution (Major EMI) licence from SAMA; a 2024 blog headline mentions "eMSP" certification and PCI DSS Level 1 (headlines only; posts not read). — [Moyasar](https://moyasar.com/en/)
- Refund timing stated on the page: mada refunds take 24 hours to 3 business days, credit-card refunds 7–14 business days (weekends excluded). — [Moyasar](https://moyasar.com/en/)
- Onboarding as described on the page: submit the activation ("Join us") form for sales review; provide business details (what you sell, pricing and refund policy, how customers contact you); a store should have products, images, prices, policies and contact channels ready; the sandbox needs only an email-verified registration at dashboard.moyasar.com/register/new. The page does not list CR, VAT or freelance-certificate requirements. — [Moyasar](https://moyasar.com/en/)
- Payment methods named on the marketing site: mada, Visa, Mastercard, American Express, Apple Pay, Samsung Pay and STC Pay (in one FAQ), "and other local and international payment methods". — [Moyasar](https://moyasar.com/en/)

#### Tap Payments
- The marketplace product is gated. Marketplaces "first contact Tap team to confirm if you are eligible". Tap then provides "marketplace keys" for onboarding, and recommends waiting until the KYC process is complete and Tap has approved the account (snippet). — [Source](https://developers.tap.company/docs/marketplace-getting-started)
- Onboarding sub-sellers: create businesses under the marketplace with the Businesses API, then split charges with the Charges API using the destination ID. Tap's FAQ says the marketplace API also handles splitting payments and processing payouts between the marketplace and its businesses (snippet). — [Source](https://support.tap.company/en/support/solutions/articles/153000140208-do-you-have-a-payment-solution-for-marketplaces-)
- The `destinations` parameter transfers funds "from one business to another within Tap". Adding a destinations object to a charge splits the amount across several businesses, for example a commission to the marketplace and the rest to the business (snippet). — [Source](https://developers.tap.company/reference/destinations)
- According to a third-party API directory, Tap's Business API (OpenAPI) covers onboarding of businesses, merchants and destinations, and includes `GET /destinations/{destination_id}` (snippet). — [Source](https://apis.apievangelist.com/store/tap-payments-business-api/)
- mada recurring: Tap's "Mada Recurring" guide says to create a charge with the save-card flag on, then create merchant-initiated recurring charges with the customer-initiated flag set to false (snippet; exact parameter names not seen). — [Source](https://developers.tap.company/docs/mada-recurring)
- developers.tap.company returned HTTP 403 to automated fetching on 2026-12-06, so Tap's docs were not read in full. — [Source](https://developers.tap.company/docs/marketplace-getting-started)

#### HyperPay
- HyperSplit is HyperPay's split/payout product. Its page is titled "PAYOUTS FOR YOUR BUSINESS" and pitches paying drivers, couriers and sellers (snippet). — [Source](https://www.hyperpay.com/hypersplit/)
- A third-party directory describes HyperSplit as distributing a single collected payment across several sub-merchants or beneficiaries (snippet). — [Source](https://providers.apievangelist.com/providers/hyperpay/)
- A MoneyHash partnership post says HyperSplits is offered in Saudi Arabia, and that HyperPay operates in KSA, Jordan, Lebanon, Iraq, the UAE, Oman, Qatar and Bahrain (snippet; date not seen). — [Source](https://moneyhash.io/blog/moneyhash-partners-with-hyperpay)
- HyperPay announced mada Apple Pay recurring payments for merchants (snippet; date not seen). — [Source](https://ibsintelligence.com/ibsi-news/hyperpay-enables-mada-apple-pay-recurring-services-on-its-platform)
- HyperPay has a Shopify app. — [Source](https://apps.shopify.com/hyperpay)

#### PayTabs / ClickPay
- Split payouts are aimed at "marketplaces, commission-based services, or platforms managing multiple parties". They are "supported only through our APIs" and can be monitored in the dashboard (snippet). — [Source](https://docs.paytabs.com/PT2-API-Endpoints/Deposit-and-Payouts/Split-Payouts/Split-Payouts-Landing)
- The feature must first be enabled on the merchant's PayTabs profile (snippet). — [Source](https://docs.paytabs.com/manuals/PT-API-Endpoints/Deposit-and-Payouts/Split-Payouts/Step-1-Understanding-Workflow-and-Prerequisites/Split-Payouts-Prerequisites)
- A split request needs at least 2 entities, each with an entity ID, name, item description, amount owed and the beneficiary's bank details (snippet). This means the PayTabs merchant (the platform) receives the funds and PayTabs pays out the beneficiaries. — [Source](https://docs.paytabs.com/PT2-API-Endpoints/Deposit-and-Payouts/Split-Payouts/Step-2-Initiating-Payout-Requests/Step-2-Initiating-Split-Payout-Request-Landing)
- SADAD combined with split payout is documented (page title only). — [Source](https://docs.paytabs.com/PT2-API-Endpoints/Integration-Types-Manuals/Direct-Payment-Methods/Sadad%20Direct%20Payment%20Request/Sadad-With-Split-Payout)
- PayTabs announced a partnership with Tabby (BNPL) (snippet; date not verified). — [Source](https://www.prnewswire.com/ae/news-releases/paytabs-partners-with-tabby-to-grow-gccs-digital-economy-301987572.html)
- ClickPay recurring: the merchant must ask its ClickPay relationship manager to enable "Acquirer/ Processor Tokenization" and the recurring option; without this, tokenization fails or is declined (snippet). — [Source](https://support.clickpay.com.sa/en/support/solutions/articles/73000649531-recurring-payment-unscheduled-recurring-)

#### Checkout.com
- mada merchant-initiated and recurring charges need "version 2" of the mada local scheme, enabled through the account manager or support. mada v2 does not support Apple Pay or Google Pay merchant-initiated charges, and a recurring series needs a subscription agreement that states whether amounts are fixed or variable (snippet). — [Source](https://www.checkout.com/docs/payments/add-payment-methods/mada/unified-payments-api)
- Network tokenization is supported for Visa and Mastercard but not for mada co-branded cards (snippet). — [Source](https://support.checkout.com/hc/en-us/articles/31559475997458-Is-network-tokenization-supported-for-Mada-co-branded-cards)
- Licensing:
  - Checkout.com holds a UAE Central Bank acquiring licence. — [Source](https://www.checkout.com/newsroom/checkout-com-becomes-the-first-global-payments-platform-to-secure-acquiring-license-from-the-uae-central-bank)
  - An undated report said it was "in the process of obtaining a similar license in Saudi Arabia" (snippet; possibly stale). No confirmation of a SAMA licence was found. — [Source](https://www.sme10x.com/technology/checkoutcom-secures-uae-acquiring-license)
- Older news about Checkout.com accepting mada exists (likely before 2024, so possibly stale). — [Source](https://www.thepaypers.com/online-payments/checkout-com-to-accept-payments-via-saudi-arabia-s-payment-network-mada/772830-3)

#### Amazon Payment Services
- APS documents recurring payments under "managing payments" (page not read; mada specifics unknown). — [Source](https://paymentservices.amazon.com/docs/api/managing-payments/recurring)

#### Stripe
- stripe.com/global (2026-12-06) does not list Saudi Arabia. The only Middle East country listed is the UAE, shown as fully available. — [Source](https://stripe.com/global)
- Stripe Tax supports collecting Saudi VAT only for remote sellers of digital products/services with no physical presence in the country (snippet). — [Source](https://docs.stripe.com/tax/supported-countries/asia-pacific/saudi-arabia)
- Third-party sites market a workaround: incorporate in the US, UK or EU to open a Stripe account (marketing claim). — [Source](https://incorpuk.com/blog/open-stripe-account-in-saudi-arabia/)

#### SAMA regulation
- SAMA's Implementing Regulation of the Law of Payments and Payment Services (June 2023) sets the licensing requirements for payment service providers and replaced the 2020 PSP framework (snippet). — [Source](https://www.rulebook.sama.gov.sa/en/node/9993)
- SAMA's licence types are Micro and Major Payment Institutions and Micro and Major Electronic Money Institutions. Applicants must be a joint-stock company or an LLC incorporated in KSA (snippet). — [Source](https://www.rulebook.sama.gov.sa/en/node/9993)
- The SAMA rulebook defines a licence as one given by SAMA "to operate a Payment System or to provide Payment Services" (snippet). — [Source](https://rulebook.sama.gov.sa/en/node/1430)
- Under the earlier 2020 rules, a law-firm analysis reported a SAR 10m cap on average monthly payment transaction value in the first 12 months unless SAMA approved otherwise (stale, 2020; may have changed in 2023). — [Source](https://www.lw.com/admin/upload/SiteAttachments/Alert%202793.v2.pdf)
- A secondary source says foreign PSPs serving customers in KSA must hold a SAMA licence even without a local office (snippet). — [Source](https://payatlas.com/regulator/sama-4813)
- Network International obtained a SAMA payment licence to expand merchant acquiring in KSA (snippet; date not seen). — [Source](https://network.ae/news/network-international-obtains-payment-licence-from-saudi-central-bank-sama-to-expand-merchant-acquiring-business-in-ksa)
- The SAMA sources searched did not name a "payment facilitator" category. The Implementing Regulation PDF returned a SAMA error page when fetched on 2026-12-06. — [Source](https://www.sama.gov.sa/en-US/LawsRegulations/DocLib/Implementing_Regulations_for_Law_of_Payments_and_Payment_Services-EN.pdf)

### Inferences
- **Which providers support a platform (multi-merchant) model** (inferred from the findings above):
  - **Tap** has a documented platform model: sub-businesses created by API, KYC done by Tap, splits through `destinations`, and payouts processed by Tap. It is the closest KSA match to Stripe Connect, but it requires Tap's eligibility approval and a contract.
  - **PayTabs split payouts, HyperPay HyperSplit and Moyasar Payouts** all collect into one merchant account and then pay beneficiaries. The platform is the merchant of record and sits in the flow of funds.
  - **Moyasar** documents no connected-account or sub-merchant API, so in practice each shop would need its own Moyasar account.
  - **Checkout.com Platforms, Geidea, APS, MyFatoorah, Paymob, Paylink, Noon and Telr** were not determined.
  - **Stripe** is not available.
- **PIXA's own billing (PIXA is the merchant):** Moyasar's documented building blocks are enough:
  - Save a card at signup with `save_card` or `POST /v1/tokens` (1 SAR auth).
  - Store `token_id` per tenant in Postgres; no list endpoint is documented, so PIXA must keep its own record.
  - A Supabase scheduled Edge Function works out plan fee + extra branches and calls `POST /v1/payments` with `source.type=token`.
  - Payment results are confirmed through webhooks plus re-fetching the payment.

  PIXA must build these itself: the scheduler, retries/dunning, proration, and handling of `inactive`/`expired` tokens (ask the shop to re-add a card). A fallback path should send a Moyasar invoice or payment link (by SMS) or re-run the charge with `3ds: true` when the customer is present. Because some issuers require CVC on recurring charges and mada merchant-initiated support differs by gateway (Checkout.com needs mada v2; ClickPay needs enablement), run live tests with real mada cards before launch. Also confirm in writing with Moyasar that mada tokens can be charged merchant-initiated without 3DS on PIXA's account.
- **Shop storefront payments, ranked by regulatory risk:**
  1. **Lowest risk: each shop uses its own gateway account (its own keys).** The shop signs up with Moyasar (or Tap, HyperPay, etc.) as its own merchant. PIXA stores the shop's secret key encrypted (for example in Supabase Vault) and calls the gateway from Edge Functions. Each tenant's webhook would be registered with its own shared secret and a tenant ID in the URL. The shop is merchant of record and carries the KYC and chargebacks; PIXA never holds funds. Costs: more onboarding work per shop, PIXA holds powerful keys (Moyasar uses HTTP Basic with the secret key), and calls may fail if a shop turns on Moyasar's allowed-IP list, since PIXA's Edge Functions may not have static egress IPs.
  2. **Medium: a PSP marketplace programme (Tap).** PIXA creates businesses through the API, Tap does KYC and pays out to each shop, and PIXA could take a commission through `destinations`. PIXA's revenue is subscriptions, so commission splitting isn't required. This mainly offers easier onboarding and one integration. Before relying on it, confirm availability in KSA, who is merchant of record, how chargebacks are allocated, payout timing and any price uplift.
  3. **Avoid for now: collect and then pay out** (PayTabs split payouts, HyperSplit, Moyasar Payouts from PIXA's account). PIXA would receive shop sales and pass them on, which likely counts as providing payment services under SAMA's 2023 Implementing Regulation. That would need a licence or a legal opinion.
- **Apple Pay on PIXA-hosted storefronts:** Moyasar requires each exact hostname (for example `shop1.pixa.sa` or a custom domain) to be registered, and documents only dashboard registration. With per-shop accounts, each shop (or PIXA staff, with the shop's dashboard access) must register its hostname. PIXA's hosting (Vercel) must serve that tenant's association file at `/.well-known/apple-developer-merchantid-domain-association` on each hostname, for example through middleware that reads it from the database. Budget for this manual step per shop unless Moyasar provides a partner API.
- **Webhook and API hygiene:**
  - Treat Moyasar's HTTP 201 as "request accepted", not "paid"; always check `status`.
  - Compare the shared webhook secret in constant time, then re-fetch the payment with that tenant's key before marking an order paid.
  - Use the documented webhook-attempt logs for support.
  - Wrap every provider behind a `PaymentProvider` interface (create payment, tokenize, charge token, refund, verify webhook, register Apple Pay domain) so PIXA can add Tap, HyperPay and others later.
- **Card data and PCI scope:** frontend tokenization with the publishable key suggests card data goes from the browser straight to Moyasar, keeping PIXA's PCI scope small. This is not verified; see Gaps.
- **Stripe is not an option** for PIXA or for shops as Saudi-registered entities. Checkout.com looks enterprise-oriented, and its KSA licence and Platforms status are unconfirmed, so it is a poor fit for small phone shops (inference).

### Gaps
- **How the research was limited:** the shared web-search budget for this turn ran out after about 9 searches, and this agent's 20-call cap was reached. Many facts above come only from search-result summaries, marked "(snippet)". developers.tap.company blocked automated fetching (HTTP 403), and the SAMA Implementing Regulation PDF returned an error page.
- **Fees (question 6) are unverified for every provider** (Moyasar confirms it publishes none; its pricing is quoted by sales): per-method charges (mada, credit cards, Apple Pay, international cards), setup/monthly/annual fees, refund and chargeback fees, and T+n settlement. The Moyasar pricing URL tried returned 404. The only settlement timing found is Moyasar's "twice weekly" for aggregation merchants. Whether SAMA caps mada e-commerce fees is also unverified.
- **Merchant onboarding document lists (question 5) are unverified for every provider** (Moyasar's home page lists only an activation form, business details and store policies, not CR, VAT or freelance documents): CR, VAT certificate, IBAN letter, owner ID, website policies, freelance certificate for individuals, and approval times. Moyasar's "Create Account and API Keys" and "Payout Account Verification" pages exist but were not read.
- **SAMA licence status of each PSP is not confirmed against SAMA's own register in this pass** (Moyasar's site claims SAMA supervision and a Major EMI licence): HyperPay, Tap, PayTabs/ClickPay, Geidea, APS, MyFatoorah and Paymob. Check SAMA's list of licensed payment companies. Whether SAMA treats a SaaS that collects card payments for shops as a payment facilitator or aggregator needing a licence is also unconfirmed: no named PF category was found, and the regulation text was not read. This needs Saudi legal counsel.
- **Not researched at all:** Geidea online (ISV/partner programme, merchant onboarding API), Amazon Payment Services (payment methods, split/marketplace), MyFatoorah multi-vendor/suppliers, Paymob KSA, Paylink, Noon Payments, Telr. Checkout.com Platforms availability in KSA is also unknown.
- **Tap marketplace details:** country coverage (whether Saudi businesses can be sub-businesses), merchant of record, chargeback and refund liability, payout schedule, and whether the KYC step quoted refers to the marketplace itself or to each sub-business.
- **HyperSplit:** API docs, fees, and whether it splits at capture or pays out after settlement.
- **Payment methods per gateway (question 1)** are unverified for Tap, HyperPay, PayTabs, Geidea and APS. Also unverified anywhere: urpay; whether Moyasar supports mada inside Apple Pay; and the current status of STC Pay (whether its rebrand to stc Bank changed the method name — Moyasar docs still say "STC Pay"). For Tabby/Tamara inside gateways, only the PayTabs–Tabby partnership was seen, and its date was not verified.
- **Moyasar specifics not read:**
  - how webhook verification works (shared secret in the payload vs. an HMAC header);
  - whether idempotency keys apply to payments as well as payouts;
  - what the Android "payment splitting features" changelog entry refers to;
  - whether the Apple Pay association file is the same for all Moyasar accounts or different per account;
  - limits on the number of Apple Pay domains, and any partner or domain API;
  - PCI scope of Moyasar Form versus custom forms;
  - whether Moyasar invoices count as ZATCA-compliant tax invoices (probably not; treat them as payment requests).
- **mada merchant-initiated charges at Moyasar:** the docs say mada cards can be tokenized and that token charges skip 3DS by default, but state no mada-specific rule. This needs written confirmation from Moyasar and live testing.

## In-store card acceptance for POS software (ECR with mada terminals, SoftPOS, browser POS integration patterns, SAMA certification)

### Takeaway
No Saudi acquirer (Geidea, NeoLeap or the banks) was found to publish a cloud or browser ECR API. Known links to their terminals are local (COM or Bluetooth, or a Windows "Geidea Web ECR" service for Geidea terminals) or not integrated at all (the cashier types the amount into the terminal). The exception is Nearpay, the SoftPOS provider that Foodics embeds and Geidea white-labels. Its docs describe a browser Web SDK (`@nearpaydev/web-sdk`, connecting by remote pairing code or USB) and an HTTP "proxy" API: the POS backend pairs with a SoftPOS app running in remote mode and sends purchase, refund, reverse and cancel commands through Nearpay's cloud. SoftPOS is regulated on the provider side (SAMA technical approval, MPoC certification), and SAMA announced Tap to Pay on iPhone on 17 Sep 2026 without a launch date or named providers. Al Rajhi's 2025 fee schedule prices mada at 0.8% (0.7% for SAR 100 or less, capped at SAR 160) and domestic credit cards from 1% + SAR 0.10 up to 2.5% (international cards 2.5% + SAR 0.10).

### Cited Findings
_Tags: [fetched] = page read directly; [index] = description from the provider's docs index (llms.txt); [snippet] = seen only in a search-engine summary or snippet, so verify before quoting; [title] = only the title or URL was seen; [3rd-party] = not a primary source; [stale] = from before 2024._

#### ECR integration with mada terminals (Geidea and others)
- Webkul's Odoo POS–Geidea module is for the "Saudi Geidea Payment Terminal" and "works on Windows OS only". It relies on a Windows service run by "Geidea Web ECR", installed with `sc create` (needs admin rights), and supports Verifone, Spectra and "Unattended" terminals. This is a local-bridge pattern. — [Webkul user guide](https://webkul.com/blog/user-guide-for-odoo-pos-geidea-payment-terminal-integration/), [Webkul store](https://store.webkul.com/odoo-pos-geidea-payment-terminal-integration.html) [snippet][3rd-party]
- Barameg's Odoo module links Odoo POS to Saudi Geidea terminals "without the need to use POSBox". A reviewer writes: "you do not need any permissions from Geidea, all you need is to enable ECR mode on terminal". The listing calls the PAX A920 Geidea's most commonly issued device, and one review says the module didn't support it. — [Odoo Apps: barameg_geidea_pos](https://apps.odoo.com/apps/modules/17.0/barameg_geidea_pos) [snippet][3rd-party; the permissions point is a reviewer's claim, not Geidea policy]
- CDS's Odoo module sets the Geidea "connection type (COM or Bluetooth) & port" and sends the purchase request to the terminal during checkout. — [Odoo Apps: cds_pos_geidea](https://apps.odoo.com/apps/modules/19.0/cds_pos_geidea) [snippet][3rd-party]
- Other Odoo Geidea and ECR modules exist (content not seen). — [Odoo Apps: odoo_geidea](https://apps.odoo.com/apps/modules/19.0/odoo_geidea), [Odoo Apps: mp_ecr_pcr](https://apps.odoo.com/apps/modules/19.0/mp_ecr_pcr) [title]
- Geidea expanded its SME offering with POS/ECR software in Nov 2022. — [Windsor Drake](https://windsordrake.com/market-intelligence/product-launches/geidea-product-launch-2022-11-24) [snippet][3rd-party][stale]

#### Saudi POS examples (Foodics, Odoo, Rewaa)
- Foodics: Foodics Pay devices pair with the Foodics Cashier app from the Devices menu, with the terminal type set to "Intersoft". The pairing is complete when the status shows "online with green color". — [Foodics Help: Connecting Foodics Pay Device with the Cashier](https://help.foodics.com/hc/en-us/articles/9464389765532-Connecting-Foodics-Pay-Device-with-the-Cashier) [snippet]
- Foodics: on Foodics One the merchant picks "NearPay" as the terminal type and activates it with an SMS OTP. NearPay can also be activated on the Waiter device, and a "Near Pay V2" terminal type exists for the Android customer-display setup. — [Activate Payment in Foodics One](https://help.foodics.com/hc/en-us/articles/8803231545372-How-To-Activate-Payment-in-Foodics-One), [NearPay on Waiter Device](https://help.foodics.com/hc/en-us/articles/9255960675740-How-to-activate-NearPay-on-Waiter-Device), [Android Customer Display + payment](https://help.foodics.com/hc/en-us/articles/12913226830876-How-to-Connect-Android-Customer-Display-Screen-With-the-Cashier-App-and-Activate-the-Payment) [snippet]
- Foodics sells its own payments product, Foodics Pay. — [Foodics Pay](https://www.foodics.com/pay/) [title]
- A third-party 2026 review describes a common setup in which Foodics runs operations while Geidea accepts and settles the payments. — [lkwjd.com Geidea review (2026)](https://lkwjd.com/geidea-review) [snippet][3rd-party]
- Rewaa: a comparison site says Rewaa's payment offering "could not be documented". — [snad.io Foodics vs Rewaa 2026](https://www.snad.io/en/compare/foodics-vs-rewaa) [snippet][3rd-party]

#### SoftPOS / tap-on-phone
- SAMA refers to the "Software Point of Sale (SoftPOS) service introduced in 2021" as part of the national payments infrastructure. — [SAMA news-1170, 17 Sep 2026](https://www.sama.gov.sa/en-us/MediaCenter/News/Pages/news-1170.aspx) [fetched]
- Nearpay's features page says API integration costs nothing. SDK and API access are behind "Contact us", and no public SDK or transaction pricing was found. — [Nearpay Features](https://nearpay.io/features), [nearpay.io](https://nearpay.io/) [snippet]
- Nearpay is listed on a US marketplace (North) as a white-label SDK marked "Integration Coming Soon". A US Nearpay site is titled "Tap to Pay on iPhone". — [North marketplace](https://exchange.north.com/marketplace/nearpay) [snippet], [us.nearpay.io](https://us.nearpay.io/) [title]
- Geidea's "Geidea SoftPoS" Android app on Google Play has the package ID `io.nearpay.softpos.three`, and the listing mentions Nearpay. The app turns a compatible Android device into a card-acceptance device. — [Google Play: Geidea SoftPoS](https://play.google.com/store/apps/details?id=io.nearpay.softpos.three&hl=en_US) [snippet]
- Geidea SoftPOS has MPoC certification. Geidea also won eMSP "National Payment Gateway" accreditation for e-commerce, citing mada e-commerce volume of about SAR 325.2bn in 2025. — [Zawya](https://www.zawya.com/en/press-release/companies-news/geidea-expands-its-presence-in-saudi-arabias-digital-payments-market-1022860), [TechAfricaNews, 21 Sep 2026](https://techafricanews.com/2026/09/21/saudi-arabias-geidea-secures-national-payment-gateway-accreditation/) [snippet]
- EdfaPay received technical approval from SAMA's Payments Authorization Center and launched "Smart SoftPOS" on Android phones and tablets in Jan 2026. Reports say the approval confirms compliance with SAMA security and regulatory standards. — [TechAfricaNews, 22 Jan 2026](https://techafricanews.com/2026/01/22/edfapay-launches-smart-softpos-services-in-saudi-arabia-following-sama-approval/), [Zawya](https://www.zawya.com/en/press-release/companies-news/edfapay-secures-technical-approvals-from-sama-to-launch-smart-softpos-fm6mj8i9), [Mubasher](https://en.sharikatmubasher.com/media-hub/news/21529949/edfapay-launches-softpos-services-after-sama-approval) [snippet]
- EdfaPay had earlier obtained "the technical license as a SoftPOS technology provider" from SAMA (date not seen). — [Zawya](https://www.zawya.com/en/press-release/companies-news/edfapay-obtaines-the-technical-license-as-a-soft-pos-technology-provider-from-sama-u5f8lv0c) [title]
- Mastercard signed the MENA region's first tap-on-phone agreement with Geidea in April 2021. — [Mastercard newsroom](https://newsroom.mastercard.com/news/eemea/en/newsroom/press-releases/en/2021/april/mastercard-signs-mena-region-s-first-tap-on-phone-agreement-with-geidea) [title][stale]
- Visa partnered with Saudi Payments to launch Tap to Phone in the Kingdom. A later Visa press release claims 77% year-on-year growth in Tap to Phone adoption in Saudi Arabia. — [IBS Intelligence](https://ibsintelligence.com/ibsi-news/visa-partners-with-saudi-payments-to-launch-tap-to-phone-in-the-kingdom/), [Albawaba PR](https://www.albawaba.com/index%2Ephp/business/pr/visa-tap-phone-adoption-soars-77-year-1602004) [title; dates not seen; marketing]

#### Nearpay developer docs: Web SDK, HTTP proxy, Merchants API (fetched by the coordinator, 2026-12-06)
- Nearpay's Saudi docs (docs.nearpay.io/sa/en) are organised into Terminal SDK, Wallet (including an Onboarding API), "Remote Integration" (Web SDK; Proxy With Http), API endpoints (Accounts, Vendor, Merchants, POS, Banks, Webhooks) and a "Radar" event API. Changelogs exist for the Payment Plugin SDK, Payment Plugin, "White label (full app)" and Terminal SDK. — [Nearpay docs](https://docs.nearpay.io/) [fetched; navigation only]
- Web SDK: "Nearpay Web SDK is responsible for connecting, sending, and receiving data with the POS device." It installs with `npm i @nearpaydev/web-sdk` and has two connection types: `RemotePos` (the session is created with a `pairing_code`, and the returned `session.token` can be stored and reused) and `USBPos`. Environments include `Environments.sandbox`. — [Nearpay Web SDK](https://docs.nearpay.io/sa/en/remote-integration/web-sdk) [fetched]
- Web SDK operations via `session.getTerminal()`: `purchase({ amount })`, `refund({ amount, original_transaction_uuid })`, `reverse({ original_transaction_uuid })` and `reconcile({})`, plus transaction and reconciliation queries. Purchases and refunds are "transaction jobs" with `start()`/`cancel()` and state listeners. "Transactions and queries can only happen in the `CONNECTION_STATE.CONNECTED` state." The page states neither the network path nor device requirements. — [Nearpay Web SDK](https://docs.nearpay.io/sa/en/remote-integration/web-sdk) [fetched]
- HTTP proxy:
  - The merchant's backend signs an RS256 JWT (payload `ops: "auth"`, `merchant_uuid`, `terminal_id`) with the private key (pos_key.pem) from the Merchant Dashboard, and posts it to `/pair/jwt` to get a `room_id` and `token` ("a one-time process per session").
  - It then calls `/ping`, `/purchase` (amount, jobId, customer reference), `/refund`, `/reverse`, `/cancel` and `DELETE /delete`, which closes "the current room running between Server and SoftPOS".
  - Sandbox base URL: `https://sandbox-api.nearpay.io/proxy/operations/`.
  - On the device, remote mode is switched on in the app's settings ("select the remote mode"). Sample receipts show `entry_mode: "CONTACTLESS"`.

  — [Nearpay Proxy With Http](https://docs.nearpay.io/sa/en/remote-integration/proxy-with-http) [fetched]
- Merchants API:
  - Auth is an API-key header from the Merchant Dashboard "Credentials"; sandbox base `https://sandbox-api.nearpay.io/v1/merchants-sdk/`.
  - It can list, find and disconnect terminals, assign or unassign a terminal to a user ("one terminal can only have one user"), list and view transactions and transaction intents, and create and list reconciliations.
  - It does not create merchants or terminals. Vendor, Accounts and POS APIs appear only as navigation links.

  — [Nearpay Merchants API](https://docs.nearpay.io/sa/en/api-endpoints/merchants-api) [fetched; first 100k of 134k characters read]

#### Apple Tap to Pay on iPhone
- SAMA announced on 17 Sep 2026, at Money20/20 Middle East in Riyadh (14–16 Sep), that "Tap to Pay on iPhone will soon be available in Saudi Arabia". Merchants will accept "mada cards, other contactless-enabled cards, and digital wallets" on NFC iPhones with no extra hardware. The announcement gives no launch date and names no banks or PSPs. SAMA says the service aims to meet "international standards and local technical requirements for the national payments infrastructure". — [SAMA news-1170 (EN)](https://www.sama.gov.sa/en-us/MediaCenter/News/Pages/news-1170.aspx) [fetched], [SAMA (AR)](https://sama.gov.sa/ar-sa/MediaCenter/News/Pages/news-1170.aspx)
- Coverage around 23 Sep 2026 reported that SAMA still hadn't named providers or a date, and that Apple's developer regions page did not yet list Saudi Arabia. — [Programming Insider](https://programminginsider.com/tap-to-pay-on-iphone-is-coming-to-saudi-arabia-what-it-could-change-for-retail-apps/), [Fintechnews ME](https://fintechnews.ae/33429/payments/sama-tap-to-pay-saudi-arabia/) [snippet; unclear which article made which claim]
- For comparison, Apple launched Tap to Pay on iPhone in the UAE in Dec 2024, with Adyen, Magnati and Network International as the first platforms. — [Apple Newsroom (AE)](https://www.apple.com/ae/newsroom/2024/12/apple-launches-tap-to-pay-on-iphone-in-the-uae/) [snippet]

#### Fees (in-store MDR)
- Al Rajhi Bank's "updated payment processing fee" schedule (PDF created 28 Jul 2025, modified 29 Jul 2025, per file metadata): the mada rate is 0.80% for transactions above SAR 100 and 0.7% for SAR 100 or below. A "mada CAP" of SAR 160 per transaction applies to every listed category except petrol, which pays a flat SAR 0.07. — [Al Rajhi POS fee PDF](https://alrajhibank.com.sa/-/media/Project/AlrajhiPWS/Shared/Home/Business/Cash-Management/Reprice-Debit-and-Credit-for-POS-1.pdf) [fetched; text extracted locally]
- Same schedule, domestic credit cards by category:
  - 1% + SAR 0.10: variety stores, quick-service restaurants, transport, misc. food.
  - 1.35% + SAR 0.10: gift/novelty shops, grocery.
  - 1.60%: clothing, restaurants, car rental, cosmetics.
  - **2.50% for "General"**.

  International credit cards are 2.5% + SAR 0.10 in every category. Terminals with "less than 15K SAR sales per month" pay a "low transactions fee per device and per month" (amount not given in the English text). There is no electronics or mobile-phone row. — same [PDF](https://alrajhibank.com.sa/-/media/Project/AlrajhiPWS/Shared/Home/Business/Cash-Management/Reprice-Debit-and-Credit-for-POS-1.pdf) [fetched]
- A third-party Arabic site claims SAMA rules cap mada **e-commerce** merchant fees at 1.75% (this is online, not in-store). — [almaal.org](https://almaal.org/mada-payment-fees) [snippet][3rd-party; not checked against SAMA]

### Inferences
- **[Inference] PIXA v1 should treat cards as a non-integrated tender** ("Card on external terminal"). The cashier types the amount into whatever bank or Geidea terminal the shop already has. PIXA records the scheme (mada/Visa/MC), the terminal provider and the approval code/RRN, and later reconciles against the acquirer's settlement report. This works with every Saudi acquirer, needs no certification, and keeps PIXA away from card data.
- **[Inference] Integration options for later, ranked by evidence:**
  1. Nearpay remote integration, with no native wrapper needed. The browser POS uses `@nearpaydev/web-sdk` (RemotePos with a pairing code), or a Supabase Edge Function uses the HTTP proxy (JWT pairing, then `/purchase`, `/refund`, `/reverse`, `/cancel`), while the shop's Android phone runs the Nearpay/SoftPOS app in remote mode. The native alternative is embedding the Nearpay Terminal SDK in an Android wrapper; that is the Foodics pattern, and Geidea white-labels the app. Either route needs a Nearpay commercial agreement, and pricing is "contact us". The per-merchant pairing credentials (pos_key.pem, merchant UUID, terminal ID) would be stored per shop and branch.
  2. A local bridge (Windows service or Android app exposing localhost/WebSocket) that speaks ECR to Geidea terminals over COM, Bluetooth or LAN, as the Odoo "Geidea Web ECR" Windows service does. This is per-OS work with no official public spec.
  3. Web Serial in desktop Chromium could in principle reach COM-port ECRs, but I found no Saudi terminal documentation, and iPad/Safari can't do it. Speculative.
  4. A cloud ECR API from an acquirer (backend → acquirer cloud → Geidea or bank terminal). None was found for Saudi acquirers; ask Geidea and NeoLeap directly. Nearpay's HTTP proxy (item 1) is the SoftPOS equivalent.
- **[Inference] Platform / multi-merchant support:**
  - Nearpay is the only provider with evidence of a platform or white-label model: Foodics embeds it, Geidea rebrands it, and its docs list Vendor, Accounts and Merchants APIs (terminal assignment, transactions, reconciliation) plus a "White label (full app)" changelog.
  - Geidea ECR is configured per terminal ("enable ECR mode"). Each shop keeps its own acquiring contract, so its MID/TID belong to the shop, not PIXA.
  - No evidence was found for SNB, Riyad Bank, SAB, Alinma, ANB or NeoLeap. PIXA should store a per-branch terminal registry (provider, MID, TID, connection type) and never act as merchant of record for in-store cards. Becoming a payment aggregator would plausibly require SAMA payment-services licensing (unverified).
- **[Inference] Fee maths for phones, using the Al Rajhi "General" row:** a SAR 5,000 phone costs about SAR 40 on mada (0.8%) against SAR 125 on a domestic credit card (2.5%). The SAR 160 mada cap only applies above SAR 20,000, so it is irrelevant for phones. Owners would value seeing cost per tender in reports. Other banks may price differently.
- **[Inference] Certification:** SAMA approval and MPoC sit with the SoftPOS or terminal provider (EdfaPay, Geidea). A POS that only passes an amount to a certified terminal probably needs only the provider's integration testing or partner agreement, not SAMA or mada certification. No source confirms this.
- **[Inference] Tap to Pay on iPhone:** not live or confirmed for KSA as of the latest sources found (Sep 2026). Plan it as a future option through whichever PSP launches it. Android SoftPOS (Nearpay, Geidea, EdfaPay) is available now.

### Gaps
- **Official ECR or developer docs:** none found for Geidea, NeoLeap (Al Rajhi), SNB, Riyad Bank, SAB, Alinma, ANB, Surepay or EdfaPay. The Geidea search returned only third-party Odoo plugins. The web-search budget, shared across agents, ran out before NeoLeap, the bank terminals and Surepay could be searched.
- **Nearpay technical details:** the Web SDK and HTTP proxy are documented (see findings). Still unverified:
  - who may use the Vendor/Accounts APIs to create merchants and terminals (partner terms);
  - device requirements (NFC, Android version, attestation);
  - the network path behind RemotePos;
  - per-transaction pricing ("contact us");
  - which acquirer settles a given merchant's Nearpay transactions.
- **SoftPOS rules:** SAMA's SoftPOS rules and mada's SoftPOS certification process were not found. The only evidence is EdfaPay's SAMA "technical approval" and Geidea's MPoC.
- **POS software certification:** whether a POS that never touches card data needs SAMA or mada certification is unconfirmed. The only data point is an Odoo reviewer saying Geidea ECR mode needs no permission from Geidea.
- **Foodics, Rewaa, Qoyod, Marn, Daftra:** Foodics' full list of supported terminals is unknown because the "Terminals" help article ([link](https://help.foodics.com/hc/en-us/articles/8940862020636-Terminals)) returned HTTP 403. Integrations for Rewaa, Qoyod, Marn and Daftra were not found. A search summary mentioned a Google Play listing for "RewaaPay" alongside Nearpay, but its URL wasn't captured.
- **Tap to Pay on iPhone:** nothing found after about 23 Sep 2026 on a launch or participating PSPs. Apple's regions page was not checked directly.
- **Fees and settlement:** terminal rental or purchase prices, SoftPOS per-transaction fees, settlement timing, any SAMA-published in-store MDR cap, the amount of Al Rajhi's low-transaction fee and other banks' schedules were all not found.
- **Ministry of Commerce mandate:** the requirement for shops to offer electronic payment was not researched (search budget exhausted). Don't state its dates or phases without a source.

## BNPL in store and online (Tabby, Tamara)

### Takeaway
Tabby and Tamara both publish REST APIs with in-store flows that need no terminal. Tabby shows a QR code per checkout session and the POS polls the payment; Tamara sends an SMS payment link or a QR deeplink, which can be voided. A browser POS can offer BNPL through backend calls alone, and both companies are now SAMA-licensed finance companies. Credentials are per merchant (Tabby's `merchant_code` is the branch code or MID, and webhooks are per merchant code and key), go-live needs provider testing, and merchant fees aren't public (third parties report 2.5–6%, with Tabby possibly adding SAR 1 per transaction). I found no partner onboarding API and no confirmed order limits for SAR 3,000–8,000 phones.

### Cited Findings
_Same tags as above._

#### Tabby: online checkout API
- "Create a session" creates a checkout session and returns the **pre-scoring result** together with the Payment and Session IDs. Pre-scoring is documented only on this page. — [Tabby API: Create a session](https://docs.tabby.ai/api-reference/checkout/create-a-session.md), [payload model](https://docs.tabby.ai/api-reference/checkout/session-payload-model.md) [index]
- Payments API operations — [Retrieve](https://docs.tabby.ai/api-reference/payments/retrieve-a-payment.md), [Update](https://docs.tabby.ai/api-reference/payments/update-a-payment.md), [Capture](https://docs.tabby.ai/api-reference/payments/capture-a-payment.md), [Refund](https://docs.tabby.ai/api-reference/payments/refund-a-payment.md), [Close](https://docs.tabby.ai/api-reference/payments/close-a-payment.md), [List](https://docs.tabby.ai/api-reference/payments/list-of-all-payments.md) [index]:
  - Retrieve and list.
  - Update: only `reference_id` can be changed.
  - Capture: authorized payments only; a full capture closes the payment automatically.
  - Refund: closed payments only.
  - Close: the final status, used to close a fully cancelled order without capturing.
- A Payment Statuses page maps API statuses to the Merchant Dashboard. — [Payment Statuses](https://docs.tabby.ai/pay-in-4-custom-integration/payment-statuses.md) [index]. The POS guide uses the statuses CREATED, AUTHORIZED, CLOSED, REJECTED and EXPIRED. — [POS Integration](https://docs.tabby.ai/offline-payment-methods/pos-integration.md) [fetched]
- Webhooks: the payment-webhooks page covers "registration, payload, supported events, delivery order, and retries". Webhooks are registered per merchant code and environment, based on which secret key is used. CRUD endpoints exist. — [Payment webhooks](https://docs.tabby.ai/pay-in-4-custom-integration/webhooks.md), [Register a webhook](https://docs.tabby.ai/api-reference/webhooks/register-a-webhook.md) [index]
- Disputes API — [Get disputes list](https://docs.tabby.ai/api-reference/disputes/get-disputes-list.md), [Challenge disputes](https://docs.tabby.ai/api-reference/disputes/challenge-disputes.md), [Upload attachment](https://docs.tabby.ai/api-reference/disputes/upload-attachment.md), [Register a dispute webhook](https://docs.tabby.ai/api-reference/dispute-webhooks/register-a-dispute-webhook.md) [index]:
  - The list endpoint returns the 100 most recent disputes.
  - Approve and challenge take at most 20 per request, and only "new" disputes can be challenged.
  - Attachments must be PNG, JPEG or PDF, up to 5 MB.
  - Dispute webhooks need a production key because disputes have no test mode.
- Testing for KSA: `otp.success@tabby.ai` with phone +966500000001 approves, `otp.rejected@tabby.ai` rejects, and the OTP is `8888`. The Postman collection needs `base_url`, `secret_key`, `merchant_code` and `currency`. — [POS Integration](https://docs.tabby.ai/offline-payment-methods/pos-integration.md) [fetched]; see also [Testing Credentials](https://docs.tabby.ai/testing-guidelines/testing-credentials.md), [Full Testing Checklist](https://docs.tabby.ai/pay-in-4-custom-integration/full-testing-checklist.md) [index]
- The online docs are organised as "Pay in 4 custom integration". — [Quick Start](https://docs.tabby.ai/pay-in-4-custom-integration/quick-start.md), [Checkout Flow](https://docs.tabby.ai/pay-in-4-custom-integration/checkout-flow.md) [index]. The docs index has no dedicated pages on fees, order limits, Tabby Card, partner onboarding or longer/monthly plans. — [docs.tabby.ai/llms.txt](https://docs.tabby.ai/llms.txt) [fetched]

#### Tabby: in-store (POS QR, payment links, Tabby Card)
- The POS QR integration has eight steps — [Tabby POS Integration](https://docs.tabby.ai/offline-payment-methods/pos-integration.md) [fetched]; KSA copy at [docs.tabby.sa](https://docs.tabby.sa/offline-payment-methods/pos-integration) [title]:
  1. Register at merchant.tabby.ai (KSA: merchant.tabby.sa).
  2. Get test API keys and merchant codes from the Merchant Dashboard or an Account Manager.
  3. Create the session from the terminal.
  4. Show the QR code on the POS screen.
  5. Check payment status on the backend, automatically or manually.
  6. Print the receipt.
  7. Test, then finish testing with the Tabby Integrations Team in the integration email thread.
  8. Receive live API keys.
- Endpoints: `POST /api/v2/checkout` creates the session and payment, `GET /api/v2/checkout/{session_id}/hpp_link_qr` returns the QR PNG, `GET /api/v2/payments/{payment.id}` returns status, and `POST /api/v2/checkout/{session_id}/cancel` cancels. Refunds go through the Refund API. The page doesn't state the base URL. — same [POS Integration](https://docs.tabby.ai/offline-payment-methods/pos-integration.md) [fetched]
- Request fields — same [fetched]:
  - `payment.amount`: string, up to 2 decimals.
  - `payment.currency`: AED or SAR.
  - `payment.order.reference_id`.
  - `payment.description`: "Unique terminal id".
  - `payment.attachment`: JSON with the terminal's latitude, longitude and UTC timestamp; content_type `application/vnd.tabby.v1+json`.
  - `merchant_code`: "Merchant's branch code or MID".
- QR handling — same [fetched]:
  - Use `configuration.available_products.installments[0].qr_code` (a 200×200 PNG under 1 KB that needs no auth), or build a QR from `…installments[0].web_url`.
  - Never cache or reuse a QR image.
  - Sessions expire after 20 minutes by default; a shorter timeout is available on request.
  - Recommended POS timeout is 300 seconds, never less than 180.
- Status handling — same [fetched]:
  - Poll every 5 seconds, or offer a manual "Check status" button.
  - CREATED means wait. AUTHORIZED or CLOSED means success: print the receipt. REJECTED or EXPIRED means ask for another payment method.
  - The POS isn't told to capture. If payments stay AUTHORIZED, ask the Account Manager or partner@tabby.ai / partner@tabby.sa to change auto-capture.
- Cancel and refund — same [fetched]:
  - Cancel works only while the status is CREATED, and moves the payment to EXPIRED.
  - Cancelling a finalized session returns 400 "session is finalized".
  - Only CLOSED payments with a captured amount can be refunded, via the API or the Dashboard.
  - Use a new `reference_id` for every refund; a repeated ID returns the first refund's result.
- A session "can be rejected for a high order amount", and a disabled branch code can also cause rejection. No numeric limits are given. — same [fetched]
- Custom Payment Links: the customer receives a payment link by SMS or push. — [Tabby Custom Payment Links](https://docs.tabby.ai/offline-payment-methods/custom-payment-links.md) [snippet]. The Merchant Dashboard can also create payment links. — [Order Management](https://docs.tabby.ai/merchant-dashboard/order-management.md) [index]
- Tabby Card is "a virtual card that lets shoppers pay in 4 interest-free instalments in-store using your existing POS terminal". Merchant setup is to find the terminal's Merchant ID (MID) and share it with Tabby for review. — [Tabby Help (en-AE): Tabby Card in-store setup](https://tabby.ai/en-AE/help-business/selling-with-tabby/tabby-card-in-store-setup), [What is Tabby Card?](https://tabby.ai/en-AE/help-business/selling-with-tabby/what-is-tabby-card) [snippet; UAE help centre]
- Community Odoo POS modules exist for Tabby, plus a merged Tabby + Tamara POS module. — [pos_tabby_payment_gateway](https://apps.odoo.com/apps/modules/17.0/pos_tabby_payment_gateway), [ol_pos_tabby_tamara_merged](https://apps.odoo.com/apps/modules/19.0/ol_pos_tabby_tamara_merged) [title][3rd-party]

#### Tamara: in-store and online API
- In-store SMS link: `POST /checkout/in-store-session` creates an in-store session and texts a Tamara payment link to the consumer's phone. It returns `checkout_id`, `order_id` and `checkout_deeplink`, which should be stored. — [Create In-store Checkout Session](https://docs.tamara.co/reference/createinstorecheckoutsession), [Payment Link – POS Integration](https://docs.tamara.co/docs/payment-link-pos-integration) [snippet; docs.tamara.co returned HTTP 403 to a direct fetch]
- In-store QR: `POST /checkout/in-store` creates a deeplink to render as a QR code that the consumer scans with the Tamara app. The session expires after 15 minutes by default or can be voided. — [QR Code – POS Integration](https://docs.tamara.co/docs/qr-code-pos-integration) [snippet]
- Void: `POST /checkout/{checkout_id}/void` works before the consumer completes payment, "particularly useful in-store when customers need to make changes to their orders". — [Void Checkout Session](https://docs.tamara.co/reference/voidcheckoutsession) [snippet]
- Order status: `GET /merchants/orders/{order_id}`. — [Payment Link – POS Integration](https://docs.tamara.co/docs/payment-link-pos-integration) [snippet]
- Tamara has an in-store go-live testing checklist. — [In-store Go-Live Testing Checklist](https://docs.tamara.co/docs/in-store-go-live-testing-checklist) [title]
- Online pages exist (not read): — [Create Checkout Session](https://docs.tamara.co/reference/createcheckoutsession), [Online Checkout](https://docs.tamara.co/docs/direct-online-checkout), [Mobile SDKs](https://docs.tamara.co/docs/mobile-sdks), [General risk assessment](https://docs.tamara.co/docs/general-risk-assessment) [title]
- A third-party OpenAPI mirror lists the sandbox base URL as `partner-api-sandbox.tamara.co`. — [apis.io](https://apis.io/apis/tamara/tamara-in-store-checkout-api/) [snippet][3rd-party]
- Reachware, an integrator, publishes a full-flow Tamara guide. — [Reachware](https://support.reachware.com/support/solutions/articles/150000199403-tamara-user-guide-full-flow) [title][3rd-party]

#### Gateways and platforms (multi-merchant signals)
- Tabby documents platform integrations for Salla, Zid, Matjrah, Shopify, WooCommerce, Magento 2, OpenCart, Odoo and Salesforce, with product-catalogue pages for several of them. — [docs index](https://docs.tabby.ai/llms.txt), [Salla](https://docs.tabby.ai/e-commerce-platforms/salla.md), [Zid](https://docs.tabby.ai/e-commerce-platforms/zid.md) [index]
- Tabby's Merchant Dashboard has "Stores and Listing" (API keys, listing a store in the Tabby app) and "Users and Roles". — [Stores and Listing](https://docs.tabby.ai/merchant-dashboard/stores-and-listing.md), [Users and Roles](https://docs.tabby.ai/merchant-dashboard/users-and-roles.md) [index]
- Checkout.com offers Tamara as a payment method (web, mobile app, Unified Payments API). — [Checkout.com docs: Tamara for web](https://www.checkout.com/docs/payments/add-payment-methods/tamara/web.md), [Tamara for Unified Payments API](https://www.checkout.com/docs/payments/add-payment-methods/tamara/unified-payments-api), [Checkout.com: Tamara](https://www.checkout.com/payment-methods/tamara) [title/snippet]
- Antom (Ant Group) has a Tamara knowledge page. Tamara's partners page is titled "Powering Payments in Saudi Arabia and beyond". — [Antom](https://knowledge.antom.com/tamara), [Tamara partners](https://tamara.co/en/partners) [title]

#### Fees and settlement
- paymentproviders.io: "Tamara has published rates from 2.5% - 6%; Tabby has published rates from 2.79% - 5.99%". The headline rates exclude fixed per-transaction fees, FX and chargebacks. — [paymentproviders.io](https://paymentproviders.io/compare/tamara-vs-tabby?focus=settlement) [snippet][3rd-party]
- Sacra estimates that Tabby charges merchants about 3–4% per transaction. — [Sacra](https://sacra.com/research/tabby) [snippet][3rd-party estimate]
- A Tabby help-centre page copied to Scribd says Tabby charges a percentage per successful transaction plus a fixed 1 SAR/AED, with pricing depending on industry and annual sales volume. — [Scribd](https://www.scribd.com/document/704132578/Tabby-18) [snippet; fragmentary; date unknown]
- A UAE-focused comparison site gives Tabby 5–8% and Tamara 4–8%. — [checkoutflow](https://checkoutflow.pages.dev/ae-en/best-payment-gateway-ecommerce/tamara-vs-tabby) [snippet][3rd-party; low reliability]
- Tabby documents payouts and settlement reports (content not read). — [Payouts and Settlements](https://docs.tabby.ai/merchant-dashboard/payouts-and-settlements.md), [Settlement Reports](https://docs.tabby.ai/merchant-dashboard/payouts-and-settlements/settlement-reports.md) [index]. Tamara's merchant terms (not read) — [Tamara merchant T&Cs](https://tamara.co/en/merchant-terms-and-conditions) [title]

#### SAMA licensing and other BNPL providers
- SAMA licensed "Tamara Finance" to provide consumer finance and BNPL services (March 2025, per search summary). — [SAMA news-1079](https://sama.gov.sa/en-US/MediaCenter/News/pages/news-1079.aspx) [snippet]
- SAMA licensed "Tabby finance" for BNPL activity (November 2025, per search summary). Tabby had earlier been only "permitted" by SAMA to offer BNPL. — [SAMA news-1116](https://www.sama.gov.sa/en-US/MediaCenter/News/Pages/news-1116.aspx) [snippet]
- Other SAMA BNPL licences (dates per search summary):
  - "Madafuou Alarabia" (June 2025) — [SAMA news-1092](https://www.sama.gov.sa/en-US/MediaCenter/News/Pages/news-1092.aspx)
  - "Modern Integrated Solutions Financing" (April 2026) — [SAMA news-1141](https://www.sama.gov.sa/en-US/MediaCenter/News/Pages/news-1141.aspx)
  - "Tqniyat Daftar" — [SAMA news-1155](https://www.sama.gov.sa/en-US/MediaCenter/News/Pages/news-1155.aspx). Arab News says this raised the number of licensed finance companies to 76 — [Arab News](https://www.arabnews.com/node/2649862/business-economy).
  - "Jil Aldaf Alajil" (Jeel Pay) — [SAMA news-1167](https://www.sama.gov.sa/en-us/MediaCenter/News/Pages/news-1167.aspx)

  [snippet]
- SAMA publishes guidelines for applying for a BNPL licence. — [SAMA BNPL licence guidelines (PDF)](https://sama.gov.sa/en-US/ApplyLicense/Finance/Guidelines_for_Applying_for_a_License_to_Practice_BNPL_Activity.pdf) [title]

### Inferences
- **[Inference] BNPL is the easiest in-store integration for a browser POS.** No hardware, ECR or card data is involved:
  1. The POS calls a Supabase Edge Function.
  2. The function calls Tabby (`POST /api/v2/checkout`) or Tamara (`/checkout/in-store-session` or `/checkout/in-store`).
  3. The browser shows the QR, or Tamara texts the link.
  4. The function polls (Tabby every 5 s; Tamara's order GET) and/or receives webhooks.
  5. The cashier's cancel maps to Tabby `cancel` or Tamara `void`.
- **[Inference] Platform / multi-merchant model:** both providers work per merchant.
  - Tabby's `merchant_code` is "branch code or MID", and webhooks are keyed per merchant code and secret key. PIXA should store per-shop secret keys (encrypted, e.g. Supabase Vault) and map each PIXA branch to a provider `merchant_code`, which fits PIXA's per-branch billing. Webhooks should be routed by merchant code.
  - Tamara is presumably similar (per-merchant token), but that is unverified.
  - No partner or onboarding API was found, so each shop likely signs up with Tabby or Tamara itself and pastes its keys into PIXA. That resembles the merchant-owned-account plugin model implied by Tabby's Salla and Zid pages, which were not read.
- **[Inference] Go-live friction:** Tabby issues live keys only after testing with its Integrations Team, and Tamara has an in-store go-live checklist. PIXA should certify its integration once as a platform and ask both providers whether that carries over to every merchant. This must be confirmed with their partnerships teams.
- **[Inference] Expensive phones:** Tabby explicitly rejects some sessions for high amounts. The UX should treat REJECTED or EXPIRED as normal, fall back quickly to card or cash, and consider split tender (part card, part BNPL) only if the providers allow partial-amount sessions (unverified). Tabby's pre-scoring at session creation can be used to show or hide the option early online.
- **[Inference] Cost:** at 2.5–6% (plus possibly SAR 1), a SAR 5,000 phone costs the shop about SAR 125–300 through BNPL, against about SAR 40 through mada. Per-tender cost reporting would help owners decide which BNPL options to enable.
- **[Inference] Tabby Card**, if available in KSA, needs no PIXA integration: the customer pays at the shop's normal terminal (the MID is registered with Tabby), and PIXA records a card tender.
- **[Inference] Online store:** the same APIs (Tabby session `web_url`, Tamara checkout) or a gateway that bundles BNPL could serve it. Checkout.com bundles Tamara, but Saudi gateways' bundling is unverified, so a direct integration is the safer assumption.

### Gaps
- **Limits and products:** no verified figures for Tabby or Tamara per-order or per-customer limits, or for their product menus (Tabby pay-in-4 versus longer or monthly plans; Tamara pay in 3/4, pay later, pay in full, longer instalments). How these apply to SAR 3,000–8,000 phones is therefore unknown. The Tabby docs index has no limits page, and Tamara's docs returned HTTP 403.
- **Tamara online API:** endpoints, status values, authorise/capture/refund/cancel calls, webhooks, sandbox test data and any pre-check or eligibility API were not verified. Only the in-store endpoints above came through, via search snippets.
- **Fees and settlement:** neither provider publishes an official fee table. Settlement timing was not found for either; Tabby's settlement pages were not read. Merchant requirements (CR, VAT, bank account, minimum sales) and whether merchants may pass BNPL costs on to customers were also not found.
- **Partner programmes:** no partner or platform onboarding API was found for either provider. How Salla, Zid, Foodics and Rewaa connect each merchant's own Tabby or Tamara account was not verified; Tabby's Salla and Zid pages were not opened.
- **Gateways:** whether Tap, HyperPay, Moyasar, Geidea or PayTabs bundle Tabby or Tamara was not researched because the search budget ran out. Only Checkout.com (Tamara) was seen.
- **Tabby Card:** availability in Saudi Arabia and use through Apple Pay are unconfirmed; only the UAE help centre was seen.
- **Licensing dates:** the dates for Tamara (Mar 2025) and Tabby (Nov 2025) come from search summaries; the SAMA pages weren't opened.
- **Other BNPL providers:** that "Modern Integrated Solutions Financing" is MISpay and "Madafuou Alarabia" is Madfu is my inference. Emkan was not researched. A search summary said SAMA "permitted" Kadi Pay in Oct 2023, but no URL was pinned. It is unknown whether "Tqniyat Daftar" is related to the Daftra POS/ERP SaaS. SAMA's BNPL conduct rules (consumer fees, caps) were not researched.

## Messaging: SMS providers, sender-ID registration and OTP; WhatsApp Business Platform via BSPs, template approval and Meta pricing for Saudi Arabia

### Takeaway
WhatsApp is the cheaper, richer channel for PIXA's receipts, order status and OTP. Meta charges per delivered message: from 1 Oct 2026 a Saudi (+966) utility or authentication template lists at about SAR 0.0401 ($0.0107), against SAR 0.2159 ($0.0576) for marketing (per a third-party copy of Meta's SAR rate card). Meta's Tech Provider + Embedded Signup model lets each shop own its WhatsApp account and pay Meta directly, but since 1 Oct 2026 utility templates inside the 24h window, and service replies beyond 1,000 per number per month, are no longer free. SMS is still needed as a fallback. It must go through a CST-licensed local aggregator with a sender name registered per shop in the "Jaber" system (backed by the shop's CR, about SAR 230–299 a year, 3–20 business days; promotional names need "-AD" and daytime-only sending), because Twilio says it cannot register sender IDs for domestic Saudi brands. Local SMS prices, local providers' sub-account/reseller APIs and CST's primary rule texts could not be verified first-hand.

### Cited Findings
_All pages accessed 2026-12-06. "Snippet only" means the fact was seen in a search-result summary and the page itself was not opened._

#### Meta WhatsApp pricing model (applies to Saudi Arabia, +966)
- Meta has charged per message since 1 July 2025. The charge depends on the message category and the recipient's country calling code; Meta charges only when a message is delivered and never for messages users send. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Charged categories: marketing, utility and authentication templates; service (non-template) messages beyond the free tier; and Meta Business Agent messages, billed per token at $2.00 per 1M tokens. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Saudi Arabia ("Saudi Arabia (SA) - 966") is a standalone market on Meta's rate card. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Free service tier: "Each business phone number has one free tier of 1,000 delivered service messages per month." Charging starts at the 1,001st message and the tier does not roll over. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing) Msegat's FAQ also says service messages become chargeable on 1 Oct 2026, after 1,000 free per number per month. [Msegat FAQ](https://msegat.com/en/faqs/)
- Utility templates inside an open customer service window were free from 1 July 2025. As of 1 Oct 2026 they are charged, and their pricing type changes from `free_customer_service` to `regular`. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing) Stale or conflicting: Twilio's WhatsApp pricing page ("current as of September 2026") and ChatMaxima's Saudi page still describe in-window utility messages as free. [Twilio WhatsApp pricing](https://www.twilio.com/en-us/whatsapp/pricing), [ChatMaxima](https://chatmaxima.com/whatsapp-api-pricing/saudi-arabia/)
- Authentication templates: Meta's page does not say they are free inside the customer service window. It says they are free only inside a free entry point (FEP) window. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- FEP window: it applies when a user messages through a Click-to-WhatsApp ad (Android/iOS) and the business replies within the customer service window. Marketing, utility, authentication and service messages are free while it is open ("The FEP window may remain open for up to 7 days"), but Meta Business Agent messages are still charged. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing) Conflict: ChatMaxima says 72 hours. [ChatMaxima](https://chatmaxima.com/whatsapp-api-pricing/saudi-arabia/)
- Volume tiers apply only to utility and authentication. They are set per market and category, aggregated across all Messaging accounts in a business portfolio, and count only charged messages (not FEP messages). Each tier's lower rate applies to the messages within that tier. Counts reset monthly at 00:00 in the account's time zone. Since 1 Oct 2025, tier changes fire an `account_update` webhook (`VOLUME_BASED_PRICING_TIER_UPDATE`). [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Billing currencies: 16 as of 1 July 2026 (USD, AED, ARS, AUD, BRL, CLP, COP, EUR, GBP, IDR, INR, MXN, MYR, PEN, SAR, SGD). SAR's entry in Meta's currency table is dated 1 April 2026. "once selected, a currency cannot be changed", except through the Currency Migration APIs. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Authentication-international is a separate rate in certain markets. Meta's page names nine markets gaining it on 1 Oct 2026 (Bangladesh, Iraq, Kazakhstan, Kuwait, Morocco, Nepal, Oman, Sri Lanka, Ukraine). The fetched text does not list the existing markets or say whether Saudi Arabia is one. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing) Third-party sources imply Saudi Arabia has one: ChatMaxima lists SAR 0.2240, applying to "OTPs sent from a business registered outside Saudi Arabia to Saudi numbers" [ChatMaxima](https://chatmaxima.com/whatsapp-api-pricing/saudi-arabia/), and Msegat prices "International Authentication" to Saudi Arabia at 9 points against 3 points for local authentication [Msegat FAQ](https://msegat.com/en/faqs/).
- Marketing Messages API: from 2026 a business can set a maximum price per marketing message, and Meta charges that price or less. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Saudi rate history in Meta's changelog (direction only; the fetched text gives no values):
  - 1 Oct 2024: marketing rates updated.
  - 1 Feb 2025: authentication lowered.
  - 1 Oct 2025: utility and authentication lowered.
  - 1 Apr 2026: marketing raised.
  - 1 Oct 2026: marketing raised again, one of 40 rate updates that also covered Mexico, Pakistan, Peru, South Africa and the UAE.

  [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)
- Other rate changes, 2026 and announced (all from [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)):
  - 1 Jan 2026: Egypt and France marketing lower; India marketing higher; North America utility and authentication lower.
  - 1 Apr 2026: India auth-international higher; Pakistan utility and authentication higher; Turkey utility and authentication lower.
  - 1 Jul 2026: Hong Kong, Hungary, Qatar, Romania and Singapore utility and authentication higher; Italy, Spain and the UK marketing higher; Poland lower.
  - Announced for 1 Jan 2027: USD rates lower for India and Indonesia; Colombia utility, authentication and service higher.
- Rate cards are published per currency (CSV list rates, CSV volume tiers, PDF); the 1 Jan 2027 cards are .xlsx files. The same rates are on an interactive page. The CSV links themselves could not be extracted. [Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing), [WhatsApp platform pricing](https://business.whatsapp.com/products/platform-pricing#rates)

#### Saudi Arabia WhatsApp rates (effective 1 Oct 2026; third-party copy of Meta's SAR card)
- ChatMaxima, a BSP marketing page, says these per-message rates (excl. VAT) are "from Meta's official SAR rate card":

  | Category | SAR | USD |
  |---|---|---|
  | Marketing | 0.2159 | 0.0576 |
  | Utility | 0.0401 | 0.0107 |
  | Authentication | 0.0401 | 0.0107 |
  | Authentication-international | 0.2240 | not shown |
  | Service (beyond free tier) | 0.0401 | 0.0107 |

  [ChatMaxima](https://chatmaxima.com/whatsapp-api-pricing/saudi-arabia/)
- Utility and authentication volume-tier rates in SAR: list 0.0401; −5% 0.0381; −10% 0.0361; −15% 0.0341; −20% 0.0321; −25% 0.0301. The message counts needed to reach each tier are not shown. [ChatMaxima](https://chatmaxima.com/whatsapp-api-pricing/saudi-arabia/)
- ChatMaxima also says that without a payment method in Meta Billing Hub, service messages beyond the free 1,000 are not delivered. [ChatMaxima](https://chatmaxima.com/whatsapp-api-pricing/saudi-arabia/)
- Conflicting figures (snippet only; which of these pages said what is unclear): SAR 0.1877 marketing with SAR 0.0401 utility (no date), and a "July 2026" list giving Saudi marketing $0.0526 and utility $0.0112. [whautomate](https://whautomate.com/whatsapp-business-api-pricing-saudi-arabia), [useinvent](https://www.useinvent.com/whatsapp-pricing/saudi-arabia), [GoHighLevel changelog](https://ideas.gohighlevel.com/changelog/updated-whatsapp-per-message-pricing-effective-july-2026)
- The SAR/USD pairs above imply about 3.75 SAR per USD, and sent.dm uses 1 USD ≈ 3.75 SAR. [sent.dm](https://www.sent.dm/resources/saudi-arabia-sms-pricing)

#### Messaging limits and quality
- A new business portfolio can message 250 unique users per moving 24 hours. The tiers then rise to 2,000, 10,000, 100,000 and unlimited. [Meta messaging limits](https://developers.facebook.com/docs/whatsapp/messaging-limits)
- "Messaging limits are calculated and set at the business portfolio level and are shared by all business phone numbers within a portfolio." Elsewhere the page still says "your business phone number's messaging limit". [Meta messaging limits](https://developers.facebook.com/docs/whatsapp/messaging-limits)
- Only unique users messaged outside a customer service window count toward the limit. [Meta messaging limits](https://developers.facebook.com/docs/whatsapp/messaging-limits)
- Three ways to reach 2,000: verify the business; have the onboarding partner verify it; or send 2,000 messages outside service windows to unique users within 30 days using high-quality templates. Meta then reviews message quality before approving. [Meta messaging limits](https://developers.facebook.com/docs/whatsapp/messaging-limits)
- Above 2,000, Meta raises the limit one level within 6 hours when two conditions hold: quality is high across all numbers and templates, and at least half the current limit was used in the last 7 days. [Meta messaging limits](https://developers.facebook.com/docs/whatsapp/messaging-limits)
- API changes: `messaging_limit_tier` is deprecated in favour of `whatsapp_business_manager_messaging_limit`. The `max_daily_conversation_per_phone` webhook field applies to v23.0 and older until February 2026. The page gives no effective date for the portfolio-level model. [Meta messaging limits](https://developers.facebook.com/docs/whatsapp/messaging-limits)

#### Template categories, review and limits
- Every template must be categorized as authentication, marketing or utility, and the category sets the price. [Meta templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates)
- Templates are reviewed automatically when created or edited; "Review can take up to 24 hours." [Meta templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates)
- A template can be rejected for violating "one or more policies". Specific rejection reasons and the miscategorization/re-categorization rules are on separate pages that were not fetched. [Meta templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates)
- A template is paused "due to recurring negative feedback from customers, or low read-rates" and cannot be sent while paused. Quality shows as High, Medium, Low or pending, based on "usage, customer feedback, and engagement". [Meta templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates)
- Limits: 100 template creations per Messaging account per hour; 250 templates per Messaging account if the parent portfolio is unverified; up to 6,000 if it is verified and has an approved display name. [Meta templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates)

#### Multi-tenant onboarding on Meta (Tech Provider, Embedded Signup, coexistence)
- Embedded Signup is a Facebook Login for Business + JavaScript SDK flow. It collects business information, creates the WhatsApp assets and gives the partner's app access to them. The builder is available to apps owned by a business that "has accepted the Tech Provider terms or is a Solution Partner". [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup)
- Before onboarding customers, the app needs advanced access to `whatsapp_business_management` (account settings, templates) and `whatsapp_business_messaging` (phone numbers, sending and receiving). [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup)
- "Business customers onboarded via Embedded Signup own all of their WhatsApp assets." They keep full WhatsApp Manager access, which the partner "cannot restrict … in any way". [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup)
- The flow returns a code that the partner exchanges server-to-server for a business token. Tech Providers use business tokens exclusively; Solution Partners use a system-user token to share their credit line. [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup)
- Billing:
  - Solution Partners must hold a line of credit and share it with customers during onboarding.
  - Customers of Tech Providers and Tech Partners "must add a payment method to their Messaging account".
  - "Billing lives on the Messaging account, so each partner on a phone number bills separately."

  [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup)
- Onboarding cap: 10 new WhatsApp accounts per rolling 7 days, and every account a customer shares counts. The cap rises automatically to 200 after Business Verification, App Review and Access Verification; beyond that, apply to become a Meta Business Partner. [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup)
- Coexistence: numbers already on the WhatsApp Business app can be onboarded through a customized flow. Meta converts the existing account into a "backward-compatible Messaging account", shares it with the partner, and phone registration is skipped. Throughput limits, unsupported features and excluded countries are on a linked page that was not fetched. [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup)
- Embedded Signup v2 and v3 were deprecated on 15 Oct 2026, and sessions now run as v4. Meta is also splitting the WhatsApp Business Account into "WhatsApp accounts" and "Messaging accounts" (beta, no date given). [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup)

#### BSP fees and partner programs
- 360dialog WhatsApp API: €49 (Regular), €99 (Premium) or €500 (Scale) per number per month, plus Meta's fees. It claims "no markup on Meta fees" and "zero message markup". [360dialog pricing](https://www.360dialog.com/pricing)
- 360dialog Partner Platform (month-to-month):
  - Starter: €250/month + €49 per regular channel, 5 included.
  - Growth: €500 + €25 per channel, 10 included.
  - Premium: €1,000 + €15 per channel, 20 included.
  - Premium channel upgrade: +€50.

  It is marketed as managing "unlimited WhatsApp Business Accounts through one API" with "instant client provisioning". These are vendor claims; the page is dated 4 Dec 2026 and does not say who pays Meta. [360dialog pricing](https://www.360dialog.com/pricing)
- Twilio charges $0.005 per WhatsApp message, inbound or outbound, on top of Meta's fees, which it passes through. It adds $0.001 for messages that end in "Failed" (pricing as of Sept 2026). Its pricing page does not mention a Tech Provider/ISV program or the Senders API. [Twilio WhatsApp pricing](https://www.twilio.com/en-us/whatsapp/pricing)
- Msegat, a Saudi SMS aggregator, resells WhatsApp in prepaid points: local authentication and utility 3 points, marketing 8, international authentication to Saudi Arabia 9, and service 3 points after 1,000 free per number per month. The SAR value of a point is not stated. [Msegat FAQ](https://msegat.com/en/faqs/)
- Gupshup's Oct 2026 partner changelog returned HTTP 403. Unifonic, Gupshup and Infobip WhatsApp partner terms were not verified. [Gupshup changelog](https://partner-docs.gupshup.io/changelog/october-2026)

#### CST sender-name registration and SMS rules
- Background (2022, stale, snippet only): CITC (now CST) required bulk-SMS senders to register sender names in an electronic system. SMS from unregistered names would be stopped after a deadline extended to 30 Sep 2022, and registration goes through the sender's contracted SMS provider. [aleqtsad 1](https://www.aleqtsad.org/?p=197378), [aleqtsad 2](https://www.aleqtsad.org/?p=195553) SAMA told banks to contact their SMS providers quickly to finish registration. [SAMA Rulebook](https://www.rulebook.sama.gov.sa/en/node/9663)
- Primary texts that were found but could not be read here:
  - CITC's "تنظيمات الحد من الرسائل والمكالمات الاقتحامية" (regulations on limiting intrusive messages and calls, Governor decision 469); the fetch failed twice. [CITC PDF](https://regulations.citc.gov.sa/PublishedDocuments/GovernorApprovalDecision_469/4a114d65-afd3-4948-9f93-93f134baec76_%D8%AA%D9%86%D8%B8%D9%8A%D9%85%D8%A7%D8%AA%20%D8%A7%D9%84%D8%AD%D8%AF%20%D9%85%D9%86%20%D8%A7%D9%84%D8%B1%D8%B3%D8%A7%D8%A6%D9%84%20%D9%88%D8%A7%D9%84%D9%85%D9%83%D8%A7%D9%84%D9%85%D8%A7%D8%AA%20%D8%A7%D9%84%D8%A7%D9%82%D8%AA%D8%AD%D8%A7%D9%85%D9%8A%D8%A9.pdf)
  - "تنظيمات تقديم خدمات الرسائل القصيرة - 1443" (SMS services regulations, 1443 AH ≈ 2021–22); not opened. [Qanoniah](https://qanoniah.com/File/m9WMNVEaj5olRKx7eybYvQB6O-تنظيمات-تقديم-خدمات-الرسائل-القصيرة-1443)
  - A news headline (snippet only, date not seen) says CITC requires promotional messages to carry "AD-" after the sender name. [Al Watan](https://www.alwatan.com.sa/ampArticle/1038892)
- Jaber ("جابر") is described as "the official Saudi platform" for registering and verifying sender names under CST rules. [Msegat FAQ](https://msegat.com/en/faqs/)
- There are two name types: "whitelist" (notification and verification) and promotional, which must end in "AD" or "-AD". Names must be in English. One license can cover both types if the names are identical apart from the "AD-" tag. [Msegat FAQ](https://msegat.com/en/faqs/)
- Required documents (Msegat): [Msegat FAQ](https://msegat.com/en/faqs/)
  - Private sector: a Saudi CR that is still valid for at least two months.
  - The name must match the business name, or ownership must be proven (trademark certificate, municipal license, patent).
  - An authorization form certified by the Chamber of Commerce, with the company stamp, signature and logo.
  - Freelance work documents are not accepted.
  - Government entities: an authorization letter and a Saudi domain certificate.
  - Charities: a CR or HRSD licence, plus the letter and domain certificate.
- A third-party list of documents:
  - Local companies: CR (at least 2 months' validity), VAT certificate, Zakat certificate, Arabic delegation letter, and the authorized signatory's national ID.
  - International companies: NOC on letterhead, sender ID (3–11 alphanumeric characters), sample content, website, company name and a description of use.

  [sent.dm](https://www.sent.dm/resources/saudi-arabia-sms-pricing)
- Limit: up to five sender names per commercial registration. [Msegat FAQ](https://msegat.com/en/faqs/)
- Fees: Msegat sells a "sender name activation license" for SAR 230 a year (renewal SAR 230 a year) and describes it as a CST/CITC fee. If a name is rejected, the license fee is refunded "but its cost is not". [Msegat FAQ](https://msegat.com/en/faqs/) A third-party page says Unifonic charges SAR 299 a year and Plivo $25 one-off. [sent.dm](https://www.sent.dm/resources/saudi-arabia-sms-pricing)
- Portability: if the name is already verified on Jaber through another operator, the payment step can be skipped. [Msegat FAQ](https://msegat.com/en/faqs/)
- Timelines conflict:
  - 3–7 business days, excluding the submission day. [Msegat FAQ](https://msegat.com/en/faqs/)
  - 20 business days (local) or 10 business days (international). [sent.dm](https://www.sent.dm/resources/saudi-arabia-sms-pricing)
  - 2 weeks for Twilio's international pre-registration. [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms)
- Twilio is "unable to register Sender IDs on behalf of domestic brands based in Saudi Arabia or Qatar" because of a regulation prohibiting re-selling of domestic traffic. It does not support domestic pre-registration or dynamic sender IDs, and it requires a registered alphanumeric sender in Saudi Arabia. [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms)
- Promotional SMS must use a sender ending in "-AD" (e.g., "Twilio-AD"). Mixed use needs a separate promotion-only sender, and at Twilio a separate Account SID. [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms)
- Mobily has not supported promotional sender ID registration since April 2024 [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms). sent.dm concludes that promotional SMS reaches only STC and Zain subscribers [sent.dm](https://www.sent.dm/resources/saudi-arabia-sms-pricing).
- Sending hours conflict:
  - Twilio: "Promotional messages should only be sent between 09:00am and 08:00pm local time." [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms)
  - sent.dm: 9:00–20:00 (UTC+3), and transactional messages (OTP, alerts) may be sent 24/7. [sent.dm](https://www.sent.dm/resources/saudi-arabia-sms-pricing)
  - Msegat: advertising is prohibited from 9 PM to 9 AM, and campaigns sent then are held until the window opens. [Msegat FAQ](https://msegat.com/en/faqs/)
- Consent and opt-out: Twilio recommends prior opt-in (especially for marketing) and HELP/STOP-style keywords in the local language. This is best practice, not a CST citation. Numbers on the DND list are filtered. [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms) Recipients can also block promotional "AD" senders. [Msegat FAQ](https://msegat.com/en/faqs/)
- Content and route rules: [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms)
  - Blocked or prohibited: numeric sender IDs, URLs that are not allowlisted, shortened URLs, WhatsApp/LINE chat links, and phone numbers in the message body.
  - A message identical to a recent one is blocked.
  - Long codes, short codes and two-way SMS are not supported.

#### Saudi SMS providers: prices, encoding and API features
- Msegat prices SMS in prepaid points, 1 point per segment. Arabic up to 70 characters is 1 segment; longer Arabic messages use 67 characters per segment (71–134 = 2, 135–201 = 3). English is 160 characters, then 153 per segment. Spaces and link characters count. [Msegat FAQ](https://msegat.com/en/faqs/)
- Other Msegat pricing terms: [Msegat FAQ](https://msegat.com/en/faqs/)
  - Premium accounts pay 1.4 points per message for priority verification traffic.
  - International SMS costs 7 or 21 points.
  - Packages run from Bronze to Diamond, with no prices in the FAQ; a custom package starts at 200,000 points.
  - Balance is valid for one year. The free trial is 10 SMS, and the free API plan allows 10 messages a day.
  - The SAR value of a point is not stated.
- Msegat features: [Msegat FAQ](https://msegat.com/en/faqs/)
  - API documented at msegat.docs.apiary.io, with API keys issued from the dashboard.
  - Scheduled sends.
  - Delivery statuses: Delivered, Sent, Failed. Reports cover the last 72 hours and exports up to 6 months.
  - Plug-ins for WordPress, WooCommerce, OpenCart, Magento, Salla, Foodics and ExpandCart.
  - Delivery-report webhooks are not mentioned.
- Msegat multi-user: up to 3 extra Saudi mobile numbers (no international numbers) can access one account. No reseller or sub-account API is described beyond "authorized partners" who issue a reference number. [Msegat FAQ](https://msegat.com/en/faqs/)
- Snippet only (2025): Msegat costs about SAR 0.053 per SMS pay-as-you-go, and other Saudi gateways about SAR 0.045–0.056 per SMS. [WP SMS blog](https://wp-sms-website.pages.dev/blog/saudi-sms-gateway) (the page sits behind Cloudflare Access).
- International CPaaS prices to Saudi Arabia (sent.dm, updated 5 Oct 2025): [sent.dm](https://www.sent.dm/resources/saudi-arabia-sms-pricing)
  - Twilio: $0.1949 per SMS (≈SAR 0.73), "verified October 2025".
  - Plivo: $0.0070 in the table, but $0.08199 in the same page's FAQ.
  - Sinch $0.203 and Infobip $0.1536, both marked "contact provider".
  - STC domestic prepaid: about SAR 0.25–0.50, an approximate estimate.
  - Mobily and Zain business SMS prices are not given.
- Encoding: a Unicode SMS holds 70 characters, against 160 for GSM-7 [sent.dm](https://www.sent.dm/resources/saudi-arabia-sms-pricing). UCS-2 is supported for alphanumeric senders, and concatenation is supported but "may vary based on character encoding" [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms).

#### OTP delivery
- Msegat premium accounts give "top priority" to verification messages (1.4 points). Msegat claims an average delivery time of up to 3 seconds and rerouting through other operators on failure; these are vendor claims. [Msegat FAQ](https://msegat.com/en/faqs/)
- Deliverability risks for Saudi numbers: unregistered alphanumeric senders and numeric senders are blocked, identical repeated content is filtered, and URLs must be allowlisted [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms). International routes are said to deliver worse, but sent.dm's figures (95–99% local vs 90–95% international) are unsourced estimates [sent.dm](https://www.sent.dm/resources/saudi-arabia-sms-pricing).
- WhatsApp authentication to Saudi numbers costs SAR 0.0401 ($0.0107) domestic or SAR 0.2240 auth-international [ChatMaxima](https://chatmaxima.com/whatsapp-api-pricing/saudi-arabia/). Msegat prices local against international authentication at 3 against 9 points [Msegat FAQ](https://msegat.com/en/faqs/).
- Unifonic Authenticate/Verify, Taqnyat OTP and Twilio Verify pricing to Saudi numbers were not verified (see Gaps).

#### Multi-tenant support: verified vs not verified
- Per-tenant WABAs through Meta's Cloud API as a Tech Provider via Embedded Signup: **yes, confirmed**. The shop owns its assets, and onboarding is capped at 10, then 200, new accounts per week. [Meta Embedded Signup](https://developers.facebook.com/docs/whatsapp/embedded-signup)
- Per-tenant WABAs through the 360dialog Partner Platform: **yes, as a vendor claim** ("unlimited WhatsApp Business Accounts through one API"). The mechanics (Partner API, Embedded Signup) are not shown on the pricing page. [360dialog pricing](https://www.360dialog.com/pricing)
- Twilio:
  - WhatsApp ISV/Senders API: **not verified**. [Twilio WhatsApp pricing](https://www.twilio.com/en-us/whatsapp/pricing)
  - Per-tenant Saudi SMS sender IDs: **no**; Twilio cannot register them for domestic Saudi brands. [Twilio SA guidelines](https://www.twilio.com/en-us/guidelines/sa/sms)
- Msegat: per-tenant sender names are possible only as each shop's own CR-backed registration (at most 5 per CR). Its "sub-accounts" are just up to 3 extra login numbers, and no reseller API is documented in the FAQ. [Msegat FAQ](https://msegat.com/en/faqs/)
- Unifonic, Taqnyat, 4jawaly, OurSMS, Gupshup, Infobip and STC/Mobily/Zain: multi-tenant features (sub-accounts, reseller APIs, per-tenant senders or WABAs) **not verified**.

### Inferences
- **Recommended WhatsApp architecture.** PIXA becomes a Meta Tech Provider on the Cloud API, with no BSP in between. Through Embedded Signup v4, each shop creates and owns its business portfolio, WhatsApp account and number, and adds its own payment method (SAR billing). PIXA stores one business token per shop (e.g., in Supabase Vault) and receives all webhooks centrally in an Edge Function. PIXA then carries no Meta credit risk and pays no per-message BSP markup.
- **Prerequisites on PIXA's critical path:** Meta Business Verification, App Review for advanced access to both WhatsApp permissions, and Access Verification. Without them, onboarding stays capped at 10 new shop accounts per week.
- **BSP alternative.** A BSP partner platform is faster to start but costs more:
  - 360dialog's €49 per number per month equals roughly 5,000 Saudi utility messages at Meta's $0.0107 list price (assuming €1 ≈ $1.1). That is far more than a small shop's Meta fees.
  - Twilio's $0.005 per message adds about 47% to a $0.0107 utility message, and it also charges for customers' inbound replies.
- **Shop-controlled state.** Shops own their WhatsApp assets and PIXA cannot restrict them, so templates, quality and limits can change outside PIXA. PIXA should subscribe to template status, category and quality webhooks plus `account_update`, and re-create missing templates when needed.
- **Template set.** At onboarding, PIXA should create a standard Arabic and English set in each shop's Messaging account:
  - Utility templates: receipt, order confirmed, shipped, delivered, repair ready, payment link.
  - One authentication template.

  Utility templates must stay free of promotional wording, because marketing costs about 5.4× more (SAR 0.2159 vs 0.0401). Allow up to 24 hours for approval and use SMS until a template is approved.
- **Messaging limits.** A new shop portfolio can reach only 250 unique customers per 24 hours outside the service window. POS receipts to walk-in customers who have not messaged the shop count toward this. That is fine for receipts but tight for marketing. PIXA should push shops through business verification, or use the partner-verification path, to unlock 2,000.
- **No pooled discounts.** Volume tiers are counted per business portfolio. With one portfolio per shop, small shops will almost always pay list price, and PIXA cannot pool volume across shops.
- **Effect of the 1 Oct 2026 change.** Every receipt or status template is now billable even inside an open chat. Free-form replies cost about SAR 0.0401 each beyond 1,000 per number per month. PIXA needs per-shop usage metering and a cost display, since Meta bills the shop directly in the Tech Provider model.
- **Indicative cost per message.** WhatsApp figures are Meta list rates from 1 Oct 2026. Local SMS figures use a 2025 third-party estimate of SAR 0.045–0.056 per segment; verify with real quotes.

  | Use | SMS | WhatsApp |
  |---|---|---|
  | Arabic receipt, ~200 characters | 3 segments ≈ SAR 0.14–0.17 | utility ≈ SAR 0.040 |
  | Order status, 3 updates of ≤134 Arabic characters | 6 segments ≈ SAR 0.27–0.34 per order | ≈ SAR 0.12 per order |
  | OTP, ≤70 characters | 1 segment ≈ SAR 0.045–0.056 (Msegat premium route ×1.4); Twilio international ≈ SAR 0.73 | authentication ≈ SAR 0.040 domestic, or SAR 0.224 if auth-international applies |
  | Marketing | promotional ≈ SAR 0.05 per segment, but daytime only, "-AD" sender, may not reach Mobily subscribers | ≈ SAR 0.216 |
- **Auth-international risk.** If PIXA sends its own platform OTPs from a WhatsApp account owned by a non-Saudi legal entity, the SAR 0.2240 rate (about 5.6×) may apply. PIXA's and the shops' accounts should sit under Saudi entities. How Meta decides a business's location is unverified.
- **Msegat's WhatsApp resale.** If one Msegat point is worth about the SMS price (≈SAR 0.05, unverified), Msegat's 3-point WhatsApp utility costs ≈SAR 0.15, several times Meta's SAR 0.0401. Local aggregators' WhatsApp resale may carry heavy markups.
- **SMS aggregator.** Saudi-branded sender IDs require a CST-licensed local aggregator (Msegat, Taqnyat, Unifonic, 4jawaly, OurSMS and others), not Twilio. Twilio cites a regulation prohibiting re-selling of domestic traffic, so PIXA should get legal advice before bundling SMS credits into its subscription as a reseller.
- **Per-shop sender names.** Each one needs the shop's CR (valid at least 2 more months) and a Chamber-certified authorization letter. It costs about SAR 230–299 a year, takes 3–20 business days, must be in English, and a CR can hold at most five. PIXA should build an onboarding wizard that collects these documents, and offer a default PIXA-branded transactional sender while the shop's name is pending. Whether CST allows shop content under PIXA's name is unverified.
- **Shops without a CR.** Shops holding only freelance documents cannot register a sender name. They would need the shared sender or WhatsApp only.
- **SMS rules to enforce in code:**
  - Marketing only 09:00–20:00 Asia/Riyadh (the stricter of the conflicting sources), from an "-AD" sender, with recorded consent and opt-out handling.
  - Transactional messages and OTP can go 24/7.
  - No URL shorteners. Tracking links must use a PIXA-owned domain allowlisted with the aggregator.
  - No wa.me links or phone numbers in SMS bodies.
  - Never send byte-identical messages repeatedly.
- **OTP strategy.** Send OTPs first through a WhatsApp authentication template (cheaper when the account is Saudi). Fall back to SMS on a local premium route for numbers without WhatsApp or after a timeout.
- **Coexistence.** If it is available for Saudi numbers, shops could keep using the WhatsApp Business app on their existing number while PIXA sends through the API. That would be a large adoption win and is worth verifying early.
- **Currency.** Pick SAR when each shop's Messaging account is set up, since it cannot be changed later except through the migration API. Meta's rates exclude VAT.

### Gaps
- **Meta's Saudi rate card.** The CSV and PDF links were not exposed, so they could not be opened. The Saudi rates above come from ChatMaxima's copy, and the conflicting snippet figures (SAR 0.1877; $0.0526 / $0.0112) are unresolved. The message counts for Saudi volume tiers are unknown.
- **Auth-international for Saudi Arabia.** ChatMaxima and Msegat imply Saudi Arabia has this rate, but Meta's page does not confirm it. How Meta decides that a business is "outside" Saudi Arabia was not checked.
- **CST primary texts.** The intrusive-messages regulation (decision 469) failed to fetch twice (ECONNRESET), and the 1443 SMS services regulations were not opened. So these are unverified from the regulator itself:
  - consent rules, opt-out mechanics and deadlines, and penalties;
  - the exact promotional sending window (20:00 vs 21:00);
  - the Jaber platform's official URL and process;
  - any CST rule changes in 2024–2026.
- **Open legal questions.** Can a SaaS send under one shared sender name on behalf of many shops? Does PIXA reselling SMS require a licence? Both are unanswered.
- **Fee and timeline conflicts.** Sender-name fees (SAR 230 vs 299 a year) and approval times (3–7 vs 20 business days) disagree across sources. The SAR 230 figure is Msegat's description of a CST fee, not a CST document. A snippet claiming names must be 8 characters was not verified; sent.dm says 3–11 characters for international registrations.
- **Other SMS providers.** Prices and features (delivery-report webhooks, OTP APIs, sub-account/reseller APIs) for Unifonic, Taqnyat, 4jawaly, OurSMS and STC/Mobily/Zain business SMS were not verified. The session's web-search budget ran out mid-research, and the WP SMS comparison page is behind Cloudflare Access. Msegat's FAQ does not give the SAR value of a point.
- **OTP products.** Unifonic Authenticate/Verify, Taqnyat OTP and Twilio Verify, with their Saudi pricing and deliverability, were not verified.
- **BSP partner programs.** Unifonic, Gupshup (changelog returned 403), Infobip and Twilio (ISV/Senders API) were not verified. 360dialog's partner details are marketing claims from its pricing page.
- **Template details.** Categorization rules, common rejection reasons, Meta's automatic re-categorization policy and its 2025–2026 changes, and authentication-template constraints (OTP buttons, no URLs or media) are on linked pages that were not fetched.
- **Coexistence details.** Availability in Saudi Arabia, throughput and unsupported features were not fetched.
- **Messaging-limit dates.** Meta's page gives no effective dates for portfolio-level messaging limits or the 2,000 tier.
- **Mobily and "-AD".** Mobily dropped promotional "-AD" support in April 2024 (per Twilio). Whether that still holds in December 2026 is unknown.

## Shipping: carriers (Aramex, SMSA, SPL, Naqel, J&T, Redbox), aggregators (Torod, OTO, Shipox), COD, labels, tracking, and the National Address API

### Takeaway
The firmest rule, with a date attached, is about the national address. The Transport General Authority (TGA) said that from 1 Jan 2026 parcel carriers must refuse any shipment without one. Zid (Dec 2025) tells shipping partners to fail waybill creation when the short address is missing (4 letters + 4 digits, e.g. `RCTA4483`). So PIXA's checkout and shop onboarding must capture and validate it. SPL's National Address API offers free online registration. Every carrier checked (Aramex, SMSA, Naqel) gives out API credentials only for a merchant account held with that carrier. No aggregator (OTO, Torod) could be confirmed to offer a platform or sub-account program. The safest first design is therefore per-shop "bring your own account" behind a provider-neutral adapter, with COD paid by the carrier or aggregator straight to each shop's bank account. Not verified: SAR prices, COD fees and payout schedules, label formats, and anything on J&T, Redbox, Shipox or SPL's parcel service.

### Cited Findings
- Legend: **[F]** = page fetched and read on 2026-12-06. **[S]** = seen only in a search-result snippet or summary (page not opened, or the fetch failed). **[3P]** = third-party source, not the provider itself. Most carrier docs found are undated; treat undated PDFs as possibly stale.
- Research note: the session's shared WebSearch budget ran out partway through. Four planned searches (Redbox, J&T, Shipox, Torod COD) returned no results, so those providers have no findings below (see Gaps).

#### Regulation: national address on parcels (TGA, 2025–2026)
- [S] Sabq headline: "الهيئة العامة للنقل: منع تسلُّم الشحنات البريدية دون عنوان وطني يناير المُقبل" (TGA: postal shipments without a national address will not be accepted from next January). "Next January" implies the story ran in 2025. — [Sabq](https://sabq.org/article/OAfEKRl); duplicate at [Sabq](https://sabq.org/article/Nz-dWul)
- [S] Snippet wording: "ابتداءً من 1 يناير 2026م، سيتم إلزام شركات نقل الطرود بعدم تسلُّم أيّ شحناتٍ بريدية لا تتضمن العنوان الوطني" (from 1 Jan 2026, parcel-transport companies must not accept any postal shipment that lacks the national address). Stated aims: accuracy, faster delivery, fewer unnecessary calls between couriers and recipients. The direct fetch returned HTTP 403, so this wording comes from the search snippet. — [Sabq](https://sabq.org/article/OAfEKRl)
- [S] The same story also came up as result links from Okaz and Al-Watan; their pages were not opened. — [Okaz](https://www.okaz.com.sa/local/na/2226175), [Al-Watan](https://www.alwatan.com.sa/article/1175948)
- [S] Results in the same search said:
  - the national address can be obtained through Tawakkalna, Absher, SPL and Sehhaty;
  - the authority recommends using the short national address to receive shipments;
  - a Sabq explainer is titled "4 حروف.. 4 أرقام.. تساهم في وصول شحناتك حتى باب المنزل بسرعة ودقة" (4 letters, 4 digits get your shipments to your door quickly and accurately). — [Sabq](https://sabq.org/saudia/9y2j99ydv7)
- [S] DHL Express Saudi Arabia's Arabic FAQ says the short address is mandatory for every shipment where Saudi Arabia is the origin, destination or pickup location. — [DHL KSA FAQ](https://mydhl.express.dhl/sa/ar/help-and-support/faqs/shipping-online.html)
- [F] Zid partner docs (article dated 21 Dec 2025) quote: "In compliance with the Kingdom of Saudi Arabia's Logistics Mandate, all shipments within KSA must utilize the National Short Address" (example `RCTA4483`). The article names no regulator and gives no start date. — [Zid Partner Help](https://help-partner.zid.sa/en/articles/12981222-how-can-i-get-the-ksa-national-short-address)
- [S] iHerb publishes a customer help article titled "Saudi Post (SPL) National Address Short Code Explained" (title only seen), so cross-border retailers ask for the code too. — [iHerb](https://information.iherb.com/hc/en-us/articles/41136974163092-Saudi-Post-SPL-National-Address-Short-Code-Explained)
- [S] ZATCA's developer forum says ZATCA offers no API to validate a national address; lookups come from Saudi National Address (SPL). — [ZATCA community](https://zatca1.discourse.group/t/short-address-field-in-api/463)

#### National Address API (SPL / api.address.gov.sa)
- [F] SPL lists three API families — [SPL](https://splonline.com.sa/en/national-address-api/):
  - **Address API:** "offers multiple services to get the right address by using multiple search inputs" (phone number, geocode, free text, short address).
  - **Maps API:** "national address map engine for accurate address identification and navigation".
  - **Lookups API:** "updated list of KSA regions, cities and districts".
- [F] Operations listed on the same page — [SPL](https://splonline.com.sa/en/national-address-api/):
  - verify a national address;
  - get a national address from inputs such as the short address or a geographic location;
  - search for commercial services;
  - get the latest lists of cities, villages, desert areas and districts.
- [F] Access: developers "can register online and for free to start using the API". The page links to the portal at https://api.address.gov.sa/. It gives no prices, quotas, rate limits, eligibility rules (CR or individual) or response formats. The only date is a "© 2026" footer. — [SPL](https://splonline.com.sa/en/national-address-api/)
- [S] The portal home page ("Welcome to National Address APIs Portal") offers address search and address validation services. — [api.address.gov.sa](https://api.address.gov.sa/)
- [S] Endpoint "National Address By Short Address" returns full address details for a short-address code. Documented format: four English letters plus four digits, example `RAAA2919`. — [api.address.gov.sa](https://api.address.gov.sa/addressdataapi-NationalAddressByShortAddress)
- [S] Endpoint "Geocodes By Short Address" returns the latitude and longitude for a short address. Responses come as JSON or XML, in Arabic or English. — [api.address.gov.sa](https://api.address.gov.sa/addressdataapi-GeocodesByShortAddress)
- [S][3P] Commercial alternatives for short-code lookup:
  - Hudhud (a Saudi maps provider): shortcode lookup returns the full address and coordinates in Arabic and English. — [Hudhud docs](https://docs.hudhud.sa/api-reference/geocoding/shortcode-lookup)
  - HERE: its Geocoding API added Saudi short-address support. — [HERE](https://www.here.com/learn/blog/geocoding-short-address-sau)
  - OTO: exposes `POST /rest/v2/getNationalAddressFromShortCode`, which returns full national-address details. — [apis.io mirror of OTO](https://apis.io/apis/oto-global/oto-global-national-address-api/)

#### How platforms use the short address at checkout (Zid, Salla)
- [F] Zid field names: destination is `shipping.address.short_address`; origin (merchant pickup) is `inventory_address.short_address`. — [Zid Partner Help](https://help-partner.zid.sa/en/articles/12981222-how-can-i-get-the-ksa-national-short-address)
- [F] What Zid tells shipping partners — [Zid Partner Help](https://help-partner.zid.sa/en/articles/12981222-how-can-i-get-the-ksa-national-short-address):
  - The field is needed for AWB generation, delivery rates, compliance and sorting.
  - Read it from the `order.create` / `order.status.update` webhooks or the List/Retrieve Orders endpoints.
  - For a domestic shipment without it, fail AWB generation or return an error such as "Missing National Short Address". The article also mentions a dummy address as an option.
  - Partners may use the order's latitude/longitude to look up a missing short address.
- [F] Zid at checkout and onboarding — [Zid Partner Help](https://help-partner.zid.sa/en/articles/12981222-how-can-i-get-the-ksa-national-short-address):
  - Merchants are encouraged to turn on "Pin on Map" or "National Address Input" for KSA customers, which resolves the short address from map coordinates or user input.
  - Merchants can switch the requirement off, so some orders still lack a short address.
  - About 20% of active merchants had updated their warehouse location at the time of writing.
  - Zid warns merchants to fix missing addresses before they generate a label.
- [S] Salla has a help article "تجربة التاجر والعميل مع العنوان الوطني" (merchant and customer experience with the national address) under shipping basics. Its body could not be retrieved; the fetch returned only the help-center index. — [Salla Help](https://help.salla.sa/article/%D8%AA%D8%AC%D8%B1%D8%A8%D8%A9-%D8%A7%D9%84%D8%AA%D8%A7%D8%AC%D8%B1-%D9%88%D8%A7%D9%84%D8%B9%D9%85%D9%8A%D9%84-%D9%85%D8%B9-%D8%A7%D9%84%D8%B9%D9%86%D9%88%D8%A7%D9%86-%D8%A7%D9%84%D9%88%D8%B7%D9%86%D9%8A/l6406tvffx5riobpq4d8nzgb)

#### OTO (tryoto.com), aggregator
- [S] The official API reference is a Postman documentation site at apis.tryoto.com. — [apis.tryoto.com](https://apis.tryoto.com/view/metadata/UzBnr6go)
- [S] Production base URL is `https://api.tryoto.com`; a staging environment exists at `staging-api.tryoto.com` and can serve as a sandbox. — [OTO Help: How to Create a Webhook](https://help.tryoto.com/en/support/solutions/articles/150000200662-how-to-create-a-webhook), [apis.io mirror](https://apis.io/apis/oto-global/oto-global-webhook-api/)
- [S] Webhooks are managed at `/rest/v2/webhook` — [OTO Help: Webhook](https://help.tryoto.com/en/support/solutions/articles/150000213819-webhook):
  - `POST` creates one (target URL plus an optional event type);
  - `GET` lists all, or one with `?id=`;
  - `PUT` updates one by id;
  - `DELETE` removes one by id and returns a success flag and message.
- [S][3P] Event types in OTO's OpenAPI spec, as mirrored: `newOrders`, `orderStatus`, `shipmentError`, `walletTransaction`. `orderStatus` pushes on every order status change. — [apis.io mirror](https://apis.io/apis/oto-global/oto-global-webhook-api/)
- [S][3P] Auth is an HTTP Bearer token. — [API Evangelist mirror of OTO Orders API](https://apis.apievangelist.com/store/oto-global-orders-api/)
- [S][3P] Other mirrored API groups: Authorization, Customer Notifications, OTO FLEX, National Address. — [Authorization](https://apis.io/apis/oto-global/oto-global-authorization-api/), [Customer Notifications](https://apis.io/apis/oto-global/oto-global-customer-notifications-api/), [OTO FLEX](https://apis.io/apis/oto-global/oto-global-oto-flex-api/)
- [S] COD collection: the courier collects the COD amount from the customer in cash or by card terminal ("network device"). The amount goes to the seller's registered bank account. — [OTO support: How to collect COD amounts](https://tryoto-support.freshdesk.com/support/solutions/articles/150000185986-how-to-collect-cash-on-delivery-cod-amounts)
- [S] A COD wallet under Settings → Payments shows available and previously withdrawn COD amounts. — [OTO Help: COD Wallet](https://help.tryoto.com/en/support/solutions/articles/150000198517)
- [S] The COD transfer schedule depends on the merchant's package; a "Free and Starter Packages" tier is mentioned, but the actual timelines were not visible. The direct fetch on 2026-12-06 redirected to a Freshworks login page. — [OTO Help: COD Amount Transfer Schedule](https://help.tryoto.com/en/support/solutions/articles/150000202377-cod-amount-transfer-schedule-for-customers)
- [S][3P] Automation platforms list OTO connectors. — [Pipedream](https://pipedream.com/apps/oto.md), [Zapier](https://zapier.com/apps/webhook/integrations/oto)

#### Torod (torod.co), aggregator
- [S] Torod's help center says:
  - online stores or **multi-store platforms** can integrate by API to receive order and shipment information;
  - the integration is set up by contacting Torod;
  - tracking updates can arrive by API or by webhook.

  A direct fetch of the page on 2026-12-06 returned HTTP 404. — [Torod Help](https://help.torod.co/en/?p=53)
- [S][3P] A third-party API catalogue describes a "Torod SmartShip API": 3 endpoints, API-key auth through an `X-API-Key` header, host `api.torod.co` v1, create-order at `/orders`, rate limits not specified. This has not been checked against Torod's own docs. — [Jentic](https://jentic.com/apis/torod.co/torod)
- [S][3P] Zapier lists a Torod app with a create-order action. — [Zapier](https://zapier.com/es/apps/torod/integrations)

#### Shipox, aggregator
- No findings: not researched because the search budget ran out (see Gaps).

#### SMSA Express
- [F] Salla offers two SMSA modes — [Salla Help](https://help.salla.sa/en/article/direct-integration-with-smsa-express/a5sl5s3v2mfwhomnoof3b7lo):
  - **"SMSA via Salla discounted labels":** labels are managed inside Salla (platform-negotiated).
  - **Direct "own account":** the merchant's own SMSA account, managed in the SMSA portal.
- [F] Own-account setup — [Salla Help](https://help.salla.sa/en/article/direct-integration-with-smsa-express/a5sl5s3v2mfwhomnoof3b7lo):
  1. The merchant signs in to the SMSA portal with username and password and copies the **Production API key** ("a secure authentication key linked to your SMSA account").
  2. In Salla, "Connect using your own account" and paste the key.
  3. In the SMSA platform, use "Create New Webhook Request" with Salla's fixed, store-specific webhook URL as the endpoint. Without this, shipment statuses don't update automatically.
- [F] The same article does not cover COD, labels, pickup, returns, pricing, or CR/contract requirements. — [Salla Help](https://help.salla.sa/en/article/direct-integration-with-smsa-express/a5sl5s3v2mfwhomnoof3b7lo)
- [S][3P] SMSA's official API docs did not come up in search. Third-party trackers offer SMSA tracking through REST plus webhooks. — [AfterShip](https://www.aftership.com/carriers/smsa-express/api), [TrackingMore](https://www.trackingmore.com/ru/smsa-express-tracking-api)
- [S][3P] SMSA apps exist for BigCommerce and WooCommerce ("SMSA Shipping Official"); only titles were seen. — [BigCommerce](https://www.bigcommerce.com/apps/smsa-shipping/), [xpay directory](https://www.xpay.sh/directory/woocommerce/plugins/smsa-shipping-official/)

#### Aramex
- [S] Aramex's developer pages list these APIs — [Aramex Developers](https://www.aramex.com/developers/aramex-apis), [Aramex APIs (BH)](https://www.aramex.com/bh/en/developers-center/apis), [Shipping Services API manual (PDF, undated)](https://www.aramex.com/docs/default-source/resourses/resourcesdata/shipping-services-api-manual.pdf):
  - **Shipping Services API:** create shipments, print labels, schedule pickups, attach documents, plus address validation and country/city lookups;
  - **Rate Calculator API**;
  - **Shipments Tracking API**;
  - **Location Services API**.
- [S] No self-registration: you "need to have a valid username and account"; "Please contact your Aramex Representative to open an account". — [Aramex Developers](https://www.aramex.com/developers/aramex-apis), [Aramex APIs](https://www.aramex.com/ai/en/developers-solution-center/aramex-apis)
- [S][3P] Aramex issues separate sandbox and production credential sets: account number, username, password, account PIN, account entity. — [AfterShip guide](https://support.aftership.com/en/shipping/article/aramex-developer-guide-api-credentials-1chnt7t)
- [S][3P] Aramex is also available through ShipStation/ShipEngine; only the page title was seen. — [ShipStation docs](https://docs.shipstation.com/apis/shipengine/docs/carriers/aramex-from-shipengine)

#### Naqel Express
- [S] Naqel publishes API documentation (undated) covering waybill generation, waybill ranges, and After Sales Return (ASR) waybills: "The NAQEL Shipping API allows your system to communicate directly with our shipping and tracking systems over the internet." — [Naqel API documentation](https://naqelexpress.com/en/ae/pdfs/naqel-api-documentation), [Naqel APIs](https://naqelexpress.com/en/About/NaqelAPIs)
- [S] Naqel's Shopify and Magento plugins call the Create Waybill API to place the order and generate the waybill, then track with that waybill. — [Naqel Shopify app](https://naqelexpress.com/en/sa/pdfs/shopify-app), [Naqel Magento plugin](https://naqelexpress.com/ar/sa/pdfs/magento-plugin)
- [S][3P] Access needs a Naqel business account with API credentials (client ID, password, customer code) requested from Naqel. Unicommerce likewise says its credentials come from the Naqel team. — [Odoo app listing](https://apps.odoo.com/apps/modules/18.0/de_naqel_integration), [Unicommerce](https://support.unicommerce.com/index.php/knowledge-base/naqel_express/)
- [S][3P] ClickPost lists Naqel APIs for manifest and label generation, tracking, cancellation, and estimated delivery date (EDD). — [ClickPost](https://clickpost.ai/carrier-integration/naqel-express)
- [S][3P] The PHP SDK `naqel/sdk` wraps waybill creation, waybill retrieval by number, and sticker (label) printing as **PDF**. — [Packagist](https://packagist.org/packages/naqel/sdk)

#### SPL parcels, J&T Express KSA, Redbox lockers, AyMakan
- No findings: not researched because the search budget ran out (see Gaps). SPL appears above only as the National Address authority.

#### Multi-merchant / platform support: evidence summary
- **Torod** [S]: the only provider found that explicitly mentions **multi-store platforms** integrating by API. The mechanism (sub-accounts, white-label, master account) is not documented in what was seen. — [Torod Help](https://help.torod.co/en/?p=53)
- **OTO** [S]: built around individual merchant accounts. Each merchant has a COD wallet and a registered bank account, and webhooks include `newOrders` and `walletTransaction`. No platform, partner or sub-account program was found. — [OTO COD](https://tryoto-support.freshdesk.com/support/solutions/articles/150000185986-how-to-collect-cash-on-delivery-cod-amounts), [apis.io](https://apis.io/apis/oto-global/oto-global-webhook-api/)
- **SMSA** [F]: both models are live on Salla. The merchant can bring their own API key plus webhook, or use platform-negotiated discounted labels. — [Salla Help](https://help.salla.sa/en/article/direct-integration-with-smsa-express/a5sl5s3v2mfwhomnoof3b7lo)
- **Aramex, Naqel** [S/3P]: credentials are issued per customer account (Aramex account number/PIN/entity; Naqel client ID/customer code). No platform program was found. — [AfterShip guide](https://support.aftership.com/en/shipping/article/aramex-developer-guide-api-credentials-1chnt7t), [Odoo listing](https://apps.odoo.com/apps/modules/18.0/de_naqel_integration)
- **Zid as platform** [F]: carriers and aggregators plug in as partner apps that read the platform's order webhooks and APIs (including the short address) and generate the AWB. — [Zid Partner Help](https://help-partner.zid.sa/en/articles/12981222-how-can-i-get-the-ksa-national-short-address)
- **Shipox, J&T, Redbox, SPL parcels**: unknown.

### Inferences
These are reasoned conclusions for PIXA's design, not facts.

- **Treat the national address as a hard requirement for every shipped order.** This follows from the TGA 1 Jan 2026 rule plus Zid's "fail the AWB" guidance.
  - **Checkout (KSA delivery):** make the short address a required field. Normalize to uppercase with no spaces and check it against `^[A-Z]{4}[0-9]{4}$`. Offer "pin on map" as the fallback (Zid's pattern).
  - **Server side:** a Supabase Edge Function resolves the code through the SPL API and stores the full components plus latitude/longitude, cached per short address. If SPL is unreachable, accept the order flagged "unverified" (SPL's SLA and quotas are unknown).
  - **Shop onboarding:** require the shop's own origin short address before shipping can be turned on (Zid's `inventory_address.short_address`).
  - **Labels:** block label creation while an address is missing.
  - **Store-pickup orders** don't need a short address.
- **Put a provider-neutral adapter in front of every carrier.**
  - Interface: `createShipment`, `getLabel`, `cancel`, `track`, `getRates`, `createPickup`, `createReturn`.
  - Normalize statuses (created → picked_up → in_transit → out_for_delivery → delivered / failed / returned) and keep each provider's raw payload.
  - Build first against a mock adapter so the frontend can be prototyped before any contract is signed.
  - First real adapter: one aggregator (OTO's REST `/rest/v2/...` API, or Torod), once its platform terms are confirmed in sales talks.
  - Direct carriers (Aramex, SMSA, Naqel) come later, only for shops that already hold carrier contracts.
- **Default to "bring your own account" per shop.** This mirrors Salla's SMSA "own account" mode.
  - The shop opens its own aggregator or carrier account (KYC, CR and bank account sit with the provider) and pastes an API key into PIXA.
  - PIXA stores the key encrypted (e.g. Supabase Vault), keyed by tenant, and only Edge Functions read it, never the browser.
  - COD then flows from the provider straight to the shop's bank account (OTO's documented flow), so PIXA never holds customer cash.
  - Per-shop reconciliation can be built from provider wallet events (OTO `walletTransaction`) and remittance reports, matched to order IDs.
- **Defer the master-account model.** This is the "Salla discounted labels" approach: PIXA's own aggregator account serves all shops.
  - Upside: better rates and one-click onboarding.
  - Downside: PIXA would carry shipping charges, the carrier would remit COD to PIXA, and PIXA would owe each shop its payout. That needs a ledger, payouts, credit-risk handling (unpaid label fees), and probably a legal and regulatory review of holding third-party funds (not researched).
  - Liability for lost cash or parcels would also sit in PIXA's contract rather than the shop's.
- **Webhooks need one unguessable URL per tenant.** This mirrors Salla's fixed, store-specific SMSA webhook URL.
  - The receiver is a Supabase Edge Function.
  - It writes raw events first, then de-duplicates them (provider + shipment + status + timestamp) before updating order status and notifying the customer.
  - Keep a polling job for providers without push (Aramex only showed a Tracking API in the sources seen).
- **Prefer REST/JSON aggregator APIs over direct carrier APIs at first.** If a direct carrier API turns out to be SOAP/XML (not verified here), Deno can still post raw XML with `fetch`, but that adds work and fragile code.
- **Labels.** PDF is the only label format evidenced (the Naqel SDK). Plan to show and print the PDF from the browser. Many phone shops likely have only receipt printers, so A4/A6 PDF printing matters more than ZPL until formats are confirmed.
- **Phone shops' COD risk.** Phones are high-value, so COD orders mean large cash amounts and refusal risk. Plan per-shop COD caps, optional prepaid-only rules for expensive SKUs, and confirmation steps. Carrier COD limits and insurance or declared-value rules are unknown.
- **Phasing.**
  1. Store pickup, plus manual carrier and tracking-number entry with a tracking link (no integration needed).
  2. Short-address capture and validation.
  3. One aggregator adapter with webhooks and COD reconciliation.
  4. Returns through provider return waybills (Naqel has ASR waybills).
  5. Lockers and same-day delivery, only after they are researched.

### Gaps
- **Not researched (search budget ran out):** J&T Express KSA, Redbox smart lockers, Shipox, SPL as a parcel carrier (its e-commerce/shipping API), AyMakan, and Shiptag. Shiptag has an Arabic help article titled "الحصول على العنوان الوطني" (getting the national address) — [Shiptag](https://intercom.help/shiptag/ar/articles/13682296-الحصول-على-العنوان-الوطني) — so it looks like another Saudi shipping platform, but nothing about it was verified.
- **Prices:** no domestic SAR price, COD fee or label fee was verified for any carrier or aggregator.
- **COD payout cadence:** OTO's schedule exists but sits behind a login, and only the "Free and Starter Packages" tier name was seen. Torod's and the carriers' COD remittance timing and method are unknown. COD maximum amounts are unknown for all.
- **Labels:** formats (PDF vs ZPL) and sizes (4x6, A4, A6) are unverified except Naqel PDF via a third-party SDK. Aramex only says "print labels".
- **Pickup, rates, cancel, returns:** only Aramex (pickups, Rate Calculator), Naqel (cancellation, EDD, ASR return waybills) and OTO (webhooks) have even snippet-level evidence. Endpoint names and payloads were not seen.
- **Multi-merchant:** it is unconfirmed whether OTO, Torod or Shipox offer partner/platform accounts, per-shop sub-accounts, white-label, or OAuth-style merchant connection, and what their terms are. This needs direct sales or partnership enquiries.
- **Torod docs:** no official API reference was found. The help page returned 404 on fetch, and the API details come only from a third-party catalogue.
- **SMSA API:** official base URL, auth scheme details, label endpoints and sandbox availability were not found. Only the portal API-key and webhook flow (via Salla) is confirmed.
- **Aramex specifics:** the PDF manual (undated, possibly stale) was not read, so COD fields, label report formats and test endpoints are unverified.
- **National Address API:**
  - not found: prices, free-tier quotas, rate limits, whether a CR or company is required, and terms on caching or storing results;
  - exact endpoint names for reverse geocoding, verification, and building number / additional number / postal code fields are not confirmed;
  - api.address.gov.sa pages were seen only as snippets.
- **TGA mandate:**
  - The primary TGA announcement was not seen. Sabq returned 403, so the wording and date come from search snippets.
  - It is unclear whether "national address" means the 8-character short address specifically or any full national address.
  - Enforcement status as of Dec 2026, penalties, and any later amendments are unverified.
- **Salla's checkout handling** of the short address could not be read; the article body was not retrieved.
- **Account requirements:** CR, contract and minimum volume rules are unverified for all carriers. Aramex needs a representative-opened account; Naqel needs credentials from its team (third-party source); SMSA needs a portal account (CR/contract not stated).
- **Same-day delivery in Riyadh, Jeddah and Dammam,** and locker or pickup-point networks, were not researched.

## Accounting and e-commerce integrations Saudi merchants expect (Qoyod, Daftra, Wafeq, Zoho Books, Xero/QuickBooks; Salla and Zid)

### Takeaway
Salla and Zid both run OAuth 2 partner-app programmes built for one SaaS connecting many merchants. Salla requires "Easy Mode" for published apps, which means tokens are pushed to the app's webhook on `app.store.authorize`. Its access tokens last 14 days, its refresh tokens are single-use and last 1 month, and its rate limits depend on the merchant's Salla plan (120/360/720 requests per minute). Zid has per-location stock endpoints that map onto PIXA branches. Of the accounting tools, only Zoho Books was confirmed as OAuth-based (100 requests/min and 1,000–10,000 requests/day per organization, depending on plan). Qoyod and Wafeq use API keys issued per business. Daftra, Xero, QuickBooks Online, Odoo and the Foodics/Rewaa connector patterns could not be checked, because the shared web-search budget ran out (see Gaps).

### Cited Findings
_Legend: [fetched] = page read directly this session (Dec 2026); [snippet] = seen only in a search-result summary, page not opened (lower confidence)._

#### Salla: platform model YES (one OAuth partner app installed by each store)
- There are two OAuth modes. In **Easy Mode** (marked "Recommended"), Salla generates the access token and delivers it to the app's webhook URL on the `app.store.authorize` event. **Custom Mode** is a standard redirect to a callback URL with a `code` that the app exchanges at the token endpoint. The docs say "Easy Mode is the only way allowed for published apps on the Salla App Store", and Custom Mode is meant for testing (e.g., Postman). [fetched] — [Salla Docs: Authorization](https://docs.salla.dev/authorization.md)
- Token rules [fetched] — [Salla Docs: Authorization](https://docs.salla.dev/authorization.md):
  - "Access tokens expire after 2 weeks (14 days)".
  - "A refresh token lasts for 1 month" and needs the `offline_access` scope.
  - "Refresh tokens are single-use only". Using a refresh token twice invalidates the access token.
  - Parallel refresh requests can cause "complete authentication failure": Salla revokes all tokens and the merchant must reinstall the app. The docs recommend a mutex or lock around refresh.
  - The docs are inconsistent about the `expires` field: one place calls it a unix timestamp, another calls it seconds (example value 1209599).
- Endpoints and scopes [fetched] — [Salla Docs: Authorization](https://docs.salla.dev/authorization.md):
  - Authorize: `https://accounts.salla.sa/oauth2/auth`.
  - Token and refresh: `https://accounts.salla.sa/oauth2/token`.
  - User info: `https://accounts.salla.sa/oauth2/user/info`.
  - Install link: `https://s.salla.sa/apps/install/{app-id}`.
  - Merchant API base: `https://api.salla.dev/admin/v2/`, with `Authorization: Bearer`.
  - Scopes use a `resource.permission` pattern (e.g., `orders.read_write`, `products.read_write`, `settings.read`, `payments.read`) and are set per app in the Partners Portal.
  - Documented lifecycle events: `app.store.authorize`, `app.updated`, and `app.store.authorized` (sends new tokens after an update).
- Rate limits are "based on store plans" [fetched] — [Salla docs index](https://docs.salla.dev/llms.txt). The rate-limit page lists the following [snippet] — [Salla Docs: Rate Limiting](https://docs.salla.dev/421125m0):
  - Plus 120 req/min, Pro 360 req/min, Special 720 req/min.
  - All plans share a "leak" rate of 1 request per second.
  - Response headers: `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `Retry-After`, `X-RateLimit-Reset`.
  - The page's example header values (60/120/180) do not match the plan table.
- Webhooks cover orders, products, customers and shipments, with "Signature or Token" verification. "Conditional Webhooks" can filter payloads. [fetched, index only] — [Salla docs index](https://docs.salla.dev/llms.txt), [Webhooks](https://docs.salla.dev/webhooks.md), [Order events](https://docs.salla.dev/webhook-events/orders.md), [Product events](https://docs.salla.dev/webhook-events/products.md), [Invoice Created event](https://docs.salla.dev/webhook-events/invoice.md). The index lists these event groups (it shows counts, not event names):
  - 10 order events, 5 product events, 5 store events, 4 shipment events.
  - 2 category events and 2 special-offer events.
  - Customer, brand, abandoned-cart, customer-wallet and communication (SMS/email/WhatsApp) events.
  - An "Invoice Created" event, "triggered when order status is completed or restored".
- Merchant API sections [fetched, index only, partial] — [Salla docs index](https://docs.salla.dev/llms.txt), [Branches](https://docs.salla.dev/branches.md), [Pagination](https://docs.salla.dev/pagination.md), [Versioning](https://docs.salla.dev/versioning.md):
  - Products, Product Variants, Product Options and Option Values, Images, Tags, Digital Products.
  - Branches, Branches Allocations ("assign shipping companies to specific branches based on location"), Branch Delivery Zones.
  - Orders, Order Items, Order Status, Order Histories.
  - Customers, Customer Groups, Customer Wallet.
  - Pagination returns "up to 60 items per request".
  - Versioning is in the URI, and "new versions are introduced only for breaking changes". A changelog tracks deprecated endpoints.
  - No per-branch stock or multi-inventory page appeared in the part of the index that was read (about 100k of 199k characters).
- An Embedded SDK (session tokens, introspection, refresh) exists for apps embedded in the merchant dashboard. [fetched, index only] — [Salla Embedded SDK auth](https://docs.salla.dev/embedded-sdk/authentication.md)
- App Store commercial terms (revenue share, review) for apps were not in the part of the index that was read. "Revenue sharing" appears only on the theme-review page. [fetched, index only] — [Salla theme pre-launch review](https://docs.salla.dev/twilight-engine/prelaunch-review.md)
- Salla's help centre has an article on connecting a Salla store to Qoyod, so a Salla↔Qoyod order-to-accounting link exists. [snippet, title only] — [Salla Help: connect Salla store to Qoyod](https://help.salla.sa/en/article/connect-salla-store-to-qoyod/pp59vdmblbzyyu614zyiqomu)

#### Zid: platform model YES (OAuth partner apps, plus billing plans in the App Market)
- Authorization pages: "Authorization", "Public Apps OAuth Requirements", "OAuth Errors & Troubleshooting" and a "Zid Bridge Tool". Partner pages: Start Here, Build an app, Create your First App, "Justifying your scopes", App Management. [fetched, index only, titles only] — [Zid docs index](https://docs.zid.sa/llms.txt), [Authorization](https://docs.zid.sa/authorization.md), [Public Apps OAuth Requirements](https://docs.zid.sa/oauth-requirements.md)
- App Market pages: "Test your app before you submit" and "Submitting your app for review". Billing pages: "Plans and pricing", "Creating a plan", "Usage-based plans", "Private plans", "Changing a plan". These are titles only, with no commission figure. [fetched, index only] — [Zid docs index](https://docs.zid.sa/llms.txt), [Submit for review](https://docs.zid.sa/submit-app-for-review.md), [Usage-based plans](https://docs.zid.sa/usage-based-plans-2490913m0.md)
- A "Rate Limiting" page exists, but no values appear in the index. [fetched, index only] — [Zid Rate Limiting](https://docs.zid.sa/rate-limiting-644369m0.md)
- Inventory APIs [fetched, index only] — [Zid docs index](https://docs.zid.sa/llms.txt), [Update Product Stock for Location](https://docs.zid.sa/update-product-stock-for-location-14477202e0.md), [Bulk stock update](https://docs.zid.sa/bulk-update-product-stocks.md), [List Locations](https://docs.zid.sa/list-store-locations.md):
  - A Locations API to create, list, view and update store locations.
  - "Update Product Stock for Location" sets quantities per location, including infinite or limited stock.
  - "Bulk Update Product Stock Records" is the recommended call for multiple stocks.
  - Products have create/read/update/delete calls plus bulk update.
  - Creating variants turns a standalone product into a parent product.
  - Products can be imported from CSV or xlsx.
- Orders can be listed, viewed, created "on behalf of merchants", validated before creation, changed in status, and commented on. Customers can be listed, viewed, added, updated and imported. [fetched, index only] — [Zid docs index](https://docs.zid.sa/llms.txt), [Create Order](https://docs.zid.sa/create-order-20612055e0.md)
- Webhooks [fetched, index only] — [Zid docs index](https://docs.zid.sa/llms.txt), [Webhooks overview](https://docs.zid.sa/webhooks.md), [Product events](https://docs.zid.sa/webhook-events-product.md), [Webhook Health Tracking](https://docs.zid.sa/webhook-health-tracking-2197281m0.md):
  - Event pages exist for orders, products, abandoned carts, customers, product categories and app management.
  - There is **no inventory or stock event page** in the index.
  - Management APIs: list, create, delete (by ID, or all for a subscriber), Health Summary, Broken Webhooks, and Recover Broken Webhooks (updates outdated target URLs).
  - There is also a "Webhook Health Tracking" page.
- The partner help centre has a webhooks FAQ covering supported events, creating webhooks for an app, and the payload for each event. [snippet] — [Zid Partner Help: Webhooks](https://help-partner.zid.sa/en/collections/6647272-webhooks), [Payload per event](https://help-partner.zid.sa/en/articles/8486216-how-to-know-the-webhook-payload-for-each-event)

#### Qoyod: platform model NO OAuth found (API key per business)
- Qoyod's API page describes the following [snippet] — [Qoyod API service](https://qoyod.com/en/api-service):
  - A REST API with a v2.0 base path covering 19 accounting resources, including invoices, customers, inventory and journal entries. The official reference is at apidoc.qoyod.com.
  - Authentication is an API key in an `API-KEY` header, created in the business's general settings. Calls are limited to the key owner's accounting permissions.
  - The API is "free to all subscribers on paid plans" under a fair-use policy.
- A third-party listing says API integration is not in the Basic plan but is included in Pro and Advanced. This conflicts with "all paid plans" above. [snippet, third-party] — [TechYorker: Qoyod](https://techyorker.com/products/qoyod/)
- Jentic indexes 75 endpoints and notes that its OpenAPI spec gives no rate limits. Qoyod's "19 resources" probably counts something different. [snippet] — [Jentic: Qoyod API](https://jentic.com/apis/qoyod/qoyod)
- Unified-API coverage is immature: Apideck lists Qoyod as "on our radar" (not supported) and Unified.to lists it as Beta. Zapier has Qoyod integrations. [snippet] — [Apideck: Qoyod](https://www.apideck.com/accounting-software/qoyod), [Unified.to: Qoyod](https://unified.to/integrations/qoyod.md), [Zapier: Qoyod](https://zapier.com/apps/qoyod/integrations.md)

#### Wafeq (accounting API): API key per business; its separate ZATCA API supports platforms (see the e-invoicing section)
- The v1 REST API sits under `api.wafeq.com/v1/`. The API key is created in the dashboard (Developer → API Keys) and, according to Apideck, sent in the `Authorization` header. [snippet, third-party] — [Apideck: Wafeq API integration](https://apideck.com/blog/wafeq-api-integration). Wafeq's own ZATCA page shows an `Api-Key` header, so the exact header format is unconfirmed. [fetched] — [Wafeq ZATCA Phase 2](https://www.wafeq.com/en-sa/zatca-e-invoicing-phase-2)
- The standard invoicing API covers Phase 1 and countries without e-invoicing. Saudi Phase 2 goes through a separate ZATCA service. The standard API publishes **no webhook events**, so polling is suggested. [snippet, third-party] — [Apideck: Wafeq API integration](https://apideck.com/blog/wafeq-api-integration)
- Apideck lists Wafeq accounting as Beta. An unofficial Laravel package exists. [snippet] — [Apideck: Wafeq](https://developers.apideck.com/apis/accounting/wafeq), [Packagist: laravel-wafeq](https://packagist.org/packages/mohamedhabibwork/laravel-wafeq)

#### Zoho Books: platform model likely YES (OAuth 2, many organizations)
All findings in this subsection are from the same page [fetched] — [Zoho Books API v3 introduction](https://www.zoho.com/books/api/v3/introduction/).
- Authentication:
  - The auth header is `Authorization: Zoho-oauthtoken <token>`. Scopes look like `ZohoBooks.settings.READ`.
  - There are nine data-centre domains, including Saudi Arabia at `https://www.zohoapis.sa/books/`. Organizations outside .com must swap the domain.
  - Each organization has its own `organization_id`, which must be sent "with every API request". Organizations are found with `GET /organizations`.
- Rate limits:
  - 100 requests/min per organization.
  - Per day: Free 1,000; Standard 2,000; Professional 5,000; Premium, Elite and Ultimate 10,000.
  - Concurrency: Free 5; paid plans 10 (soft limit).
  - Over-limit calls return HTTP 429 with error codes 45 (daily), 44 (per-minute) or 1070 (concurrency).
- Resources and webhooks:
  - Resources include Invoices, Credit Notes, Items (with variants), Contacts, Customer Payments and Journals.
  - The intro page does not mention webhooks.

#### Daftra, Xero, QuickBooks Online, Odoo
- None of these could be checked this session (see Gaps).

#### Typical POS↔accounting connectors (Rewaa/Foodics↔Qoyod/Daftra/Zoho/Xero)
- The only connector evidence collected is the Salla↔Qoyod connection above. Whether connectors sync daily summaries or each invoice, and which system reports to ZATCA, could not be checked (see Gaps).

### Inferences
- **(Inference) Two onboarding shapes.**
  - **OAuth "install" flows:** Salla (App Store app in Easy Mode), Zid (OAuth app), and Zoho Books (OAuth with the `.sa` domain plus an organization picker).
  - **"Paste your API key" flows:** Qoyod and Wafeq. PIXA cannot request scopes for these; a tenant's key carries that user's full permissions.
  - **Storage:** PIXA needs one connection table per tenant storing provider, auth type, encrypted secrets (e.g., Supabase Vault), external IDs (Salla/Zid store ID, Zoho `organization_id`) and health status.
- **(Inference) Salla token refresh is a correctness hazard on stateless Edge Functions.** Refresh tokens are single-use, and parallel refreshes force a merchant reinstall. PIXA should refresh each merchant's token behind one lock (Postgres row lock or advisory lock, or one scheduled refresher) and do it well before day 14. Easy Mode delivers tokens only through PIXA's `app.store.authorize` webhook, so that endpoint must be idempotent and highly available. Custom Mode suits a development app only.
- **(Inference) Budget API calls per merchant.**
  - **Salla:** the limit depends on the merchant's Salla plan. A 1 request/second leak suggests about 60 requests/min sustained, with bursts up to 120/360/720; this reading of a leaky bucket is unverified. PIXA should push only stock changes, never full resyncs, and pace reconciliation (60 items per page, so about 50 calls per 3,000 SKUs).
  - **Zoho Books:** daily caps (Standard 2,000/day per organization) make one API call per POS receipt risky for busy multi-branch shops. A sensible default is daily or batched summary postings for B2C POS sales, with per-invoice sync for B2B invoices.
- **(Inference) Stock-sync design for serialized phones on quantity-only storefronts.**
  - PIXA is the source of truth for on-hand IMEI units.
  - Each sellable PIXA SKU (model + storage + colour + condition, never the IMEI) maps to a Salla or Zid product/variant ID in a mapping table.
  - PIXA publishes `available = in-stock IMEIs − reserved − safety buffer` to each channel.
  - Order webhooks create a reservation on the SKU. The actual IMEI is assigned at pick or fulfilment in PIXA, and cancellations release it.
  - For Zid, map PIXA branches to Zid locations and push stock per location.
  - For Salla, push the total quantity until per-branch stock is verified.
  - Reconcile orders and quantities periodically to catch missed webhooks. Zid's broken-webhook and recovery APIs can automate re-subscription. Zid has no stock webhook page, which reinforces PIXA as the stock owner.
- **(Inference) Avoid reporting the same sale to ZATCA twice.** Saudi accounting tools are themselves integrated with Phase 2 (confirmed for Wafeq; likely but unverified for Qoyod, Zoho and Daftra). If PIXA issues and reports the invoice, the accounting sync must post sales in a form that does not trigger a second ZATCA submission, such as journal entries, summaries, or invoices marked as issued elsewhere. This has to be confirmed for each provider. If a merchant's existing Salla store issues its own invoices (Salla has an "Invoice Created" event), PIXA should import those orders for stock only and not invoice them again.
- **(Inference) Build direct connectors.** Unified accounting APIs do not yet cover Qoyod (not supported, or Beta) or Wafeq (Beta). A sensible order is:
  1. Qoyod: simple API key, and Salla already links to it.
  2. Zoho Books: OAuth with the KSA domain.
  3. Wafeq and Daftra.
- **(Inference)** Zid's App Market supports usage-based and private plans, so PIXA could bill through Zid or keep billing in PIXA. Salla's app commercial terms are unknown.

### Gaps
- **Search budget ran out.** The per-turn WebSearch limit, which is shared with other agents, was used up after six searches. These items could not be researched:
  - Daftra API: authentication, limits, webhooks, Phase 2 status.
  - Xero, QuickBooks Online and Odoo: API access, partner programmes, limits, ZATCA status, app marketplaces.
  - Zoho Books Saudi edition: Phase 2 status and webhooks.
  - Connector patterns for Rewaa↔Qoyod and Foodics↔Qoyod/Daftra/Zoho/Xero: daily summary versus per-invoice sync, and which system reports to ZATCA.
- **Unchecked leads from model memory.** Do not cite these as fact:
  - Xero publishes per-tenant minute and daily limits and moved to tiered developer pricing in 2026.
  - Intuit runs an App Partner Program with metered API tiers.
  - Odoo has a Saudi localization with ZATCA e-invoicing. Its external API (XML-RPC/JSON-RPC, plus a newer JSON API in recent versions) depends on the hosting plan for Odoo Online.
  - Zid's Merchant API uses two tokens (an authorization bearer token plus a manager token).
  - Salla has a merchant-side ZATCA e-invoice feature.
- **Salla:**
  - The rate-limit numbers come only from a snippet and contradict the page's own header examples.
  - Not visible (the index was only partly read): event names (e.g., whether product quantity or low-stock events exist), product quantity/SKU endpoints, per-branch or multi-inventory stock, public vs private app types, the app review process, and App Store commission.
- **Zid:** only page titles were seen. OAuth token types and lifetimes, rate-limit values, App Market commission, and whether stock changes fire webhooks are unknown.
- **Qoyod:**
  - apidoc.qoyod.com was not opened.
  - Rate limits, webhooks and Phase 2 status are unconfirmed.
  - Which plans include the API is contradictory (all paid plans vs Pro/Advanced only).

## E-invoicing middleware: ZATCA-integrated providers and APIs SaaS vendors use instead of building Phase 2

### Takeaway
ZATCA's Wave 25 was announced 24 July 2026 by Decision No. 1448-99-238. It brings Phase 2 to taxpayers whose taxable turnover exceeded SAR 187,500 in any year from 2022 to 2025, with compliance from 1 February 2027. That probably covers almost every VAT-registered phone shop PIXA will onboard (inference). Saudi API-first middleware now offers platform models that let one SaaS onboard many VAT numbers or EGS units:
- **Wafeq ZATCA API:** "connected accounts", free sandbox, custom live pricing (no public prices).
- **SAG ZATCA API:** says "unlimited EGS units per integration" (from a snippet only).

Global vendors (ClearTax, EDICOM, Sovos and others) and the ZATCA technical specs themselves could not be checked this session. ZATCA does publish a non-binding "Solution Providers Directory" of Phase 1- and Phase 2-qualified providers, but its entries load dynamically and were not captured.

### Cited Findings
_Legend: [fetched] = page read directly this session; [snippet] = search-result summary only (lower confidence)._

#### Phase 2 rollout status (as of Dec 2026)
- **Wave 25** [fetched] — [EY Tax News, 10 Aug 2026](https://taxnews.ey.com/news/2026-1705-saudi-arabia-announces-25th-wave-of-phase-2-e-invoicing-integration):
  - It covers "taxable turnover exceeding … SAR 187,500 (approximately US$50,000)" in calendar year 2022, 2023, 2024 or 2025. This is the first wave to count 2025 revenue.
  - Taxpayers should comply "starting from 1 February 2027".
  - ZATCA announced the criteria on 24 July 2026, under Decision No. (1448-99-238) published in the Official Gazette.
  - ZATCA "will notify the affected taxpayers" so they can link their systems to the Fatoora platform.
  - Taxpayers outside the first 25 waves should watch for later waves, so more waves are implied.
- **Earlier waves** [fetched] — [EY Tax News](https://taxnews.ey.com/news/2026-1705-saudi-arabia-announces-25th-wave-of-phase-2-e-invoicing-integration):
  - Wave 23: turnover over SAR 750,000 in 2022, 2023 or 2024, integrating between 1 January and 31 March 2026.
  - Wave 24: turnover over SAR 375,000, integrating between 1 April and 30 June 2026.
- **Sources disagree on some details:**
  - One guide dates the Wave 25 announcement to September 2026, not 24 July. [snippet] — [Saudi Compliance Institute](https://saudicomplianceinstitute.com/en/blogs/news/zatca-wave-25-e-invoicing-fatoora-integration-guide)
  - Some guides give 1 April 2026 as the Wave 24 start, while ZATCA's wording is "no later than 30 June 2026". [snippet] — [Tarleaks](https://tarleaks.com/blog/zatca-phase-2-integration-waves/)
  - Wave 25 is "due 1 February 2027". [snippet] — [Kaidolab](https://kaidolab.com/blog/zatca-phase-2-waves-2026/)
  - A check in October 2026 found no wave beyond Wave 25. [snippet] — [einvoice.global](https://www.einvoice.global/news/saudi-arabia)

#### ZATCA official developer resources and Solution Providers Directory (fetched by the coordinator, 2026-12-06)
- ZATCA's "Systems Developers" page links to two resources; its footer says it was last updated 10 Aug 2026. — [ZATCA Systems Developers](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/Pages/default.aspx), [Technical requirements & specifications](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/Pages/TechnicalRequirementsSpec.aspx), [Developer portal](https://sandbox.zatca.gov.sa/) [fetched; index pages only]
  - "Technical requirements & specifications", which in turn lists "E-Invoice specifications" and "Security requirements" (no versions shown).
  - The "E-Invoicing Developer Portal" at sandbox.zatca.gov.sa.
- ZATCA publishes a "Solution Providers Directory" of providers who have "passed ZATCA's qualification process". Each is tagged Phase 1 (Generation) or Phase 2 (Integration) qualified, and providers apply through a link on the page. — [ZATCA Solution Providers Directory](https://zatca.gov.sa/en/E-Invoicing/SolutionProviders/Pages/SolutionProvidersDirectory.aspx) [fetched]
- The directory's disclaimers: — [ZATCA Solution Providers Directory](https://zatca.gov.sa/en/E-Invoicing/SolutionProviders/Pages/SolutionProvidersDirectory.aspx) [fetched]
  - It is "a guiding list (non-legally binding to taxpayers)".
  - It is "not considered as an approval by ZATCA of the e-solutions provided by the solution providers".
  - "ZATCA shall not bear any liability arising from publishing this list".
  - Taxpayers may use any provider, because ZATCA "considers any taxpayer who meets the requirements to be compliant."

  The entries load dynamically, so names and counts were not captured.

#### Phase 2 mechanics as vendors and the community describe them (no ZATCA primary page was read)
- Wafeq describes its Phase 2 service as follows [fetched] — [Wafeq ZATCA Phase 2](https://www.wafeq.com/en-sa/zatca-e-invoicing-phase-2):
  - It validates invoices against ZATCA rules.
  - It generates **UBL 2.1 XML** and signs it with the **device's certificate**.
  - **B2B standard invoices are cleared in real time**, and the cleared invoice comes back in the same call.
  - **B2C simplified invoices are reported "within 24 hours"**, while signing and the QR code happen immediately.
  - It produces the QR code and a customisable **PDF/A-3**.
  - It handles invoices, **credit notes and debit notes**.
  - It "registers your devices with ZATCA".
- The Fatoora Developer Community forum describes separate **simulation** and **production** base URLs on the Fatoora gateway. Onboarding is split into compliance and CSID steps, and the core APIs are clearance and reporting. The post is about 1,200 days old (around 2023), so it is **possibly stale**. [snippet] — [Fatoora Developer Community: E-Invoicing API endpoints](https://zatca1.discourse.group/t/e-invoicing-api-endpoints/487)
- Open-source multi-tenant builds returned by search include the following. Each description is from a snippet, and matching descriptions to repos is not confirmed. Sources: [abdul-mohsen/zatca_integration](https://github.com/abdul-mohsen/zatca_integration), [ashique19/zatca](https://github.com/ashique19/zatca), [mmrtonmoybd/zatca-einvoice](https://github.com/mmrtonmoybd/zatca-einvoice), [3bdoo11/invocore-saas](https://github.com/3bdoo11/invocore-saas).
  - A **Go daemon** that looks up tenants in a master database and **registers each branch separately with ZATCA**. Each tenant has its own environment setting (sandbox, simulation or production). It handles B2B clearance and B2C reporting.
  - A **Laravel 13 + Livewire 3** multi-tenant foundation. It uses one database with a tenant ID, background jobs for **submission retries** and **CSID renewal reminders**, and a README warning to check all cryptographic, XML and API behaviour against the ZATCA developer portal.
  - A **Laravel 12 + Filament 4** multi-company app with bilingual PDFs and Fatoora QR codes.
  - A "white-label multi-tenant e-invoicing" SaaS.

#### Saudi API-first middleware (platform or multi-tenant capability flagged)
- **Wafeq ZATCA API: platform model YES** [fetched] — [Wafeq ZATCA Phase 2](https://www.wafeq.com/en-sa/zatca-e-invoicing-phase-2):
  - Endpoints:
    - Submit: `POST https://api.wafeq.com/v1/zatca/invoices/report/` with an `Api-Key` header, `Accept: application/json; version=v1` and `X-ZATCA-Environment: production`.
    - Onboard a customer: `POST /v1/zatca/connected-accounts/` with name, address and VAT number.
    - Report on a customer's behalf: add the `X-ZATCA-Connected-Account-Id` header ("white-labeled").
  - The response contains `reference`, `status` (e.g., `"REPORTED"`), `reported_ts`, `qr_code_data` and `document`.
  - It supports one-by-one or bulk reporting, multiple branches, and VAT-group members.
  - Testing in the Fatoora simulation is free ("Free in Sandbox – pay only when you go live").
  - Live pricing is not published. The Enterprise tier is "Custom", on an "Annual contract" with a "yearly document allowance", and allows "Many VAT numbers, VAT groups and connected accounts".
  - The page does not cover hash-chain handling, CSID mechanics, archiving, retries or data residency. It names no SLA and makes no claim of ZATCA accreditation.
  - Marketing claims (unverified): a "SOC 2 Type II" badge, "18,000+ companies", "works with any ERP", and "scaling to millions of documents".
- **SAG ZATCA API: platform model claimed** — aimed at software vendors, with "an unlimited number of invoice generation devices (EGS) within the same integration", which SAG says suits multi-client and multi-branch systems. No price was seen. [snippet] — [SAG ZATCA API](https://sag.sa/en/products/sag-zatca-api)
- **"ZATCA Services" (zatca.co):** a private vendor, not the tax authority (zatca.gov.sa), despite the domain name. It offers a cloud SaaS or deployment on your own server. [snippet] — [zatca.co](https://www.zatca.co/)

#### Global middleware vendors (ClearTax, EDICOM, Sovos, Pagero, Avalara, SEEBURGER, Taxilla, Comarch)
- None of these could be checked this session (see Gaps).

### Inferences
- **(Inference) Phase 2 is required from launch, not a later roadmap item.** Wave 24 (over SAR 375k) was due by 30 June 2026, and Wave 25 (over SAR 187.5k) applies from 1 February 2027. Any VAT-registered shop that moves to PIXA in 2027 will need compliant invoices from its first sale. PIXA's POS and its hosted online store should each act as the e-invoice issuer (EGS).
- **(Inference) Track every EGS unit as its own record, and send its invoices one at a time.** Open-source designs register each branch separately, and Wafeq supports multiple branches.
  - PIXA should keep an EGS registry per tenant and branch (or per terminal). Each entry holds its own credentials or certificate, invoice counter and previous-invoice hash.
  - Submissions for one EGS should go through a single ordered queue. Concurrent Edge Function invocations could otherwise break the hash chain.
- **(Inference) Buy first, but keep the option to build.**
  - A platform middleware (Wafeq connected accounts, or SAG's unlimited EGS) handles UBL generation, signing, QR, PDF/A-3, clearance and reporting, and keeps up with ZATCA spec changes.
  - PIXA should keep its own provider-neutral invoice model behind an adapter, so it can change vendors or bring signing in-house later.
  - Written quotes are needed, because neither vendor publishes live prices.
  - Selection checklist:
    - API onboarding of many VAT numbers and EGS units, including the OTP step.
    - Credit and debit notes, for returns and trade-ins.
    - Idempotency keys and status webhooks.
    - PDF/A-3 and archiving.
    - Data residency in Saudi Arabia.
    - Pricing per document versus per EGS unit.
    - Behaviour when ZATCA is down, and an SLA.
- **(Inference) Building in-house on Deno is non-trivial.**
  - Phase 2 needs canonicalised XML signatures and ECDSA. Widely used SDKs use the secp256k1 curve (not verified this session).
  - Browser and Deno WebCrypto do not support secp256k1, so PIXA would need a third-party crypto library and extensive testing in ZATCA's simulation environment.
  - Most open-source references are PHP/Laravel or Go, not TypeScript.
- **(Inference) Plan for the POS going offline.** Wafeq signs and creates the QR immediately but allows B2C reporting within 24 hours. If signing happens on a server, an offline POS cannot print a compliant stamped receipt. PIXA must either require connectivity at checkout, with a defined fallback, or sign on the device. Reporting can then be queued and retried within the 24-hour window.
- **(Inference) Exactly one system must issue each invoice.** That issuer is PIXA (or its middleware) for POS and PIXA-hosted online sales. Sales imported from a merchant's own Salla/Zid store, and sales pushed to accounting tools, must not be reported a second time (see the accounting section).
- **(Inference) Use ZATCA's directory to shortlist vendors, and consider getting PIXA listed.** Prefer middleware listed as Phase 2 (Integration) qualified. If PIXA builds or white-labels Phase 2 itself, a Phase 2 listing would reassure shops, though ZATCA says the list is non-binding and not an approval.

### Gaps
- **No ZATCA primary source was read this session.** Everything below comes only from Wafeq's page and from community or GitHub snippets:
  - 24-hour B2C reporting and real-time B2B clearance.
  - UBL 2.1.
  - Cryptographic stamp, QR TLV fields, previous-invoice hash (PIH) and invoice counter (ICV).
  - CSID onboarding per EGS with an OTP from the Fatoora portal, compliance CSID versus production CSID, and CSID validity and renewal.
  - Offline rules and the archiving period.

  These should be verified against ZATCA's e-invoicing technical specifications and the Fatoora developer portal and SDK on zatca.gov.sa.
- **Wave 25 window:** the end date is not in the EY article. The announcement date is disputed (24 July per EY, September 2026 per one guide). It is unknown whether Wave 26 or later was announced after October 2026.
- **VAT thresholds:** registration thresholds (mandatory versus voluntary) were not checked this session, so "Wave 25 covers essentially all VAT-registered shops" is an inference.
- **Global vendors:** capabilities, platform or multi-tenant support, and pricing for ClearTax KSA, EDICOM, Sovos, Pagero, Avalara, SEEBURGER, Taxilla and Comarch were not checked, because the search budget ran out.
- **Other Saudi providers:** API-first providers beyond Wafeq, SAG and zatca.co were not found.
- **ZATCA provider list and 2025–2026 changes:** the qualified-provider directory exists (see findings), but its entries were not captured because the list loads dynamically: names, count, and which providers offer APIs or middleware. Also not checked:
  - The criteria and process for PIXA itself to apply for a Phase 2 listing (the application page was not read).
  - Any 2025–2026 solution-provider registration programme.
  - Data-residency rules.
  - New technical-spec versions.
- **Salla's open-source ZATCA package (PHP):** its existence and scope were not checked this session (from model memory only).
- **Pricing:** no public prices for Wafeq (live or Enterprise) or SAG. SAG's details come only from a search snippet.

## Identity: Nafath and other KYC options for verifying a merchant at onboarding or a used-phone seller

### Takeaway
The most concrete, documented Saudi options come from Elm. **Yaqeen** checks the identity data of a business's customers, employees and applicants in real time against the National Information Center (NIC) and Saudi Post. The **Electronic Authenticator** confirms that a mobile number belongs to a person, using the Absher-registered numbers held by NIC. A **Rowad** package sells NIC-backed customer verification to startups and SMEs through Monshaat. Commercial KYC vendors such as uqudo offer Saudi ID document checks with "National Citizen Registry verification", liveness and AML screening, with in-Kingdom hosting on request. How a private SaaS integrates **Nafath** (eligibility, process, price) could not be verified: its site was unreachable and the web-search budget was used up. The Ministry of Commerce's **Wathq** API portal (commercial-registration data for checking businesses) exists, but its catalogue and prices could not be read.

### Cited Findings
_All pages fetched 2026-12-06 by the coordinator. [fetched] = page read directly; [title] = only the page title or a link label was visible._

#### Elm: Yaqeen, Electronic Authenticator, Natheer, Rowad package
- **Yaqeen (يقين)** [fetched] — [Elm security products](http://elm.sa/ar/our-business/digital-products/Pages/security-products.aspx)
  - Verifies the identity data of anyone with an official relationship to the subscriber (customers, visitors, employees, applicants), "within the limits of information privacy allowed for viewing" ("ضمن حدود خصوصية المعلومات المسموح الاطلاع عليها").
  - Works "through an electronic link with data held by the National Information Center" ("بالارتباط الإلكتروني مع البيانات الموجودة في مركز المعلومات الوطني"), checking NIC and Saudi Post in real time.
  - Target customers: banks and insurers, government bodies, health facilities, aviation and "other establishments".
  - Sold as subscription packages sized to each client. The page does not say whether access is by API or web portal.
- **Electronic Authenticator (الموثّق الإلكتروني)** [fetched] — [Elm security products](http://elm.sa/ar/our-business/digital-products/Pages/security-products.aspx)
  - Sends a verification code to the user's mobile number "based on their mobile phone numbers" ("بناءً على أرقام هواتفهم المتنقلة") as registered through Absher with NIC.
  - Its stated purpose is to reduce human error and tampering when data is entered.
  - Target customers and access method are not stated (a product-profile PDF is linked).
- **Natheer (نذير)** [fetched] — [Elm security products](http://elm.sa/ar/our-business/digital-products/Pages/security-products.aspx)
  - Sends "real-time updates" ("تحديثات لحظية") when the records of people a business deals with change, for example a death, final exit, or a cancelled exit visa.
  - Data sources: NIC, GOSI and Saudi Post.
- **Rowad Package Initiative (مبادرة باقة روّاد)** [fetched] — [Elm security products](http://elm.sa/ar/our-business/digital-products/Pages/security-products.aspx)
  - Helps startups and small businesses with "the process of verifying their individual customers' data" ("عملية التحقق من بيانات عملائهم الأفراد").
  - Uses an electronic link to NIC databases at SDAIA.
  - Offered as a subscription package through a Monshaat (SME authority) initiative, with the service site at mazaya.monshaat.gov.sa.
- Elm's Arabic home page lists Yaqeen under "Security products". On Elm's product pages, **Nafath** appears only as a related-product link label, with no description. — [Elm home](http://elm.sa/ar/Pages/default.aspx), [Elm security products](http://elm.sa/ar/our-business/digital-products/Pages/security-products.aspx) [fetched / title]

#### Commercial KYC vendor example: uqudo
- uqudo's Saudi page — [uqudo Saudi Arabia](https://uqudo.com/saudi-arabia-kyc-aml-services/) [fetched]:
  - Supported documents: National ID, passport and driving licence; "we offer National Citizen Registry verification for ID cards".
  - Passive liveness detection, and sanctions/PEP/adverse-media screening.
  - "We work with our clients to help them achieve compliance with Saudi Central Bank regulations on KYC/AML", and "Assistance with data protection compliance under the Personal Data Protection Law". This is described as help with compliance, not a certification.
  - In-Kingdom hosting is "Available upon request to address data residency requirements".
  - The page does not mention Iqama, NFC reading of Saudi IDs, Nafath or Yakeen.
- uqudo in general — [uqudo](https://uqudo.com/) [fetched]:
  - Web SDK, mobile SDK and an API.
  - NFC verification of "156+ passport types and national ID cards across 22 countries" (countries not named).
  - "Verify identities directly against official government databases in supported countries".
  - Screening against "1,700+ global sanctions lists".
  - In-country hosting: public cloud in 2–3 weeks, private cloud or on-premise in 6–8 weeks.
  - No public pricing ("Flexible Commercial Models").

#### Business verification (merchant onboarding)
- The Ministry of Commerce's Wathq platform presents itself as "Wathq - API Portal". developer.wathq.sa returned "Access Restricted" to automated fetching, and wathq.sa returned only its title, so its products and prices are unverified. — [Wathq](https://wathq.sa/), [Wathq developer portal](https://developer.wathq.sa/) [title]
- Other PIXA integrations already check each shop's business documents. Saudi SMS sender-name registration requires a commercial registration (CR) valid for at least two more months and a Chamber-certified authorization letter, and freelance documents are not accepted. — [Msegat FAQ](https://msegat.com/en/faqs/) (see the Messaging section)
- Moyasar's merchant activation goes through a sales review of business details and store policies. — [Moyasar](https://moyasar.com/en/) (see the Online payments section)

### Inferences
- **(Inference) Merchant onboarding (KYB) can stay light inside PIXA.** PIXA sells subscriptions and should not hold shop funds (see the payments section). The regulated KYC for each shop is therefore done by the providers it signs up with: the payment gateway, Tabby/Tamara, the SMS aggregator for sender names, and Meta business verification for WhatsApp. PIXA's onboarding should collect and store once:
  - CR number and CR document (or freelance certificate);
  - VAT number;
  - the owner's national ID;
  - the shop's national short address and IBAN letter.

  PIXA can then pre-fill and track each provider's application. Automated CR lookup through Wathq is a later improvement, once its access terms are known.
- **(Inference) Used-phone purchases (the shop buys a device from an individual), by assurance level:**
  1. Manual capture of the seller's ID number, a photo of the ID and the device IMEI, plus a signed declaration. No API; the shop carries the evidence.
  2. An OTP to the seller's mobile (SMS or WhatsApp authentication template). This proves the seller holds the number, not who they are.
  3. Elm's Electronic Authenticator. It ties the mobile number to the ID registered in Absher at NIC, which is strong evidence that the seller is the person named on the ID.
  4. Yaqeen. It checks the ID number and personal data against NIC. Yaqeen is sold for people with an "official relationship" to the subscriber, so it is unclear whether PIXA can subscribe once on behalf of all its shops or each shop must subscribe itself. This needs Elm's confirmation and a PDPL review.
  5. Nafath login or approval in the Nafath app: the highest assurance, with no document handling. Its availability to a private SaaS is unverified (see Gaps).
  6. A commercial KYC SDK (uqudo or similar): document scan + liveness + "National Citizen Registry verification", on the web or Android. Pricing is through sales.

  The Rowad package through Monshaat may be the cheapest entry to NIC-backed checks for a startup; its eligibility and price are unknown.
- **(Inference) Treat ID numbers and ID images as sensitive personal data.** Collect only what is needed, encrypt it (for example Supabase Vault or column encryption), restrict it to owner/manager roles, set a retention period tied to the legal requirement for used-device purchases, and show consent text at capture. If a KYC vendor is used, prefer in-Kingdom hosting (uqudo offers it on request). The PDPL specifics were not researched here.

### Gaps
- **Nafath:** not verified. iam.gov.sa returned ECONNRESET (possibly geo-restricted), and the web-search budget was used up. Unknown:
  - which private-sector entities may integrate;
  - the onboarding route (Elm, NIC or SDAIA agreement), price and SLA;
  - the technical flow.

  An unverified lead from model memory (do not cite as fact): private entities reportedly integrate through an Elm-hosted Nafath API with app credentials. The user confirms a displayed number in the Nafath app, and the result comes back by callback or token.
- **Yaqeen, Electronic Authenticator and Rowad:** API or portal technicals, pricing, onboarding requirements, and whether a multi-tenant SaaS may subscribe for its customers' customers are not stated on Elm's page. developer.elm.sa returned HTTP 503.
- **Wathq:** API catalogue, pricing and eligibility could not be read ("Access Restricted").
- **Other KYC vendors not researched:** Sumsub, Focal by Mozn, IDnow and Onfido. Also not researched: account-ownership verification through open banking (Lean, Tarabut) for checking a shop's IBAN.
- **Used-phone regulations:** any legal requirement for shops to record a used-phone seller's ID, IMEI or invoice (Ministry of Commerce, police or CST device rules) was not researched here. It is an adjacent topic, and it sets the retention period and the evidence level needed.

