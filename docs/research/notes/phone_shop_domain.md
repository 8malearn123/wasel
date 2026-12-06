# Phone-shop and repair-shop software: serialized devices (IMEI), trade-ins, repairs, warranty, and Saudi specifics (state as of December 2026)

## 1. How do leading products model serialized devices: IMEI/serial capture at receiving and sale, dual-SIM (two IMEIs), storage/colour variants, condition grades, and per-unit history?

### Takeaway
All the serious products split a handset into a catalogue item (the "serialized product") and one unit row per physical device, keyed by IMEI or serial. The unit is created at goods receipt (GRN or purchase-order check-in), picked explicitly at sale, and carries its own cost, price, supplier, warranty, condition, status and an append-only history. None of the Western products documents IMEI2, network-lock status or a structured cosmetic/functional grade as built-in fields. Shops push these into free text or custom attributes, so PIXA can win here by making them first-class.

### Cited Findings
**RepairDesk** (help centre, revamped serialized-inventory article, current 2025–26)
- Each serial stores the IMEI or serial number, plus colour, size, warranty duration and condition. It also has its own cost price and retail price, a supplier, and a serial-specific description. Tenants can add their own fields (Text Field, Dropdown or Checkbox) under Serials tab > Action > Manage Custom Attributes. Labels can print macros such as `{{serial_condition}}`, `{{serial_color}}` and `{{custom_attributes}}` — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- Network or carrier status and storage are **not** built-in serial fields, so they would need custom attributes — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- For traceability, each serial records the purchase date, supplier, PO number, buyer, invoice number, sale date, cost and sale price — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- **At receiving:** staff turn on the "Serialized Inventory" toggle on the product. Serials can then be created automatically, by range, or manually. Adding serials while creating a Goods Received Note (GRN) marks the product as serialized automatically. Excel bulk import and export are available, and a "Serials Creation Pending" filter flags products whose on-hand quantity has no serials yet — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- **At sale:** the POS shows a "Select Serial" option. Each selected serial becomes its own invoice line with its own price, tax and warranty, and staff are prompted before checkout if no serial was chosen — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- **Serial statuses:**
  - On Hand
  - Sold
  - Pending Refurbishment (via Action > Create Refurbishment Ticket)
  - In Transit, then Transferred (via Inventory > Transfer Inventory, where serials can be scanned)
  - Depreciated (when stock is decreased)
  - Lost (serials not scanned in Inventory Count > Count Serials)
  - In RMA (via a warranty claim's "Add to RMA")
  - Faulty (via a warranty-claim refund with "Mark as Faulty")
  — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- Each serial has a **non-editable History** pop-up that records each change and the user who made it. History search covers "Products and Variants", so variants exist in RepairDesk — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- On-hand quantity must equal the number of serials. A mismatch leaves gaps in the records and can block sales and reordering. When the retail price of a serialized product changes, staff are asked whether to push it to all on-hand serials — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- Serial numbers can be printed on customer invoices to support warranty claims (older knowledge-base article) — [RepairDesk KB: Managing Serialized Inventory](https://help.repairdesk.co/knowledgebase/articles/930741)

**RepairShopr (now maintained by Syncro)**
- A "Serialized" checkbox is set per product. After that, quantity can't be edited directly; serials are managed as "Product Instances". Serialization is **one-way**: "If you make a product serialized you can not later mark the product as FALSE" — [RepairShopr KB: Inventory](https://repair.uservoice.com/knowledgebase/articles/1934851-inventory)
- At purchase-order check-in, "Manage Serials" scans serials in. Staff can scan fewer than ordered, and quantity rises only by the number scanned. "Auto-Generate" fills blank serials with random 15-digit numbers for items that have no maker serial — [RepairShopr KB: Inventory](https://repair.uservoice.com/knowledgebase/articles/1934851-inventory); [RepairShopr blog: auto-generate serial numbers](https://www.repairshopr.com/blog/posts/feature-release-auto-generate-serial-numbers-within-repairshopr) (undated)
- Batch tracking from purchase orders ties each instance to its vendor. Condition is a **free-text** field (for example "New" or "Used"). There are **no variants**: you must duplicate the item for each size. Price fields are Price Cost, Price Retail and an optional Price Wholesale, and the costing method isn't documented. A serialized line shows quantity 0 until a serial is chosen — [RepairShopr KB: Inventory](https://repair.uservoice.com/knowledgebase/articles/1934851-inventory)
- RepairShopr's docs now live on the Syncro domain (docs.syncromsp.com redirects to docs.syncrosecure.com) — [Syncro docs: Customer Purchases](https://docs.syncrosecure.com/imported/customer-purchases). A Capterra reviewer says the vendor is "more focused on their MSP product Syncro" — [Capterra: RepairShopr reviews](https://www.capterra.com/p/133945/RepairShopr/reviews/)

**Orderry**
- Serial accounting is turned on when the product is posted (received). The serial can come from the product, be generated from a template set on Settings > Warehouses, or be typed manually. Serials may contain digits and Latin letters — [Orderry: Why you need product inventory serialization](https://help.orderry.com/en/articles/9134344-why-you-need-product-inventory-serialization); [Orderry help 9134242](https://help.orderry.com/en/articles/9134242)
- Each unit has a "product unit passport". It holds the shipment date and number, every transfer (with destination and the employee who started it), the outcome (written off, added to an order, or sold), and the supplier, so the unit can be returned to that supplier — [Orderry: serialization](https://help.orderry.com/en/articles/9134344-why-you-need-product-inventory-serialization)
- A unit's **cost and warranty come from its specific shipment**: two shipments of the same product can have different purchase prices and warranty periods. Non-serial stock is written off FIFO — [Orderry: serialization](https://help.orderry.com/en/articles/9134344-why-you-need-product-inventory-serialization)
- Turning on serialization writes off the existing non-serial balance and reposts it to the same warehouse with serial numbers attached — [Orderry help 9134242](https://help.orderry.com/en/articles/9134242)

**CellSmart POS (US wireless retail)**
- Claims to record each device's IMEI for inventory control, warranty management and trade-in processing (vendor marketing) — [CellSmart: IMEI tracking software](https://www.cellsmartpos.com/blog/imei-tracking-inventory-management-software)
- In April 2024 it launched built-in IMEI verification that returns warranty dates, carrier information, blacklist status and purchase dates. It is described as "fast and free", with more than 100,000 IMEIs verified so far; the data provider is not named — [PRWeb, 15 Apr 2024](https://www.prweb.com/releases/cellsmart-pos-debuts-exclusive-imei-verification-for-phone-retailers-and-repair-businesses-at-gadget-repair-expo-302116172.html)

**Arabic/Gulf products**
- **Daftra (دفترة)** mobile-shop page:
  - Tracks devices by serial number ("تتبع الأجهزة برقم السيريال") and stock "by quantity or serial number"
  - Shares stock across one to ten or more branches
  - Offers a desktop POS that works offline
  - Claims ZATCA Phase-2 e-invoicing compliance
  — [Daftra: برنامج إدارة محلات الجوالات](https://www.daftra.com/برنامج-إدارة-محلات-الجوالات)
- **Qoyod (قيود)**, a Saudi accounting product, pitches repair invoicing where the IMEI or model is written in the invoice description field. That is text, not unit-level inventory (from a search summary; page not opened in full) — [Qoyod: mobile repair accounting](https://www.qoyod.com/fields/accounting-software-for-mobile-repair/)

**IMEI and dual-SIM facts**
- An IMEI is 15 digits: an 8-digit Type Allocation Code (identifies the model), a 6-digit serial and a Luhn check digit — [Wikipedia: IMEI](https://en.wikipedia.org/wiki/International_Mobile_Equipment_Identity)
- Mobily describes the IMEI as a unique 15-digit code that can be shown by dialling `*#06#` — [Mobily: Block lost or stolen phone](https://mobily.com.sa/web/en/personal/services/free-services/sa-free-services/block-lost-or-stolen-phone)
- Dual-SIM phones usually have two IMEIs, one per SIM slot — [Wikipedia: Dual SIM](https://en.wikipedia.org/wiki/Dual_SIM); [Sony Xperia help](https://helpguide.sony.net/mobile/xperia-xz3/v1/en/contents/finding-the-imei-number(s)-of-your-device.html)
- On Pixel phones, IMEI 1 is usually paired with the first SIM used to set up the phone — [Google Pixel help](https://support.google.com/pixelphone/answer/10402530)
- Not every dual-SIM phone has two IMEIs; it depends on the device architecture, and GSMA TS.37 covers both cases. This vendor blog recommends capturing both IMEIs, checking both against blacklists, and storing both on **one** stock record so IMEI2 doesn't create a second unit — [NSYS Group: What is IMEI2](https://nsysgroup.com/blog/what-is-imei2/) (vendor content)

**Condition grading standards**
- CTIA, the US wireless industry association, published the first Wireless Device Grading Scales in early 2019. V2.0 (2021) added tablets. **V5.1 was published on 10 June 2026** and "provides guidance for mapping wholesale market device condition grading criteria into direct-to-consumer relatable terms". It covers cosmetic criteria, standardized functional testing, battery-health requirements and genuine-parts declarations, and it is voluntary — [PR Newswire: CTIA v5.1, 10 Jun 2026](https://www.prnewswire.com/news-releases/ctia-publishes-wireless-device-grading-standard-in-support-of-greater-transparency-for-pre-owned-devices-302796919.html); [TelecomTV: CTIA standard, 2019](https://www.telecomtv.com/content/devices/ctia-establishes-industry-standard-for-grading-pre-owned-wireless-devices-34026/)
- Secondary-market schemes grade cosmetic condition and function separately, with letter cosmetic grades and numeric functional grades. The A/B/C labels used in shops are an informal convention — [B-Stock: universal condition codes](https://bstock.com/blog/universal-condition-codes-for-the-mobile-secondary-market/) (secondary source; I did not verify the exact grade definitions)
- Phonecheck reports a grade together with battery, cosmetic and diagnostic results in its Device History Report — [Phonecheck: Device History Report](https://www.phonecheck.com/device-history-report)

### Inferences
- **Core entities:**
  - `catalog_item`: kind (device / accessory / part / service), tracking (serialized or quantity), costing (specific identification or weighted average).
  - `item_variant`: storage, colour, model/region code, plus a flag for whether the variant has two IMEIs.
  - `device_unit`: one row per physical handset.
  - RepairShopr's lack of variants, which forces duplicate items, is an anti-pattern. Keep storage and colour on the variant and keep grade on the unit, so used stock doesn't explode into SKUs. Allow a price matrix of variant × grade for used and refurbished stock.
- **`device_unit` key fields:**
  - A surrogate primary key. Never use the IMEI as the key, because units can come back through returns or trade-ins.
  - `imei1`: 15 digits, Luhn-validated, unique per tenant among active units.
  - `imei2`: nullable, with the same validation, unique, and never equal to any `imei1`.
  - `serial_no` for Wi-Fi-only devices and accessories, and optionally `eid`.
  - `condition_class`: new / open-box / used / refurbished.
  - Grades: `cosmetic_grade` (tenant-configurable A–D), `functional_result` or grade, `battery_health_pct`, and a genuine-parts flag or note (all CTIA dimensions).
  - Lock checks: FMI, FRP, MDM, carrier lock, blocklist and finance, each with the provider, report ID and time checked.
  - Where it is: `branch_id` and `status`.
  - Where it came from: `source_type` (GRN, trade-in, customer return, transfer-in, opening balance), `source_doc_id`, and `supplier_id` or `seller_customer_id`.
  - Money: `unit_cost` (specific identification) plus a separate capitalized refurbishment cost, and `list_price` (VAT-inclusive).
  - Warranty: `supplier_warranty_until` and `customer_warranty_until`.
  - Sale: `sold_invoice_line_id` and `customer_id`.
  - Taken together, this is the union of what RepairDesk, Orderry and RepairShopr store, plus the gaps they leave.
- **Unit lifecycle (one state machine):**
  - Main path: expected or in transit → on hand → reserved (online order, special order, deposit) → sold.
  - A return goes from sold back to on hand, or to faulty.
  - Refurbishment: on hand → in refurb → on hand.
  - Supplier RMA: on hand or faulty → RMA pending → RMA sent → replaced (close this unit and create the replacement unit) / repaired (back to on hand) / credited (written off).
  - Stock-take and adjustments: lost or written off, with the reason and evidence.
  - Transfers: in transit between branches.
  - RepairDesk's status set covers almost all of this. Add "reserved" and "in repair", which RepairDesk lacks.
- **History:** record every transition in an append-only `device_unit_event` table (type, from and to status, branch, document reference, user, cost change, time). This mirrors RepairDesk's non-editable history and Orderry's unit passport.
- **Quantity:** derive on-hand quantity for serialized variants from unit rows instead of storing it separately. That makes RepairDesk's quantity/serial mismatch impossible.
- **Receiving screen:** a scan loop per unit that checks the Luhn digit, auto-suggests the model from the TAC, asks for IMEI2 when the variant has two, allows partial receipt, and blocks duplicates across branches.
- **Sale screen:** scanning any IMEI (IMEI1 or IMEI2) resolves straight to the unit and its price. Each unit is its own invoice line with its own warranty, as in RepairDesk.
- **Costing:** PIXA's costing split (specific identification for devices, weighted average for accessories and parts) matches what the products do. Orderry uses per-shipment cost for serial units and FIFO for non-serial stock; RepairDesk was criticised in older reviews for lacking FIFO. Make "unit cost = purchase cost + capitalized refurbishment" explicit.
- **Counting:** run serial counts as count sessions that compare expected units with scanned units and require variance resolution, rather than silently marking unscanned units as Lost as RepairDesk does.

### Gaps
- RepairQ and mHelpDesk don't publish how they model serialized units. mHelpDesk is a field-service product for HVAC, contractors and similar trades, not phone retail — [App Store: mHelpDesk](https://apps.apple.com/us/app/id1120307262); [G2: mHelpDesk features](https://www.g2.com/products/mhelpdesk/features).
- None of the vendors documents IMEI2 as a field, IMEI Luhn validation, eSIM EID capture, or TAC-based model lookup.
- I couldn't open the CTIA v5.1 PDF, so the exact cosmetic and functional grade definitions and the consumer-term mapping are unverified.

## 2. Trade-in and buy-back: intake checks, seller ID, grading and pricing, refurbishment, resale, cost recording, and trade-in credit as a tender

### Takeaway
Products model a trade-in as a **purchase from a customer**: "Trade-In/BuyBack" in RepairDesk, "Customer Purchases" in RepairShopr/Syncro, "buy or trade at POS" in RepairQ. The shop pays out in cash, as store credit, or as credit towards the same sale. The device then goes either straight into serialized stock or into a refurbishment ticket whose parts and labour are added to the unit's cost. Lock and blacklist checks come from third parties (Phonecheck, GSMA Device Check, CheckMEND) and are rarely built in. In Saudi Arabia the VAT margin scheme currently covers only used cars, so a resold used phone carries 15% VAT on its full selling price.

### Cited Findings
**Workflows in the products**
- RepairDesk's trade-in guide (11 Oct 2024) lists these steps:
  1. Keep a price list for quick quotes, and ask for proof of purchase for newer models.
  2. Inspect for scratches, dents and cracks; test camera, speakers and battery; check for overheating; take multiple photos.
  3. "Copy the seller's ID" and record the IMEI.
  4. Offer a fair value.
  5. Pay by cheque marked as not cashable at cheque-cashing agencies (US anti-fraud practice).
  6. Refurbish and resell.

  The guide does not mention blacklist, iCloud or FRP checks — [RepairDesk blog: How to handle phone trade-ins](https://blog.repairdesk.co/?p=12512)
- RepairDesk POS BuyBack: staff search for the customer or toggle "walk-in", then "Purchase Now" opens a payment-method pop-up. The website BuyBack widget gives instant quotes from preset buy prices and creates a lead under Trade-In. Marking the lead "purchased" adds the device to inventory for refurbishment. A "Walk-In Charges" setting is added to the device price: the article's example is a $400 device with a $100 walk-in charge, so the shop pays $500 — [RepairDesk: BuyBack widget](https://help.repairdesk.co/portal/en/kb/articles/buy-and-sell-pre-owned-devices-using-buyback-widget)
- Completed buybacks in Reusely, a buyback-platform partner, sync to RepairDesk, where a refurbishment ticket can then be created — [RepairDesk: Reusely integration](https://help.repairdesk.co/portal/en/kb/articles/reusely-integration-with-repairdesk)
- **Trade-in as credit:** when buying a trade-in in RepairDesk, staff can choose "store credits" in the payments pop-up. Credit can be redeemed at checkout for "part or all of a purchase". Each customer has a balance and a history in the customer portal. Credits can be voided, and if the invoice that issued credit is refunded, the credit is deducted. A Store Credits report lists every transaction — [RepairDesk: How to use store credits](https://help.repairdesk.co/portal/en/kb/articles/how-to-use-store-credits-in-repairdesk-25-3-2025)
- RepairDesk's Trade In Report shows the purchase cost price, any refurbishment expense, the total of the two, and profit per item (article dated about January 2025) — [RepairDesk: Trade In Report](https://help.repairdesk.co/portal/en/kb/articles/trade-in-report-28-1-2025-1)
- To refurbish, staff select an On Hand serial and choose Action > Create Refurbishment Ticket, which moves it to "Pending Refurbishment" — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- **RepairShopr/Syncro "Customer Purchases"** (docs migrated and marked "not verified"):
  - Status flow: "Estimate" → "Product Created" → "Added to Inventory" (sell as-is) or "Waiting on Refurb" → "Completed".
  - Optional Customer Identification, with the suggestion to attach an image of the customer's ID or the device.
  - Pay Out records the payment method.
  - Choosing the **Store Credit** payment method records the amount as customer credit usable on later invoices.
  - A purchase receipt PDF can be printed.

  — [Syncro docs: Customer Purchases](https://docs.syncrosecure.com/imported/customer-purchases)
- In RepairShopr refurbs, parts and inventory added to a refurb are removed from stock and the item's cost rises to reflect them. Completing the refurb returns the item to inventory; deleting it sends the item back to Customer Purchases — [RepairShopr KB: Inventory](https://repair.uservoice.com/knowledgebase/articles/1934851-inventory)
- An older, undated RepairShopr UserVoice request says Customer Purchases could **not** give store credit, allocate the payment to an outstanding invoice, or buy back an existing asset. Store credit was later rebuilt "to be more like a payment", with debit and credit entries — [RepairShopr UserVoice: customer purchase module](https://repair.uservoice.com/forums/165658-general/suggestions/11150670-add-significant-functionality-to-customer-purchase); [RepairShopr blog: store credit updates](https://www.repairshopr.com/blog/posts/feature-friday-store-credit-updates)
- **RepairQ:**
  - Buy or trade at the POS, "paying out either cash or credit"
  - Capture waivers and track state and municipal requirements
  - Add trade-ins to inventory, refurbish them, track COGS, and report on trade-in program health

  — [RepairQ POS](https://repairq.io/pos)
- CellSmart says its POS can assess trade-in value, record the details, and apply credit to a new purchase in the same system (vendor marketing) — [CellSmart: cell phone store software](https://cellsmartpos.com/blog/cell-phone-store-software)

**Intake checks (third-party services)**
- **Phonecheck checks at intake, before payment:**
  - Find My iPhone and Apple ID locks
  - Google FRP
  - MDM enrollment (survives a factory reset)
  - SIM and carrier locks
  - Carrier finance status (unpaid balances)
  - Lost or stolen blacklist status from Verizon, T-Mobile and AT&T

  Results go into the Device History Report, which stays with the device through erasure and listing — [Phonecheck: lock detection](https://www.phonecheck.com/lock-detection). A consumer review prices the report at about $4.99 — [Techlicious](https://www.techlicious.com/blog/phonecheck-can-tell-if-a-phone-is-locked-lost-or-stolen)
- **GSMA Device Check:**
  - Query by IMEI, MEID or ESN.
  - A red "YES – flagged on GSMA Block List" result shows the reason (for example lost or stolen) in the device history; green means not flagged.
  - Data comes from mobile network operators and approved commercial device owners.
  - Disputes go to whoever flagged the device.
  - Wi-Fi-only devices can't be checked.
  - Details that don't match the physical device may mean a counterfeit or a tampered identity.

  — [GSMA Device Check FAQ](https://devicecheck.gsma.com/rtlapp/faqs/); [GSMA: About Device Check](https://www.gsma.com/services/tac/about-device-check/)
- **CheckMEND** (Recipero) is a paid history check that issues a report usable as evidence — [CheckMEND: trade checking](https://www.checkmend.com/uk/trade_checking). A consumer article puts it at about $1 per lookup and notes that a CTIA blacklist check does not reveal outstanding finance — [Digital Trends: used phone scams](https://www.digitaltrends.com/phones/used-phone-scam/)
- **Saudi Arabia:** Mobily runs an EIR-based service to block lost or stolen phones by IMEI — [Mobily](https://mobily.com.sa/web/en/personal/services/free-services/sa-free-services/block-lost-or-stolen-phone). Older coverage (around 2007–08) reports the regulator telling STC and Mobily to install EIR/IMEI systems, and STC launching a service to disable lost or stolen phones — [Arab News: New systems to protect mobile phones](https://www.arabnews.com/node/293995); [Arab News: STC launches service to curb mobile thefts](https://www.arabnews.com/node/320805) (old; I couldn't confirm the current process)

**Tax and accounting (Saudi Arabia)**
- ZATCA's Retail Sector VAT Guideline (Issue 3, **May 2026**), section 10.1, covers the margin scheme for second-hand goods. It needs ZATCA approval and applies only to goods "of a type identified by ZATCA as eligible". The goods must be bought in the Kingdom from a non-taxable person, a taxable person selling outside their business, or another margin-scheme supplier. Otherwise VAT is due on the full consideration. The only eligible category cited is **used cars (from 1 July 2023)** — [ZATCA: Guideline for Retail Sector under VAT](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf); [ZATCA: used-cars profit-margin guideline](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Simplified-Guideline-for-Calculation-of-Value-Added-Tax-on-the-Profit-Margin-for-Qualified-Used-Cars.pdf); [PwC Middle East, 2023](https://pwc.com/m1/en/services/tax/me-tax-legal-news/2023/saudi-arabia-eligible-used-goods-and-the-profit-margin-method-effective-date-and-legal-requirements.html)
- ZATCA defines consideration as "everything received or to be received by the taxable Supplier from the Customer or from a third party in return for the supply of goods or services, including VAT". VAT on a VAT-inclusive price is 15/115 of the price — [ZATCA Retail Guideline](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- ZATCA, section 9.2: losing stock to theft or damage needs no VAT adjustment, but the loss must be recorded, and ZATCA may ask for evidence such as a police report — [ZATCA Retail Guideline](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- Trade-in tax treatment varies by jurisdiction in the US. Washington excludes like-kind trade-ins from the taxable selling price; California includes the trade-in allowance in gross receipts — [Washington DOR: trade-ins](https://dor.wa.gov/education/industry-guides/auto-dealers/trade-ins); [California CDTFA annotation](https://cdtfa.ca.gov/lawguides/vol2/suta/120-0650.html). Some POS users record a trade-in as a discount line named after the traded item — [Shopify Community](https://community.shopify.com/t/how-to-manage-part-exchanges-in-pos-app-for-a-guitar-store/138546/2)

### Inferences
- **Entities:**
  - `trade_in` header:
    - Branch and staff member
    - The seller as a customer record, with ID type (national ID, Iqama or passport), ID number and ID image
    - Status, offered amount and agreed amount
    - Payout lines (cash, bank transfer, store credit, or applied to a sale)
    - Signed waiver or terms (RepairQ captures waivers) and a link to the sale, if any
  - `trade_in_line`:
    - Identity: IMEI1 and IMEI2 (or serial) and the guessed variant
    - A check result per provider (blocklist, FMI, FRP, MDM, carrier lock, finance), each with a report ID
    - Assessment: cosmetic and functional grade, battery %, photos, accessories included
    - Seller confirmations: "Find My turned off" and "data erased"
- **Status flow:** draft or quote → inspected → checks passed or failed → offer → accepted or declined → paid → stocked (as a `device_unit` with `source_type=trade_in`) or sent to refurbishment; also cancelled or voided. Block acceptance in software if the device is blocklisted or FMI, FRP or MDM is active (Phonecheck checks these before payment).
- **Cost recording:** unit cost = agreed trade-in amount, with no input VAT when the seller is a private individual. Refurbishment parts are consumed at weighted average cost and **added to the unit's cost** (RepairShopr, RepairDesk).
  - Example: bought for SAR 1,500, refurbished with SAR 200 of parts, so the unit cost is SAR 1,700.
  - Sold for SAR 2,300 VAT-inclusive, so VAT is 300 (15/115) and net revenue is SAR 2,000.
  - Gross margin is SAR 300. That figure belongs in a Trade-In report like RepairDesk's.
- **Combining a trade-in with a sale:** keep two documents, a purchase (the trade-in) and a sale invoice, and settle the sale with a payment of type `trade_in_credit` that references the trade-in. Don't record it as a negative line or a discount, because under ZATCA's definition of consideration the traded device is part of what the shop receives for the sale, so VAT stays on the full price.
  - This is my inference; no ZATCA text specifically addresses phone part-exchange, so it should be confirmed with a Saudi tax adviser.
  - Any surplus value goes to a cash payout or a store-credit ledger: append-only entries for issue, redeem and void, as in RepairDesk and Syncro.
- **Pricing:** a buy-price matrix of model × storage × grade (RepairDesk's price list and widget preset prices), with deductions for low battery health, missing box or accessories, and non-genuine parts. Apply a walk-in adjustment like RepairDesk's.
- **Refurbishment:** an internal repair ticket whose "customer" is the shop. At completion, re-grade the unit and set its price. The unit only becomes sellable after "completed".
- **Saudi specifics:**
  - Record the seller's identity on every buy. RepairDesk advises copying the ID, and RepairQ tracks local legal requirements.
  - Store the check report IDs so they can be produced in a dispute.
  - Keep a "lost" or "stolen" stock status with evidence attachments to satisfy ZATCA section 9.2.

### Gaps
- I found no Saudi regulation (Ministry of Commerce, MoMAH municipal rules, Ministry of Interior or CST) that explicitly requires shops to register the seller's ID or report used-phone purchases to police; searches in Arabic and English turned up nothing. US-style secondhand-dealer reporting (which RepairQ supports) has no confirmed Saudi equivalent.
- I found no public CST service that lets retailers check an IMEI for stolen or blocked status, and no confirmation that Saudi operators feed the GSMA Block List.
- Phonecheck's blacklist and finance data is US-carrier-centric (Verizon, T-Mobile, AT&T); its usefulness for Saudi-sourced devices is unverified.
- ZATCA has no explicit guidance on part-exchange in retail sales, and I didn't research Saudi PDPL requirements for storing ID images or AML limits on cash payouts.

## 3. Repair workflow end to end, and which KPIs these products report

### Takeaway
The mature pattern looks like this:
- Configurable ticket statuses that drive automation: customer SMS/email, due dates, payments and the warranty clock.
- Enforced intake: a condition checklist per device category, photos, passcode or pattern capture, signed terms, and IMEI.
- Estimates the customer approves in a portal or by link, plus deposits.
- Parts linked to the ticket, either from stock or as a special order that automatically puts the ticket into "Waiting for Parts".
- Technician assignment with timers, a post-repair QC checklist, and an outtake signature.
- Linked warranty or rework tickets.

KPIs centre on time (hours to close, actual time against a standard job time), technician productivity and utilization, rework and warranty returns, and margin.

### Cited Findings
**Intake**
- RepairDesk's settings live under Store Settings > Repairs > Tickets & Repairs > Repairs Tab (article dated January 2025):
  - "Require pre-repair device condition check" and "Require post-repair device condition check"
  - "Require part entry", "Require customer information", "Require diagnostic notes" and "Require device IMEI/Serial"
  - "Default ticket assignment" and "Itemize each repair as a separate line item"
  - "Default Warranty Period for repairs"
  - "Default input criteria" (Serial or IMEI) and "Disable IMEI"
  - "Default due date based on average repair time" and "Default repair due date & time"
  - Service price calculated as part retail price plus service charges
  - AI-refined diagnostic notes and private comments

  — [RepairDesk: Repair module configuration](https://help.repairdesk.co/portal/en/kb/articles/repair-module-configuration-28-1-2025)
- RepairDesk lets shops set a pre-repair checklist per repair category, with Toggle or Dropdown items, and a "Pre Repair Conditions Obligatory" switch. Another setting requires at least one image before a ticket can be saved. Signatures are captured on a customer-facing display, and customers can e-sign the terms before or after the repair — [RepairDesk: pre/post repair condition](https://help.repairdesk.co/portal/en/kb/articles/how-to-add-device-pre-post-repair-condition); [RepairDesk: repair ticket management](https://repairdesk.co/feature/repair-ticket-management)
- RepairDesk's work authorization template (March 2025) includes the security password, the pre-repair checklist, and both salesperson and customer signatures — [RepairDesk blog: work authorization form](https://blog.repairdesk.co/2025/03/10/download-free-work-authorization-form/)
- RepairDesk's "Two-minute drop-off routine" (23 Dec 2025):
  1. Power-on test with a known-good charger.
  2. The customer demonstrates the symptom.
  3. Tests specific to the complaint.
  4. Visual check: cracks, bent corners, bulging battery, liquid indicators. Ask whether the device was dropped or got wet, and record the answer.
  5. Photos of the front and back, plus close-ups of damage.
  6. Plain intake notes, including anything that couldn't be tested (for example because the device is locked), read back to the customer.
  7. A signed intake form covering hidden faults, prior damage, liquid exposure, "diagnostics first", deposit rules, approval requirements, and what happens if the customer declines after diagnosis.

  — [RepairDesk blog: Two-minute drop-off routine](https://blog.repairdesk.co/2025/12/23/the-two-minute-drop-off-routine-that-prevents-repair-disputes/)
- **RepairShopr:**
  - **Worksheets** (checklists) use Text, Checkbox, Dropdown and Section fields. They can auto-attach based on a custom field, be cloned for pre-diagnostic, post-diagnostic or QA passes, be Public or Private, be required before a ticket is resolved, and print on 80mm paper.
  - An **Intake Form** is signed after the ticket is created and before work starts, on a touch screen or Topaz pad; an **Outtake Form** is signed after the work.
  - Passwords go in a "Secret (encrypted)" custom field tied to a Password Vault, and **pattern locks** in a "Scribble" field where the pattern is drawn.
  - Attachments can be Public or Private.

  — [RepairShopr KB: Tickets](https://repair.uservoice.com/knowledgebase/articles/1851781-tickets)

**Estimates, approval, deposits**
- In RepairShopr, some shops create an estimate first and convert it to a ticket on approval; others create the ticket first and attach an estimate. Customers approve or decline a published estimate in the Customer Portal. Once approved, no more line items can be added unless the approval is undone — [RepairShopr KB: estimates](https://feedback.repairshopr.com/knowledgebase/articles/1851796). An undated user request says approval does not write a note on the ticket or update its status — [RepairShopr UserVoice](https://feedback.repairshopr.com/forums/165658-general/suggestions/5549115-make-estimate-approval-trigger-dashboard-update)
- **Orderry's built-in statuses:** New, Estimate, Diagnostic, In progress, On approval, Waiting for parts, Done, Waiting for collection, Closed. Status transfer rules are set under Settings > Statuses Work Orders. Statuses trigger client and employee notification templates, automated payments, and the start of the warranty period — [Orderry: work order statuses](https://help.orderry.com/en/articles/9148665-how-to-add-work-order-statuses); [Orderry help 9148669](https://help.orderry.com/en/articles/9148669)
- RepairDesk can send a deposit payment link from a ticket, even before the device arrives, and supports partial and split payments — [RepairDesk: special part order](https://help.repairdesk.co/portal/en/kb/articles/how-to-create-a-special-part-order-in-the-repairdesk); [RepairDesk: billing and invoicing](https://www.repairdesk.co/features/billing-and-invoicing-software/). RepairDesk's 2021 blog advises asking for 50–100% of a special part's cost as a deposit (vendor advice) — [RepairDesk blog: deposits](https://blog.repairdesk.co/2021/03/01/should-your-cell-phone-repair-shop-charge-initial-deposits-to-discourage-no-shows/)
- **Saudi Arabia:** VAT on an advance payment (deposit) is due in the period it is received. ZATCA's Example 10 shows a 10% deposit invoiced and taxed in December and the balance in a later period — [ZATCA Retail Guideline, May 2026](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)

**Parts, technicians, timers**
- RepairDesk's special part order links a part to a job, generates a PO and takes a deposit. Parts the shop doesn't normally stock go on a separate special-orders list, **not into inventory**. If the "Receive Date" is left empty, the ticket moves automatically to "Waiting for Parts" — [RepairDesk: special part order](https://help.repairdesk.co/portal/en/kb/articles/how-to-create-a-special-part-order-in-the-repairdesk)
- RepairDesk shows unit cost on the ticket, and ticket-level stock adjustments are controlled by the "Adjust Stock" and "Revalue Cost Price" permissions (from a search summary) — [RepairDesk: add inventory item to a ticket](https://help.repairdesk.co/portal/en/kb/articles/how-to-add-an-inventory-item-to-a-ticket)
- **RepairShopr:**
  - A part order becomes a ticket charge once it has a linked ticket, a quantity, a customer price and a received date.
  - A "Parts Order" comment sets the ticket to "Waiting for Parts".
  - Technicians are assigned with the Tech/Assignee field and notified through the Notification Center.
  - The Ticket Timer rounds to 5, 15, 30 or 60 minutes and warns about uncharged time when the ticket is resolved, and there is a Labor Log.
  - System statuses can't be edited, but custom statuses can be added.

  — [RepairShopr KB: Tickets](https://repair.uservoice.com/knowledgebase/articles/1851781-tickets)

**Notifications**
- RepairDesk sends an automated SMS or email on every ticket status change (for example "waiting for parts"). Inbound replies land in the RepairDesk Connect SMS inbox (June 2026) — [RepairDesk blog: real-time repair status updates](https://blog.repairdesk.co/2026/06/12/why-customers-need-real-time-repair-status-updates/). **WhatsApp is only available through third parties** such as Zapier and Integrately — [Zapier: RepairDesk → WhatsApp](https://zapier.com/apps/repairdesk/integrations/whatsapp-notifications/255650251/send-messages-through-whatsapp-notifications-when-ticket-status-changes-in-repairdesk)
- RepairShopr can email or SMS comments to the customer, limit SMS to business hours, send "Ticket Resolved" emails, and raise SLA-breach notifications. SMS credits appear in a Consumables Usage Report — [RepairShopr KB: Tickets](https://repair.uservoice.com/knowledgebase/articles/1851781-tickets)

**QC, pickup, warranty and rework**
- In Orderry, the warranty period for work and materials can start from the fulfilment date or the close date (Settings > General > Workflows) — [Orderry: set up work orders](https://help.orderry.com/en/articles/9139840-how-to-set-up-your-work-orders). Warranty returns use "Continue in new work order", which pre-fills the client and asset, with a warranty order type and zero prices — [Orderry: warranty work order](https://help.orderry.com/en/articles/9133957-how-to-place-a-warranty-work-order)
- RepairShopr creates rework tickets from a resolved ticket and can bring back the original line items. There is a "Reworked Tickets" report — [RepairShopr KB: Tickets](https://repair.uservoice.com/knowledgebase/articles/1851781-tickets)

**Unclaimed devices**
- Examples of shop policies:
  - A final reminder 30 days after the first notice, with the device treated as abandoned 10 days later and storage fees from day 31 — [Sour Apple Repair policy](https://sourapplerepair.reamaze.com/kb/policies/device-abandonment-policy)
  - Storage fees 30 days after check-in and abandonment at 60 days (90 days for some jobs) — [University PC Care](https://hr.universitypccare.com/wiki/device_storage_fees_&_abandonment)
- Statutory examples:
  - Victoria (Australia): written notice of intent to dispose, then hold the goods 28 more days — [Consumer Affairs Victoria](https://www.consumer.vic.gov.au/consumers-and-businesses/products-and-services/problems-with-a-product/uncollected-goods-and-vehicles/disposing-of-uncollected-goods/disposing-of-low-value-uncollected-goods-and-vehicles)
  - New South Wales: 14-day notice for goods under $1,000, 28 days for $1,000–20,000 — [NSW Government](https://www.nsw.gov.au/legal-and-justice/consumer-rights-and-protection/repairs-replacements-and-refunds/uncollected-goods)
  - Wisconsin: items unclaimed for 6 months can be sold after a registered letter at least 30 days before the sale — [Wisconsin DATCP](https://datcp.wi.gov/Documents/RepairShops192.pdf)
- A Denver repair shop that filed more than 85 "device abandonment" lawsuits drew a backlash — [Yahoo/Denver7](https://www.yahoo.com/news/colorado-electronics-repair-shop-filed-130200275.html)

**KPIs reported**
- RepairDesk's Employee Productivity Report has three sections:
  - Top Employees by Sales
  - Employee Sales Analysis (against targets and commissions)
  - Employee Repair Jobs Analysis (productivity and time utilization)

  Utilization is measured against the **Average Job Time per repair service** (set under Inventory > Manage services > Repairs). The "Repair Wise" filter uses the time the repair timer was running. Employees can't see productivity reports — [RepairDesk: Employee Productivity Report](https://help.repairdesk.co/portal/en/kb/articles/employee-productivity-report)
- RepairShopr's Ticket Dashboard colours tickets by elapsed time and shows "Hours to Close Last MTD/This MTD". Reports include Reworked Tickets and Deleted Tickets — [RepairShopr KB: Tickets](https://repair.uservoice.com/knowledgebase/articles/1851781-tickets)
- Orderry tracks warranty orders as a share of all orders. Its reports show which employees get the most warranty returns, the associated losses, and whether the technician, the supplier or something else was the cause. Payroll types handle warranty cases, for example "employee's fault" or zero commission — [Orderry: warranty work order](https://help.orderry.com/en/articles/9133957-how-to-place-a-warranty-work-order)
- Generic definitions:
  - Productivity = hours spent working ÷ hours clocked in × 100, often paired with first-time fix rate and repeat-repair rate — [NetSuite: technician productivity](https://www.netsuite.com/portal/resource/articles/erp/technician-productivity.shtml)
  - "Technician's Performance" and "Job Turnaround" as standard repair reports — [Hubtiger: repair reports](https://www.hubtiger.com/blog/repair-service-software-reports-and-free-template)

### Inferences
- **Entities:**
  - `repair_ticket`: number, branch, customer, `customer_device` (IMEI/serial, model, colour; links to `device_unit` if the shop sold it), intake and assigned users, priority, `due_at` (defaults from the average repair time of the chosen services, as in RepairDesk), status, warranty days, `parent_ticket_id` for rework or warranty, and source (walk-in, online booking, mail-in).
  - Captured at intake: power-on state, accessories left with the device, `passcode_encrypted`, `pattern_path` (RepairShopr's "Scribble" field).
  - `condition_check`: a template per device category, with phases pre, post and QC.
  - `ticket_media`: photos, public or private.
  - `signature`: intake or outtake, the terms version, a hash and the time.
  - `estimate`: lines, sent via, and approved or declined with time, channel and evidence.
  - Other line and log tables: `ticket_line` (service, part or accessory), `ticket_payment` (deposits issued as advance-payment VAT invoices), `ticket_status_history`, `time_log`, `notification_log` (SMS, WhatsApp, email; template; delivery status).
- **Status set:** fixed system statuses whose labels each tenant can rename (the Orderry and RepairShopr approach).
  - Main path: new → diagnosing → awaiting approval → approved → waiting for parts → in repair → QC → ready for pickup (notify) → collected or closed.
  - Side exits: declined (return unrepaired, with an optional diagnostic fee), unrepairable, cancelled, abandoned (after the configured notices), and warranty or rework (a new linked ticket).
- **Parts:**
  - On approval, **reserve** stock, which reduces available quantity but not on-hand quantity.
  - On completion, **consume** it, posting COGS at weighted average cost.
  - On cancellation, release the reservation.
  - Special-order parts flow from purchase order to receipt to reservation.

  None of the vendors documents clearly when stock is deducted, so PIXA should define it explicitly.
- **Security:** encrypt passcodes at rest, show them only to the assigned technician, and purge them after collection (inspired by RepairShopr's encrypted "Secret" field and Password Vault).
- **Notifications:** configure templates per status and channel. Since RepairDesk relies on Zapier for WhatsApp, a native WhatsApp Business integration would set PIXA apart in the Gulf (my inference; I have no data on WhatsApp's share in Saudi Arabia).
- **Abandonment:** reminders on a configurable schedule (for example at ready, +7 days and +30 days), a final notice, optional storage fees, and disposal terms the customer signs at intake. With no Saudi-specific rule found, the signed terms are the safeguard.
- **KPIs to build:**
  - Turnaround: intake → ready, and intake → collected, as medians.
  - SLA or due-date breach %.
  - Estimate approval rate.
  - Rework or warranty-return rate by technician, part and supplier.
  - Technician productivity (standard time billed ÷ time clocked) and utilization (timer time ÷ shift time).
  - Revenue and gross margin per ticket, split into parts (at weighted average cost) and labour.
  - Deposits held.
  - Abandoned devices: count and value.

### Gaps
- No vendor states whether stock is deducted when a part is added to a ticket or when the invoice is made; RepairShopr's KB explicitly leaves this out.
- I found no Saudi rule on how long a shop must keep uncollected repairs or how it may dispose of them.
- I found no data on WhatsApp versus SMS usage for repair notifications in Saudi Arabia.
- RepairQ's and mHelpDesk's repair workflow details are not public in any depth.

## 4. Device warranty and returns: manufacturer vs shop warranty, dead-on-arrival swaps, RMA to supplier, and tracking per serial

### Takeaway
The products track warranty per serial line (sale) and per repair ticket, and run two separate flows:
- **Customer warranty claims:** check eligibility by IMEI or ticket, then repair, replace or refund, and record who is at fault.
- **Supplier RMAs:** the unit moves to "In RMA" and comes back as replaced (with a new serial), repaired, restocked or credited.

In Saudi Arabia, the Ministry of Commerce sets a 2-year minimum warranty for electrical appliances (it is unclear whether this explicitly covers phones), manufacturers and agents typically give 24 months, and ZATCA treats a bundled warranty as part of the sale but a paid extended warranty as a separate supply.

### Cited Findings
- **RepairDesk serials:** each serial carries a warranty duration, and each serialized POS line carries its own warranty. Warranty claims move serials to "In RMA" (Add to RMA) or "Faulty" (Issue Refund with Mark as Faulty) — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- **RepairDesk repair warranty claims:**
  - A ticket is eligible only if it had a warranty specified, its invoice is paid, and the claim falls within the warranty period.
  - For a faulty part, staff can mark it faulty without an RMA, or mark it faulty and create an RMA.
  - If the supplier refunds instead of replacing, the refund amount is recorded on the RMA.
  - Stock, ticket history and part status update automatically.

  — [RepairDesk KB 1968825](https://help.repairdesk.co/knowledgebase/articles/1968825); [RepairDesk KB 2019380: process a warranty](https://help.repairdesk.co/knowledgebase/articles/2019380-how-to-add-a-new-repair-part-process-a-warranty)
- RepairDesk can look up warranty-claim history by IMEI or serial (2017 post) and create an RMA and print the label in one click — [RepairDesk blog: check warranty claim history by IMEI](https://blog.repairdesk.co/2017/05/02/check-warranty-claim-ticket-history-imei-serial-number)
- **RepairShopr:** a warranty template attached to a product is added to the customer's record at sale. Returned items leave inventory when added to a return. The statuses "Restock", "RMA repaired" and "RMA replaced" decide whether the item goes back into stock, and a serialized RMA replacement needs the replacement serial — [RepairShopr KB: Inventory](https://repair.uservoice.com/knowledgebase/articles/1934851-inventory)
- **Orderry:** a unit's warranty and cost come from its supplier shipment, so units can be returned to the right supplier. Warranty work orders are tracked with fault attribution: technician, supplier or other — [Orderry: serialization](https://help.orderry.com/en/articles/9134344-why-you-need-product-inventory-serialization); [Orderry: warranty work order](https://help.orderry.com/en/articles/9133957-how-to-place-a-warranty-work-order)
- CellSmart's IMEI verification returns warranty dates and purchase dates (2024) — [PRWeb](https://www.prweb.com/releases/cellsmart-pos-debuts-exclusive-imei-verification-for-phone-retailers-and-repair-businesses-at-gadget-repair-expo-302116172.html)
- **ZATCA (May 2026):**
  - Repairs a manufacturer makes under warranty are not a supply for VAT, including new materials (section 9.3).
  - A warranty included for all customers at no option is part of a single supply (Example 6).
  - An optional extended warranty is a **separate supply**: "The Supplier must allocate an appropriate value to the extended warranty and reflect this on the tax invoice" (Example 7).
  - Returns are handled with credit notes and an output-VAT adjustment (section 9.5).

  — [ZATCA Retail Guideline](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- The Ministry of Commerce announced a **minimum 2-year warranty for electrical appliances**, extended by any delay in supplying spare parts or doing maintenance, and excluding misuse. This comes from a search summary; the MC page couldn't be opened because of a TLS certificate error, and I couldn't confirm it explicitly covers phones — [Ministry of Commerce news](https://mc.gov.sa/ar/mediacenter/News/Pages/26-02-24-02.aspx); [Sabq: MC explains warranty types](https://sabq.org/saudia/0dn2ipjypl)
- Saudi manufacturer and retailer practice:
  - stc says its device warranty is 24 months from purchase — [stc after-sales](https://www.stc.com.sa/content/stc/sa/ar/personal/devices/after-sales/user-guide.html)
  - Jarir's warranty covers free repair or replacement of defective parts, not necessarily replacement of the whole device — [Jarir warranty policy](https://www.jarir.com/warranty-policy)
  - Xiaomi KSA says it does not exclude or limit the statutory minimum warranty in the Kingdom and may repair, replace or refund — [Xiaomi KSA warranty](https://www.mi.com/sa-ar/support/warranty/)
- **Returns in Saudi Arabia:**
  - The MC prohibits notices saying "البضاعة المباعة لا ترد ولا تستبدل" (sold goods can't be returned or exchanged). Policies must be clear, written in Arabic and displayed, and defective or counterfeit goods may be returned — [Slaati](https://slaati.com/2022/10/29/p2146085.html) (press summary)
  - For e-commerce, consumers may return within 7 days if the product is unused, and may cancel if delivery is more than 15 days late — [Sayidaty: MC infographic](https://www.sayidaty.net/node/1352701)

### Inferences
- **Entities:**
  - `warranty_policy`: scope (device sale, repair labour, part, accessory), duration, start trigger (sale date, ticket completion, ticket close, as in Orderry), exclusions text and provider (manufacturer, shop, paid extended).
  - `warranty_coverage`: one per sold unit or ticket line, with start, end, policy and source line.
  - `warranty_claim`: customer-facing. Fields: unit or ticket, IMEI lookup, eligibility result (period, paid, not voided), outcome (repair, replace, refund, reject), root cause (technician, part or supplier, customer misuse, manufacturer), and a linked new ticket.
  - `supplier_rma`: supplier, lines (unit or part), reason, status (draft → requested → shipped → replaced / repaired / credited / rejected → closed), replacement unit ID, supplier credit-note reference and shipping reference.
- **Dead-on-arrival swaps** are a special claim within a tenant-set window. Swap immediately from stock; the faulty unit goes to "faulty" and then to a supplier RMA. The policy decides whether the replacement keeps the original warranty end date. This is my inference, since I found no DOA standard.
- **Two warranty dates per unit:** `supplier_warranty_until` (can the shop RMA it?) and `customer_warranty_until` (can the customer claim?). Keep them separate so the shop can see exposure where the customer is still covered but the supplier no longer is.
- **VAT handling:**
  - A paid shop extended warranty is its own invoice line with its own value.
  - An included warranty isn't priced separately.
  - Refunds and returns are e-invoice credit notes that reference the original invoice.
  - Repairs done under a manufacturer's warranty have no VAT.
- **Reports:** warranty-return rate by technician, supplier and part; RMA ageing; supplier credit recovered against claimed; refunds and exchanges by reason.

### Gaps
- I found no authoritative DOA windows for Saudi Arabia; they depend on the manufacturer or distributor.
- The MC 2-year minimum warranty text couldn't be verified (page unreachable), including whether phones are explicitly covered and whether it binds retailers or agents.
- I didn't research how independent shops handle manufacturer-warranty repairs as authorized service centres, including claim submission to brands.

## 5. Other phone-shop specifics: SIM/line activation, prepaid recharge and vouchers, installments, accessory bundles and attach rate, special orders, unlocking — who supports what, and how

### Takeaway
US wireless POS products (CellSmart, iQmetrix) build carrier activations, bill payments and activation commissions into the POS. In Saudi Arabia, SIM sales are tightly regulated (biometric verification, operator responsible for agents), so a POS should only *record* line sales and commissions. Installments in Saudi Arabia go through licensed BNPL providers (Tabby, Tamara), or through in-house installment schedules in products like Daftra. Bundles with a "free" accessory must, under ZATCA rules, allocate the price across the items. RepairDesk covers special orders and unlocking (through an IMEI-unlock provider).

### Cited Findings
**SIM and line activation**
- CellSmart sets employee commission per activation, as a flat amount or by tier. A reconciliation service checks commissions on activations, upgrades and port-ins and appeals discrepancies to ePay — [CellSmart: employee/commission](https://www.cellsmartpos.com/features/employee); [CellSmart: commission](https://cellsmartpos.com/commission); [CellSmart: reconcile](https://cellsmartpos.com/reconcile)
- iQmetrix's carrier-activation integration pulls subscriber data from activations into the POS and records phone details such as IMEI and SIM ICCID in inventory — [iQmetrix: carrier activation](https://iqmetrix.com/interconnected-commerce/activations/carrier-activation)
- **Saudi Arabia:**
  - Following directives from the Ministry of Interior and CITC (now CST), SIMs are linked to users' fingerprints and IDs — [stc: fingerprint for business](https://www.stc.com.sa/content/stc/sa/ar/business/support/contact-us/finger-print.html)
  - CST's framework for selling SIM cards holds the service provider responsible when it sells through agents or distributors, defines points of sale as outlets of the provider, its agent or its distributor, and lets the regulator cap the number of SIMs per person — [CST: الإطار التنظيمي لضوابط تأسيس وبيع بطاقات الاتصال](https://www.cst.gov.sa/ar/RulesandSystems/RegulatoryDocuments/Documents/الإطار_التنظيمي_لضوابط_تأسيس%20وبيع_بطاقات_الاتصال.pdf)
  - CITC suspended service on unverified SIM cards — [CST news](https://www.cst.gov.sa/en/media-center/news/CITC-announces-the-commencement-of-service-suspension-for-unverified-SIM-cards)

**Bill payments, prepaid and vouchers**
- CellSmart takes customers' bill payments through ePay, QPay or VidaPay and isn't limited to one carrier. A "payment delay" feature lets the shop take payment first and post it to the carrier later. It can add carrier fees, store phone numbers on key tags, and send reminder texts 2 days before the due date — [CellSmart: bill payment](https://www.cellsmartpos.com/features/bill-payment); [CellSmart: QPay integration](https://cellsmartpos.uservoice.com/knowledgebase/articles/1182136-qpay-integration)
- **ZATCA voucher rules:**
  - Issuing a voucher is not a supply.
  - Supplying an existing face-value voucher is not a supply unless the price paid exceeds its face value.
  - Non-qualifying "vouchers" follow the standard VAT rules.
  - Vouchers can be used as non-cash consideration.

  — [ZATCA Retail Guideline section 8.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)

**Installments and BNPL**
- Daftra lets staff add an installment plan to a sale with set amounts, SMS or email reminders before each due date, and cash or online payment. It also supports commissions and shifts for sales and maintenance staff — [Daftra: mobile shops](https://www.daftra.com/برنامج-إدارة-محلات-الجوالات). Qoyod markets installments for mobile-shop accounting — [Qoyod: mobile shops](https://www.qoyod.com/fields/accounting-software-for-mobile-shops/)
- **Tamara** pitches mobile-phone stores, online and physical. The merchant is paid in full upfront while Tamara collects. Customers must be 18 or older with a verifiable mobile number, a valid ID and a Saudi bank card — [Tamara: mobile phone stores](https://tamara.co/en-sa/industry/mobile-phone). stc sells devices with Tamara — [stc: Tamara](https://www.stc.com.sa/en/personal/devices/purchasing-services/Tamara.html). Tamara reportedly received Saudi Arabia's first consumer-finance licence from SAMA in March 2025 — [Sacra: Tabby](https://sacra.com/research/tabby)
- **Tabby in-store:** one merchant (Magrabi) reports a 31% lift in in-store sales after integrating, and the page describes up to 4 installments — [Tabby: in-store](https://tabby.ai/en-SA/business/in-store). However, Jarir advertises a 12-payment Tabby plan, so plan lengths vary by merchant — [Jarir: Tabby 12](https://www.jarir.com/sa-en/tabby12)
- RepairDesk supports partial and split payments across methods — [RepairDesk: billing](https://www.repairdesk.co/features/billing-and-invoicing-software/)

**Accessory bundles and attach rate**
- RepairQ offers pre-bundled items (services plus parts) and groups items by compatibility and dependency — [RepairQ POS](https://repairq.io/pos)
- Daftra advertises time-limited discounts or **free accessories with each sale** — [Daftra](https://www.daftra.com/برنامج-إدارة-محلات-الجوالات)
- **ZATCA rule for "free" items in a bundle:** when a customer pays one price for two items (Example 17: a laptop with a "free" printer), the supplier "effectively grants a discount on both goods". The consideration must be allocated across the goods, and no nominal supply (gift) arises — [ZATCA Retail Guideline section 7.2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- One KPI template defines attach rate as accessory units ÷ phone units sold, reviewed monthly (its targets are inconsistent) — [Financial Models Lab](https://financialmodelslab.com/blogs/kpi-metrics/mobile-phone-store)
- Wireless-retail scorecards weight accessories, protection plans, trade-in capture and financing, with data pulled from the POS — [PULSE RevOps](https://pulserevops.com/knowledge/q15694). A leaked T-Mobile metrics document reportedly set minimum accessory-attach targets for reps — [PhoneArena](https://www.phonearena.com/news/iphone-17-new-display-tech_id164394) (press report)

**Special orders**
- RepairDesk has a "Special Part Order" (linked to a ticket, with a deposit, a PO and the special-orders list) and a "Special Order for a Product" — [RepairDesk: special part order](https://help.repairdesk.co/portal/en/kb/articles/how-to-create-a-special-part-order-in-the-repairdesk); [RepairDesk: special order for a product](https://help.repairdesk.co/portal/en/kb/articles/how-to-create-a-special-order-for-a-product)
- In RepairShopr, part orders link to tickets and set "Waiting for Parts" — [RepairShopr KB: Tickets](https://repair.uservoice.com/knowledgebase/articles/1851781-tickets)

**Unlocking**
- RepairDesk integrates with IMEIGurus (Feb 2018, older). A network-unlock ticket sends the IMEI and network to the supplier, the status updates when the request is completed or cancelled, and the customer gets an email and SMS. RepairDesk disclaims responsibility for jailbreaking or warranty voiding — [RepairDesk blog: IMEIGurus integration](https://blog.repairdesk.co/2018/02/12/imeigurus-meet-new-integration-partner/)
- Reviews of third-party unlock vendors include complaints about delayed or undelivered orders and refunds — [Trustpilot: Expressunlocks](https://uk.trustpilot.com/review/expressunlocks.com?page=9)

**Saudi labour context**
- Since 2016, mobile-phone sales and maintenance jobs have been reserved for Saudis, phased in from 50% to 100% — [Saudi Gazette: mobile shops to be Saudized](https://saudigazette.com.sa/article/150427). The ministry reported about 95% compliance in September 2016 — [Arab News: 95% of mobile shops nationalized](https://arabnews.com/node/986461) (2016 data; current enforcement not researched)

### Inferences
- **SIM and line sales in Saudi Arabia:** PIXA should not attempt activations; activation happens in the operator's or agent's own biometric systems. Record a `line_sale` (operator, product type such as prepaid, postpaid or data, ICCID scanned, MSISDN, plan, "ID verified in operator app" flag, expected commission, reconciliation status). Track SIM stock as serialized by ICCID, and support per-employee activation commissions (CellSmart model).
- **Recharge cards and e-vouchers:** a `stored_value_product` with face value, purchase cost (the distributor's discount) and an optional PIN or serial for printed e-PINs. Under ZATCA section 8.1.3, selling a qualified face-value voucher at face value is not a VAT supply, so the shop's margin is effectively a commission. This is my inference and should be confirmed with ZATCA or a tax adviser before VAT treatment is coded.
- **Installments, two models:**
  - BNPL (Tabby, Tamara) as a **payment method**: the merchant is settled upfront minus a fee, and refunds go through the provider's API or portal. Store the provider order ID per payment.
  - In-house installments (Daftra) as a **receivable schedule** with due dates, reminders and collections. This carries credit risk and possibly SAMA regulation (not researched), so treat it as a tenant-level option.
- **Bundles:** a `bundle` with components and an allocation rule (by standalone selling price). A "free accessory" line carries an allocated VAT-inclusive price, reduces inventory and posts COGS at weighted average cost, as ZATCA Example 17 requires.
  - Attach-rate KPI = accessory (plus protection/service) units or revenue per handset sold, by staff, branch and period.
  - Prompt for attachments at POS based on variant compatibility (RepairQ's compatibility grouping).
- **Special orders:** `special_order` with customer, item (catalogue or ad hoc), supplier, PO link, deposit (an advance-payment VAT invoice), status (requested → ordered → received → customer notified → collected or cancelled with refund rules), and automatic reservation of the received unit.
- **External services** (unlocking, iCloud/FRP checks, data recovery): a `service_order` with provider, IMEI, provider order ID, cost, price, status and turnaround target, plus a customer notification on completion (the RepairDesk/IMEIGurus pattern).

### Gaps
- I found no source on how Saudi phone shops buy and sell recharge vouchers (distributors, platforms, PIN delivery) or on their VAT treatment in practice.
- I found no technical details on Tabby or Tamara in-store POS integration (APIs, QR flows, refund handling) or merchant fees; fees are contract-specific.
- I didn't research SAMA rules for merchant-provided in-house installments.
- I found no Saudi attach-rate benchmarks.
- I found nothing on whether carrier unlocking is in demand in Saudi Arabia; it is US-centric in the sources.

## 6. Pain points and mistakes merchants report (Capterra, G2, Reddit and similar)

### Takeaway
The recurring complaints are:
- **Inventory rigidity and data-cleanup pain:** hard bulk edits, no FIFO in older RepairDesk, irreversible serialization and no variants in RepairShopr, quantity/serial mismatches.
- **Fragile integrations:** Xero sync, WhatsApp only through Zapier.
- **Declining support and product stagnation:** RepairShopr since its focus shifted to Syncro.
- **Bugs and outages.**
- **Add-on pricing.**

Reviews are mostly positive overall, but the negatives cluster around inventory and support, which are exactly the areas PIXA's design should harden.

### Cited Findings
- **RepairDesk on Capterra** (about 246 reviews, 93% positive): cons include persistent bugs. Older reviews (2018–19) say adding inventory is cumbersome, there is no FIFO, and separating live stock from sold stock was hard. Users report difficulty deleting inventory data (for example existing manufacturers) without erasing the whole inventory. The Xero integration "only works sometimes". Other complaints: occasional downtime, an outdated app, unclear job scheduling, and paid add-ons such as the RD phone number — [Capterra: RepairDesk reviews](https://www.capterra.com/p/146659/RepairDesk/reviews/); [Capterra: RepairDesk reviews p.2](https://www.capterra.com/p/146659/RepairDesk/reviews/?page=2)
- **RepairShopr on Capterra and G2:**
  - Support "used to [be] good… now it is mostly AI".
  - "Services are constantly broken and support ignores it".
  - The vendor does "very little… further development… more focused on their MSP product Syncro".
  - "Used to be good software 3-4 years ago, but now its broken everywhere".
  - A clunky interface, a weak mobile app, a high price, and inventory/price-list setup that "took a little more work than expected".
  - Ratings are around 4.4 on Capterra (127 reviews) and 4.6 on G2, with a starting price of $59.99 per month.

  — [Capterra: RepairShopr reviews](https://www.capterra.com/p/133945/RepairShopr/reviews/); [G2: RepairShopr reviews](https://www.g2.com/products/RepairShopr/reviews)
- RepairShopr has structural limitations: serialization can't be reversed and there are no variants — [RepairShopr KB: Inventory](https://repair.uservoice.com/knowledgebase/articles/1934851-inventory). Estimate approval didn't update the ticket or notify the team (undated) — [RepairShopr UserVoice](https://feedback.repairshopr.com/forums/165658-general/suggestions/5549115-make-estimate-approval-trigger-dashboard-update). Customer Purchases couldn't issue store credit or apply to an invoice (older, later rebuilt) — [RepairShopr UserVoice](https://repair.uservoice.com/forums/165658-general/suggestions/11150670-add-significant-functionality-to-customer-purchase)
- Syncro reviewers report "lots of outages and bugs, constant issues with new releases" — [Capterra: Syncro reviews](https://capterra.com/p/207618/Syncro/reviews/?page=4)
- **CellSmart** has a small review base (18 reviews, 4.5 average). The main con is that it is "too high for a large organization"; value for money is rated 4.1/5. Pricing is unclear ($99 per user per month in one listing, "from $80" in another), and there is a 1/5 outlier review — [Capterra: CellSmart reviews](https://www.capterra.com/p/150535/CellSmart-POS/reviews/); [Software Advice: CellSmart](https://www.softwareadvice.com/retail/cellsmart-profile); [SourceForge: CellSmart](https://www.sourceforge.net/software/product/CellSmart-POS)
- In RepairDesk, a mismatch between on-hand quantity and the number of serials blocks sales and reordering. That is a design trap shops hit when they mix serialized and non-serialized stock — [RepairDesk: Serialized Inventory Management](https://help.repairdesk.co/portal/en/kb/articles/manage-serialized-inventory-revamped)
- Vendors publish content on repair disputes, such as "Stop False Claims with Pre/Post Images" (Sept 2025), and the Dec 2025 drop-off routine is framed around preventing disputes. This suggests damage disputes at pickup are a common merchant pain — [RepairDesk blog: drop-off routine](https://blog.repairdesk.co/2025/12/23/the-two-minute-drop-off-routine-that-prevents-repair-disputes/)
- Shops also want to hide cost and margin from staff. RepairDesk employees can't see productivity reports, and a vendor post from August 2026 is titled "How to Stop Your Employees From Seeing Your Profit Margins" — [RepairDesk: Employee Productivity Report](https://help.repairdesk.co/portal/en/kb/articles/employee-productivity-report); [RepairDesk blog, Aug 2026](https://blog.repairdesk.co/2026/08/11/how-to-stop-your-employees-from-seeing-your-profit-margins/)
- Switching stories from RepairShopr to RepairDesk come from RepairDesk's own blog and comparison page, so they are biased. They claim RepairShopr sees fewer updates and slower bug fixes and that a migrating shop's costs fell by half — [RepairDesk vs RepairShopr](https://repairdesk.co/repairdesk-vs-repairshopr); [RepairDesk blog: Spa City iRepair switch, Apr 2025](https://blog.repairdesk.co/2025/04/25/why-spa-city-irepair-switched-from-repairshopr-to-repairdesk/)
- Being aggressive about enforcing device abandonment can backfire in public: a Denver shop's 85-plus lawsuits drew a backlash — [Yahoo/Denver7](https://www.yahoo.com/news/colorado-electronics-repair-shop-filed-130200275.html)

### Inferences
- **Avoid these design mistakes:**
  - Tracking-mode switches that can't be reversed, and a missing migration tool between serialized and quantity tracking.
  - Free-text condition fields instead of a controlled grade vocabulary.
  - No variants, which forces duplicate SKUs.
  - Stored quantities that can drift from the unit rows.
  - Weak bulk edit, merge and archive tools for catalogue reference data (brands, models).
  - Accounting that depends on fragile external syncs. PIXA's built-in accounting is an advantage here.
- **Build in from day one:**
  - Role-based hiding of cost and margin
  - Native WhatsApp Business messaging
  - Dispute-proof intake: mandatory photos, checklist and signature, with an immutable audit trail
  - Clear, inclusive pricing with no surprise paid add-ons for core features like SMS numbers
  - Reliability, and offline-tolerant POS (Daftra advertises offline desktop POS, which suggests Gulf merchants expect it)
- **Trust signals Gulf merchants are likely to value** (my inference): Arabic-first UI and receipts, ZATCA Phase-2 e-invoicing compliance (Daftra advertises it), and multi-branch stock visibility.

### Gaps
- **Reddit couldn't be accessed** (blocked to the research fetcher), so I have no first-hand content from r/mobilerepair or r/cellphonerepair.
- I didn't open G2 and Capterra pages in full; the ratings and counts reflect search-time snapshots from late 2026.
- I found no Arabic-language merchant reviews of Gulf phone-shop software (Daftra, Qoyod or others) on review platforms.
- I found no reviews of RepairQ (no recent public review base surfaced) or of Orderry's phone-shop use.
