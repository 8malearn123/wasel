# Saudi Arabia: regulatory and compliance requirements for a mobile-phone-shop POS / retail SaaS (PIXA), as of December 2026

Scope note: Saudi Arabia only. Sources by section:
- Sections 1–2: ZATCA's own guidelines and technical standards, read in full text (several were re-issued in May 2026).
- Section 5: official SDAIA and NCA texts.
- Sections 4 and 6–7: the official HRSD Labor Law pages and the CST anti-spam regulation, plus press and Big-4 reports.

The shared web-search budget ran out part-way through this research. Later items therefore rely on direct fetches of known pages. Several official sites (laws.boe.gov.sa, cst.gov.sa, moi.gov.sa, balady.gov.sa, mudad.com.sa, qiwa.sa) refused automated access. Rules that could not be checked against an official text are flagged under each section's Gaps.

## 1. ZATCA e-invoicing (Fatoora): phases, waves, invoice types, QR/TLV, XML and cryptographic stamp, CSID/EGS onboarding, ICV/PIH/UUID, clearance vs reporting, credit/debit notes, offline handling, solution providers, penalties

### Takeaway
Wave 25 (announced 24 July 2026) sets the bar at SAR 187,500, which is the voluntary VAT-registration threshold. It pulls almost every VAT-registered resident business into Phase 2 (integration) from 1 February 2027, so practically every VAT-registered phone shop will need a Phase-2-compliant system by early 2027. PIXA therefore has to act as a full Phase-2 "EGS" (e-invoice generation solution). That means:
- UBL 2.1 XML invoices, signed with ECDSA, carrying the 9-tag TLV QR code on simplified (B2C) invoices.
- Per-taxpayer CSIDs (cryptographic stamp identifiers, i.e. certificates) obtained by OTP onboarding.
- One unbroken invoice counter (ICV) and previous-invoice-hash (PIH) chain per EGS unit.
- B2C invoices reported to ZATCA within 24 hours, and B2B invoices cleared by ZATCA in real time before the buyer receives them.
- Credit/debit notes that reference the original invoice.
- Tamper-proof storage and documented failure handling.

### Cited Findings
**Legal phases and scope**
- Phase 1 (Generation) has applied since 4 December 2021. Invoices must be generated electronically by a compliant solution, with no fixed format. A QR code is mandatory on simplified invoices but not on standard tax invoices. No cryptographic stamp, UUID, hash or device registration is required. The solution must be able to connect to the internet. A paper invoice that is scanned or copied into electronic form does not count as an e-invoice. — [ZATCA Detailed Guidelines for E-Invoicing v2, May 2023, §4.2.1, §5.1–5.2](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- Phase 2 (Integration) has rolled out in waves since 1 January 2023. Requirements:
  - Invoices in XML, or PDF/A-3 with embedded XML.
  - UUID and hash in every invoice.
  - Solution units registered (onboarded) on Fatoora.
  - Standard invoices cleared in real time by API.
  - Simplified invoices stamped by the taxpayer's own solution and reported by API. — [ZATCA Detailed Guidelines §6.1–6.2](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- Who the e-invoicing regulation covers: taxable persons resident in the Kingdom, plus any customer or third party issuing a tax invoice on a taxable person's behalf. — [ZATCA Detailed Guidelines §3](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- VAT registration thresholds: registration is mandatory above SAR 375,000 of taxable supplies in 12 months and optional above SAR 187,500 of supplies or expenses. — [ZATCA Guideline for Tax Invoicing and Records, v3 May 2026, §3.2–3.3](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf)

**Phase 2 waves (status December 2026)**
- Wave 25 was announced by ZATCA on 24 July 2026.
  - Scope: taxpayers whose VAT-subject revenue exceeded SAR 187,500 in 2022, 2023, 2024 or 2025.
  - ZATCA will notify each targeted taxpayer and will give later waves at least 6 months' notice before their integration date. — [ZATCA news, Wave 25](https://zatca.gov.sa/en/MediaCenter/News/Pages/Wave25-E-invoicing.aspx)
  - Legal basis: Administrative Decision No. (1448-99-238) dated 07/02/1448H.
  - Integration starts 1 February 2027. No end date for the window has been published. — [EY Global Tax News, 10 Aug 2026](https://globaltaxnews.ey.com/news/2026-1705-saudi-arabia-announces-25th-wave-of-phase-2-e-invoicing-integration); [KPMG TaxNewsFlash, Jul 2026](https://kpmg.com/us/en/taxnewsflash/news/2026/07/saudi-arabia-e-invoicing-mandatory-for-taxpayers-with-revenue-above-sar-187500.html)
  - Wording conflict, resolved: ZATCA's English page says "by no later than February 1, 2027", and KPMG follows it ("must complete integration by February 1, 2027"). The Arabic page, which prevails, says "مع نظام (فاتورة) ابتداءً من 1 فبراير 2027م", i.e. integration *starts* on 1 February 2027.
  - Under either reading, a Wave 25 shop must be live on Phase 2 by early 2027. Earlier waves each had roughly a 3-month window after the start date.
  - The Arabic page also says ZATCA will notify "المجموعات المتبقية" (the remaining waves) at least six months before their integration date, so more waves are expected below SAR 187,500. — [ZATCA Arabic news, Wave 25](https://zatca.gov.sa/ar/MediaCenter/News/Pages/Wave25-E-invoicing.aspx)
- Earlier waves, as compiled by EY (threshold, reference years, integration window):

  | Wave | Revenue above (SAR) | Reference years | Integration window |
  |---|---|---|---|
  | 1 | 3bn | 2021 | 1 Jan–30 Jun 2023 |
  | 2 | 500m | 2021 | 1 Jul–31 Dec 2023 |
  | 3 | 250m | 2021/2022 | 1 Oct 2023–31 Jan 2024 |
  | 4 | 150m | 2021/2022 | 1 Nov 2023–29 Feb 2024 |
  | 5 | 100m | 2021/2022 | 1 Dec 2023–31 Mar 2024 |
  | 6 | 70m | 2021/2022 | 1 Jan–30 Apr 2024 |
  | 7 | 50m | 2021/2022 | 1 Feb–31 May 2024 |
  | 8 | 40m | 2021/2022 | 1 Mar–30 Jun 2024 |
  | 9 | 30m | 2021/2022 | 1 Jun–30 Sep 2024 |
  | 10 | 25m | 2022/2023 | 1 Oct–31 Dec 2024 |
  | 11 | 15m | 2022/2023 | 1 Nov 2024–31 Jan 2025 |
  | 12 | 10m | 2022/2023 | 1 Dec 2024–28 Feb 2025 |
  | 13 | 7m | 2022/2023 | 1 Jan–31 Mar 2025 |
  | 14 | 5m | 2022/2023 | 1 Feb–30 Apr 2025 |
  | 15 | 4m | 2022/2023 | 1 Mar–31 May 2025 |
  | 16 | 3m | 2022/2023 | 1 Apr–30 Jun 2025 |
  | 17 | 2.5m | 2022/2023 | 1 May–31 Jul 2025 |
  | 18 | 2m | 2022/2023 | 1 Jun–31 Aug 2025 |
  | 19 | 1.75m | 2022/2023 | 1 Jul–30 Sep 2025 |
  | 20 | 1.5m | 2022/2023 | 1 Aug–31 Oct 2025 |
  | 21 | 1.25m | 2022–2024 | 1 Sep–30 Nov 2025 |
  | 22 | 1m | 2022–2024 | 1 Oct–31 Dec 2025 |
  | 23 | 750k | 2022–2024 | 1 Jan–31 Mar 2026 |
  | 24 | 375k | 2022–2024 | 1 Apr–30 Jun 2026 |

  — [EY](https://globaltaxnews.ey.com/news/2026-1705-saudi-arabia-announces-25th-wave-of-phase-2-e-invoicing-integration). The Wave 23 and 24 deadlines are corroborated by [Kaidolab](https://kaidolab.com/blog/zatca-phase-2-waves-2026/), a secondary source.
- A secondary site claims that penalties of SAR 5,000–50,000 have applied since 1 July 2026. I found no official ZATCA source for this. — [VATupdate, 11 Aug 2026 (search snippet; the page returned 403)](https://www.vatupdate.com/2026/08/11/zatca-announces-wave-25-of-e-invoicing-threshold-halved-to-sar-187500-integration-deadline-1-february-2027/)

**Invoice types and mandatory content**
- When each invoice type is used:
  - Standard ("basic") tax invoice: for B2B/B2G supplies, and mandatory for any supply above SAR 1,000.
  - Simplified tax invoice: for B2C supplies of any value. It may also be used for B2B supplies below SAR 1,000. — [Tax Invoicing guideline §4.1.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf); [Detailed Guidelines §4.2.1(b)](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- ZATCA accepts that retail sellers may assume individual customers are non-taxable natural persons, unless there is reason to think otherwise (for example, the value or nature of the goods). — [Retail Sector guideline, Issue 3, May 2026, §12.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- Mandatory fields of a standard tax invoice (Implementing Regulations Art. 53(5)):
  - Title "Tax Invoice".
  - Issue date (YYYY-MM-DD) and time (HH:mm:ss), and the supply date if different.
  - A sequential number that uniquely identifies the invoice.
  - Supplier: legal name, address in the Kingdom, VAT number.
  - Buyer: name, address and VAT number. A buyer who is not VAT-registered must be identified by one of these, in this order of preference: TIN, CR, MOMRA licence, MHRSD licence, 700 number, MISA licence, national ID, GCC ID, Iqama, passport.
  - Each line: description, unit price, quantity, discount, net amount, VAT rate, VAT amount, gross amount.
  - Document level: discounts, taxable amount per rate or exemption, VAT amount in SAR, invoice total including VAT.
  - Special-treatment statements where they apply (self-billing, third-party issuance, deemed supply, export, summary invoice).
  - The QR code, which has been required on standard invoices since January 2023. — [Tax Invoicing guideline §4.2.3](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf)
- Minimum content of a simplified tax invoice (Art. 53(8)): issue date; supplier name, address and VAT number; description and quantity of the goods or services; total consideration including VAT; and either the VAT amount or a clear statement that the price includes 15% VAT. — [Retail guideline §12.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- Language: all fields must be in Arabic (Art. 66(2) of the Implementing Regulations). The Arabic text prevails, and any other language is treated as a translation.
  - Arabic or Hindi numerals are both acceptable.
  - Currency codes and symbols are allowed.
  - Dates must be ordered day/month/year.
  - Proper names (people, places, branches, product and brand names) may stay in Latin script.
  - The VAT amount must be stated in SAR, converted at the SAMA daily rate if the invoice is in another currency. — [Tax Invoicing guideline §4.2.1–4.2.2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf)
  - Bilingual invoices are allowed, but every field shown in the human-readable form must appear in Arabic. — [ZATCA Detailed Technical Guideline, FAQ](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- When invoices must be issued:
  - Simplified invoice: on the date of supply or of receipt of payment (in whole or in part), whichever comes first.
  - Standard invoice: no later than 15 days after the end of the month of supply.
  - An invoice is issued once, and its issue date may never be amended. — [Tax Invoicing guideline §4.5](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf)
- A summary tax invoice may cover all supplies made to the same customer within at most one calendar month. Once issued, separate invoices may not also be issued for those supplies. — [Tax Invoicing guideline §4.4](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf)
- Delivering the simplified invoice: in Phase 2 it must be given to the buyer immediately as a printed copy. Alternatively, if both parties agree, it may be shared electronically or in another human-readable form. — [Detailed Guidelines §4.2.2(b)](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- XML document types:

  | Document | Type code (BT-3) | Standard subtype (name attribute) | Simplified subtype (name attribute) |
  |---|---|---|---|
  | Invoice | 388 | "0100000" | "0200000" |
  | Credit note | 381 | "0100000" | "0200000" |
  | Debit note | 383 | "0100000" | "0200000" |
  | Prepayment invoice | 386 | "0100000" | "0200000" |

  The name attribute follows the pattern NNPNESB: NN is the subtype, then flags for third-party, nominal, export, summary and self-billed. — [ZATCA XML Implementation Standard v1.2, 19 May 2023, §11.2.1 and BR-KSA-06](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf)
- Address rules: if the buyer's country is SA, the standard invoice must carry the buyer's street, building number, postal code, city and district (BR-KSA-63). A B2B invoice to a buyer without a VAT number must carry another buyer ID (BR-KSA-81). — [XML Implementation Standard](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf)

**QR code (TLV) per phase**
- Encoding: Base64 TLV, at most 700 characters. Each tag is 1 byte and each length is 1 byte (the UTF-8 byte length of the value).
- Phase 1 tags (since 4 December 2021):

  | Tag | Content |
  |---|---|
  | 1 | Seller name |
  | 2 | Seller VAT number |
  | 3 | Invoice timestamp (date and time) |
  | 4 | Invoice total including VAT |
  | 5 | VAT total |

- Tags added in Phase 2 waves (from 1 January 2023):

  | Tag | Content |
  |---|---|
  | 6 | Hash of the XML invoice |
  | 7 | ECDSA signature |
  | 8 | ECDSA public key |
  | 9 | Simplified invoices and their notes only: ZATCA technical CA's ECDSA signature over the stamp's public key |

  — [Detailed Technical Guideline §6](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- Who produces the QR:
  - Standard invoices: the taxpayer generates the QR and Fatoora updates it during clearance.
  - Simplified invoices: the taxpayer's EGS must stamp the invoice and apply the 9-tag QR itself. — [Detailed Guidelines §4.2.2, §6.1](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- Validation: the QR can be checked with ZATCA's SDK (`fatoorah validateqr`) and scanned by consumers in the ZATCA mobile app. — [Detailed Technical Guideline](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)

**XML, hashing, stamp, rounding**
- Format rules: Phase 2 simplified invoices must be XML or PDF/A-3 with embedded XML, and they must be reported to Fatoora as XML (not PDF/A-3). — [Detailed Guidelines §4.2.2(a),(c)](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- Required chain fields: every invoice needs an invoice counter value (KSA-16, digits only; BR-KSA-33/34), a previous invoice hash (KSA-13; BR-KSA-61), a UUID and an issue time (BR-KSA-70).
- The first invoice's PIH is the Base64 SHA-256 of "0": `NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==`. — [XML Implementation Standard](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf)
- A cryptographic stamp (KSA-15) is mandatory on simplified invoices and their notes (BR-KSA-60). — [XML Implementation Standard](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf)
- Rounding rules in the XML standard:
  - Rounding is half-up.
  - All document-level totals are rounded to 2 decimals.
  - Only final results are rounded, never intermediate ones.
  - The VAT amount per VAT category (BT-110/BT-117) is rounded at document level, not built as a sum of rounded line VAT amounts (BR-CO-17: category taxable amount × rate / 100, rounded to 2 decimals).
  - Line VAT (KSA-11) and line amount with VAT (KSA-12) have at most 2 decimals (BR-KSA-DEC-03/04). Both are mandatory on standard invoices (BR-KSA-52/53).
  - KSA-12 must equal line net amount plus line VAT (BR-KSA-51).
  - A document-level rounding amount (BT-114, PayableRoundingAmount) exists. — [XML Implementation Standard §10, §13](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf)
- The VAT amount on an invoice must be rounded to the nearest halala, and the same rounded figures must be used in the VAT return. Unit prices may carry more decimals. — [Tax Invoicing guideline §4.2.4](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf); [Retail guideline §4.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)

**CSID onboarding and what an "EGS unit" is**
- OTPs:
  - Generated on the Fatoora portal, which uses single sign-on with ERAD credentials. There is no API for OTPs.
  - Valid for 1 hour; up to 100 per request.
  - Entered manually into the solution, or read automatically if the portal is opened from the EGS itself (single unit only). — [Detailed Technical Guideline §3.2–3.3, FAQ](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- Certificate signing request (CSR) fields:

  | Field | Content |
  |---|---|
  | Common Name | Unit name or asset tracking number |
  | EGS Serial Number | Solution provider name, model or version, serial |
  | Organization Identifier | VAT number (15 digits, starting and ending with 3) |
  | Organization Unit Name | Branch name (VAT groups: the member's 10-digit TIN) |
  | Organization Name | Taxpayer name |
  | Country | SA |
  | Invoice Type | Functionality map "TSXY", e.g. 1100 = both standard and simplified |
  | Location | Branch address where the unit sits, preferably the national short address; the website for e-commerce |
  | Industry | Industry or location |

  — [Detailed Technical Guideline §3.3.3](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- Onboarding steps: CSR → compliance CSID (issued by the e-invoicing platform; used only for compliance APIs) → compliance checks → production CSID (issued by the ZATCA CA; used for the clearance and reporting APIs).
  - A CSID is obtained once and "remains valid for multiple years".
  - Renewal revokes the old CSID.
  - The taxpayer must revoke a CSID if the key or unit is compromised, the unit is sold, lost or damaged, there was unauthorized onboarding, or the unit has a major upgrade. — [Detailed Technical Guideline §3.2.3, §3.3.4–3.3.5, FAQ](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- How ZATCA maps CSIDs to architectures (§3.5):
  - Centralized server, on-premises or cloud: "a CSID is required on the server for both signing and authentication… There should be one CSID per Taxpayer and also one CSID per unique sequence of generated documents."
  - Smart branch POS devices that sign and send their own invoices: one CSID per device.
  - "Dumb" POS terminals: need no CSID if the server stamps the invoice and applies the QR before it is shown to the customer. B2B invoices must still be cleared before the transaction completes. — [Detailed Technical Guideline §3.5.1–3.5.4](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- The stamping private key must be generated by the solution and must not be viewable or exportable; the vendor should protect it with a software or hardware key vault. Taxpayers must protect CSIDs from copying and misuse. — [Detailed Guidelines §5.4, §7.4](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- Joining a VAT group automatically revokes all of the member's CSIDs; units must be re-onboarded under the group VAT number.
- After VAT deregistration or suspension, the taxpayer keeps view-only portal access for 90 days.
- Fatoora and the sandbox can be reached from anywhere in the world. — [Detailed Technical Guideline FAQ](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)

**ICV / PIH chain rules**
- Each EGS unit must produce "a single sequence" covering both B2B and B2C documents.
- Each document's PIH equals the hash of the last document generated before it. This includes rejected documents, because ZATCA records their hashes too.
- Documents may be submitted out of order. Gaps in the sequence found in back-end checks are investigated and "may result in penalties".
- ICVs and UUIDs are never reused; a resubmission after rejection gets a new ICV, UUID, hash and timestamp.
- There is no need to wait for clearance before generating the next invoice, because the ZATCA stamp is not part of the hash.
- A duplicate submission is not rejected, but ZATCA counts the invoice once, by UUID and hash.
- There is no bulk reporting. — [Detailed Technical Guideline §4.3, FAQ](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- Prohibited functions in any compliant solution:
  - Resetting the invoice counter.
  - More than one invoice sequence per EGS unit at any time.
  - Changing the system date or time.
  - Deleting or editing invoices after issue ("cancel" only by credit note plus a new invoice).
  - Editing or deleting logs.
  - Anonymous access, or default or factory passwords (users must reset the password on first use).
  - Missing user-session logging. — [Detailed Guidelines §5.4, §5.6, §6.5](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)

**Clearance vs reporting**
- Reporting (B2C):
  - The seller stamps the invoice and adds the QR itself; ZATCA does not stamp simplified documents.
  - Simplified invoices, credit notes and debit notes go to the Reporting API within 24 hours.
  - Possible responses: accepted, accepted with warnings, or rejected. — [Detailed Technical Guideline §4.3.1](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- Clearance (B2B):
  - Standard documents must be cleared before they are given to the buyer, and are valid only once they carry ZATCA's stamp. Fatoora returns the stamped document and the updated QR.
  - If ZATCA disables clearance, the API returns HTTP 303, and the document is then sent through the Reporting API with no stamp. — [Detailed Technical Guideline §4.3.2, FAQ](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- Fatoora stores only the fields in ZATCA's specification and drops any extra fields. — [Detailed Technical Guideline §4.3](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)
- Warnings and rejections:
  - "Accepted with warnings" must not be resubmitted, but repeated warnings may be penalized.
  - A rejected B2C report can be fixed and resubmitted as a new document (new ICV, UUID and hash; keep the transaction date) without reissuing it to the customer. VAT stays due regardless.
  - A rejected B2B clearance requires a new invoice with an updated date.
  - Conflicting FAQ answer: another FAQ says that an invoice reported as "NOT_REPORTED" is invalid and must be cancelled by credit note and reissued. — [Detailed Technical Guideline FAQ](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)

**Offline and failure handling**
- ZATCA's failure matrix:

  | Situation | What to do |
  |---|---|
  | ZATCA overloaded | Keep retrying |
  | ZATCA down | Share the generated e-invoice; resubmit once fixed |
  | Seller has no internet | Report the failure to ZATCA, share the e-invoice, resubmit later |
  | No power or broken device | Report the failure, keep trading, regenerate the e-invoices once fixed |

  — [Detailed Guidelines §10](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- B2C when offline: the seller has 24 hours to report and the device can auto-send once back online. If 24 hours pass, the seller must notify ZATCA through the website form, then notify again on recovery. If ZATCA is unresponsive, keep retrying at intervals and keep evidence of the attempts. — [Detailed Guidelines §10](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- B2B when ZATCA is down:
  - Retry for about 5 minutes, then share the uncleared invoice and keep records.
  - Keep retrying about every 15 minutes, then share the cleared invoice.
  - An uncleared invoice "will not be eligible for VAT deduction" for the buyer.
  - If the device fails: issue manual invoices, then generate and report the e-invoices with the original transaction date once fixed. — [Detailed Guidelines §10](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- Incidents that stop invoice generation must be notified through ZATCA's failure-notification service, and all invoices issued during the downtime must later be cleared or reported in compliant XML. — [Detailed Technical Guideline FAQ](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf); [ZATCA failure notification service](https://zatca.gov.sa/en/E-Invoicing/FailureNotifications/Pages/VerifyTaxpayer.aspx)
- The solution must be able to save and archive e-invoices in XML without an internet connection. — [Detailed Guidelines §5.4](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)

**Credit and debit notes**
- Under Art. 54 of the Implementing Regulations, every note must reference the original invoice it relates to. In XML this is the BillingReference ID (BT-25, mandatory; BR-KSA-56), and the note must give a reason (KSA-10, mandatory; BR-KSA-17). — [Detailed Technical Guideline FAQ](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf); [XML Implementation Standard](https://zatca.gov.sa/ar/E-Invoicing/SystemsDevelopers/Documents/20230519_ZATCA_Electronic_Invoice_XML_Implementation_Standard_%20vF.pdf)
- New deadline from the 2025 amendments: notes must be issued within 15 days after the end of the month in which the triggering event occurred. Board Resolution 01-06-24 (19 November 2024) took effect on 18 April 2025. — [ZATCA guideline on IR amendments, April 2025](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Amendments-to-the-Implementing-Regulation-of-%28VAT%29.PDF); [Tax Invoicing guideline §7.2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf)
- One note may adjust several invoices to the same customer, provided it references each original invoice. — [Tax Invoicing guideline §7.2.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf)
- Notes are cleared or reported exactly like invoices. — [Detailed Technical Guideline §4](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)

**Storage and archiving**
- E-invoices may be stored on an on-premises server in the Kingdom or in the cloud, "according to the provisions in VAT Law, VAT Implementing Regulation, E-Invoicing Regulation". If hosted in the cloud, the data must be reachable through a direct link that can be given to ZATCA.
- The system must allow export to an external archive.
- File naming: VAT number + timestamp + invoice reference number.
- National Cybersecurity Authority (NCA) rules "may apply" as well. — [Detailed Guidelines §5.4–5.5](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- See section 2 below for the separate VAT record-location rule (server inside the Kingdom).

**Solution providers**
- ZATCA publishes an "indicative" directory of e-invoicing solution providers that passed its Phase 1 or Phase 2 qualification. ZATCA states the list "is not considered as an approval" or certification and is not binding on taxpayers.
- Taxpayers may use an unlisted provider as long as the solution is compliant.
- Providers apply through a published application link. The page was last updated on 6 August 2025. — [ZATCA Solution Providers Directory](https://zatca.gov.sa/en/E-Invoicing/SolutionProviders/Pages/SolutionProvidersDirectory.aspx)
- Per ZATCA's FAQs (seen only in search-result summaries, not read in full), qualification involves an application, a demonstration to ZATCA and signing a Memo of Cooperation. — [ZATCA e-invoicing FAQ pages](https://zatca.gov.sa/en/E-Invoicing/Introduction/FAQ/Pages/FAQ_037.aspx)
- The CSR's "EGS Serial Number" names the solution provider, model or version, and serial, so ZATCA can see which vendor issued each invoice. — [Detailed Technical Guideline §3.3.3](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-invoicing-Detailed-Technical-Guideline.pdf)

**Penalties**
- The field-violation ladder (Board reclassification decision effective 30 January 2022):

  | Occurrence | Penalty |
  |---|---|
  | First | Notice |
  | Second | SAR 1,000 |
  | Third | SAR 5,000 |
  | Fourth | SAR 10,000 |
  | Fifth and after | SAR 40,000 |

  A violation repeated more than 12 months after it was discovered counts as a new first violation.
- E-invoicing violations covered by this ladder:
  - Not issuing or saving invoices and notes electronically.
  - Not keeping them in the prescribed format.
  - Not notifying ZATCA of malfunctions.
  - No QR code.
  - Prohibited functions present in the system.
  - Deleting or modifying invoices or notes after issue.
- General VAT violations on the same ladder include: not issuing a tax invoice, missing invoice elements, not keeping records for the retention period, not issuing credit/debit notes, and miscalculating tax. — [ZATCA simplified guide to reclassification of VAT field violations](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/VAT%20Violations%20Penalties_EN.pdf)
- The May 2026 Retail guideline says field violations start with notice and education plus a correction period of **30–60 days**. The 2022 guide said up to 3 months, so the correction period appears to have been updated. — [Retail guideline §13](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- ZATCA's original announcement of 16 November 2021, for Phase 1:
  - Not issuing e-invoices: fines "starting at" SAR 5,000.
  - Deleting or amending e-invoices after issue: fines "starting at" SAR 10,000.
  - Warning first for: no QR code on simplified invoices, omitting the buyer's VAT number on tax invoices, and not notifying ZATCA of malfunctions.

  The January 2022 reclassification later put e-invoice violations on the notice-first ladder above. — [ZATCA news, E-invoicing violations and fines](https://zatca.gov.sa/en/MediaCenter/News/Pages/E-invoicing-Violations-Fines.aspx)

**Current technical specification versions**
- ZATCA's e-invoice specifications page, last updated 12 January 2026, still lists the XML Implementation Standard and the Data Dictionary dated 19 May 2023, each as a final ("vF") file and a track-changes file. No newer version was published as of that update. — [ZATCA E-Invoice specifications](https://zatca.gov.sa/en/E-Invoicing/SystemsDevelopers/Pages/E-Invoice-specifications.aspx)
- Non-field VAT penalties (doubled if repeated within 3 years):

  | Violation | Penalty |
  |---|---|
  | Late VAT registration | SAR 10,000 |
  | Incorrect return | 25% of the difference, adjustable between 0% and 50% |
  | Late filing | 5–25% of the tax |
  | Late payment | 5% per month |
  | Collecting VAT without being registered | Up to SAR 100,000 |

  — [Retail guideline §13](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)

### Inferences
- **Multi-tenancy:** every tenant (VAT number) needs its own onboarding and CSIDs, because the CSR's Organization Identifier is the taxpayer's VAT number. PIXA cannot sign for many merchants with a single certificate. Onboarding must be in-product: the merchant pastes an OTP from the Fatoora portal, and PIXA generates the key pair and CSR, runs the compliance checks and stores the production CSID.
- **Choosing the EGS unit:** the cloud-server model (ZATCA §3.5.1/§3.5.4) fits a React web POS. Make PIXA's server the EGS and keep the POS terminals as "dumb" clients. Use one EGS/CSID per branch (or per tenant) and a strictly serialized ICV/PIH chain per EGS. Per branch is preferred: it matches the CSR "Organization Unit Name" and "Location" fields and spreads lock contention. Give the online store its own EGS with Location set to the website.
  - Trade-off: true offline B2C selling would need on-device stamping, meaning a CSID and non-exportable key on each terminal, which is hard in a browser. A server-stamped design can only queue unsigned drafts offline. Those drafts are not compliant invoices, which would push the shop into ZATCA's "failure" procedure.
- **Chain integrity:** generate invoices in a database transaction that takes the next ICV and the last hash per EGS under a row lock. Never delete or renumber; chain rejected documents too.
- **Timing logic:** report B2C invoices within 24 hours, with a retry queue and an alert before 24 hours pass. Clear B2B invoices synchronously before printing. Handle the 303 "clearance disabled" response.
- **Credit notes:** a credit-note workflow for returns and post-sale price changes is mandatory, must reference the original invoice and give a reason, and must be issued within 15 days after month-end.
- **Arabic templates:** printed receipts and A4 invoices need Arabic for every field (bilingual allowed), titled "فاتورة ضريبية مبسطة" or "فاتورة ضريبية". Phone model names may stay in Latin script.
- **Non-VAT shops:** shops that are not VAT-registered (below SAR 375k and not voluntarily registered) are outside the e-invoicing regulation. PIXA needs a "non-VAT" tenant mode with no VAT or QR and with "tax invoice" titles suppressed.
- **Vendor listing:** consider applying to ZATCA's solution-provider qualification. It is not mandatory, but it is a trust signal in sales.

### Gaps
- No official end date for the Wave 25 integration window (EY: "does not give an end date"). No Wave 26 had been announced in the sources reviewed, and no floor threshold is published.
- The XML standard and Data Dictionary are confirmed current (19 May 2023, per ZATCA's page updated 12 January 2026). Not re-checked: the Security Features Implementation Standard, the API documentation and the current SDK version. Re-verify on ZATCA's developer portal before building.
- The exact CSID validity period ZATCA only says "multiple years".
- Whether ZATCA formally revised the e-invoicing penalty amounts in 2025–2026: secondary sources mention SAR 5,000–50,000 and a 60-day correction window, but no official table was found.
- Detailed solution-provider qualification criteria were not retrieved.

## 2. VAT specifics: 15% rate, VAT-inclusive price display, rounding, profit-margin scheme for used phones and trade-ins, deposits, discounts, coupons, loyalty points, vouchers and gift cards, returns, records

### Takeaway
VAT is 15%, and every price shown to the public (shelf, print, online) must include VAT. VAT is backed out as 15/115 and rounded to the halala. The profit-margin scheme applies only to second-hand goods that ZATCA designates, and so far that means used cars only. A shop's resale of used phones and trade-ins is therefore taxed on the full selling price.
- **Trade-ins:** non-monetary consideration, so they do not reduce the VAT base.
- **Repair deposits:** VAT is due on receipt and needs a prepayment invoice.
- **Discounts and discount coupons:** reduce the VAT base.
- **Gift cards (qualifying vouchers):** not taxed when sold, taxed when redeemed.
- **Single-merchant loyalty rewards:** no extra VAT.
- **Returns:** need credit notes.

Tax records must be kept for at least 6 years, in Arabic. For resident taxpayers, ZATCA says they must sit on a server inside the Kingdom.

### Cited Findings
- **Rate and formula:** the standard rate is 15%. VAT = VAT-inclusive price × 15/115, and supply value = price × 100/115. If the VAT or the taxable total has fractions of a halala, the VAT on the invoice is rounded to the nearest halala. Example: SAR 1,320 gives VAT of SAR 172.17. — [ZATCA Retail Sector guideline, Issue 3 May 2026, §4.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **Price display:** "In all cases, the price advertised in the local market for goods and services must include VAT". ZATCA applies this to prices in print, online and in-store. A shelf price shown without VAT, with VAT added at the till, is not allowed (FAQ 1). The guideline cites Art. 25(2) of the GCC Unified VAT Agreement.
  - "Advertised price" means any price published or displayed to the public by physical or electronic means.
  - If the parties agree a price different from the advertised one, VAT is calculated on the actual consideration. — [Retail guideline §2, §4.2.1, FAQ](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
  - The Ministry of Commerce (2020) says prices on price tags are final, VAT-inclusive and must match the price charged at the cashier. — [MoC news](https://mc.gov.sa/en/mediacenter/News/Pages/04-08-20-01.aspx); [Saudi Gazette](https://saudigazette.com.sa/article/596261/SAUDI-ARABIA/Price-tags-displayedon-products-must-include-VAT-Ministry)
- **VAT certificate:** a resident VAT-registered person must display its VAT registration certificate at its principal place of business, every branch and its electronic channels (that is, the online store). — [Retail guideline §12.4](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **Profit-margin scheme (Art. 48 of the Implementing Regulations):**
  - Optional, and needs ZATCA approval.
  - Applies only to second-hand goods located in the Kingdom that are "of a type identified by ZATCA as eligible", bought from a non-taxable person, from a taxable person selling outside their business, or from another margin-scheme supplier.
  - Any other used goods are taxed on the full consideration.
  - ZATCA has designated only **used cars**, from 1 July 2023. Conditions: a qualified car, located and previously used in the Kingdom, a VAT-registered licensed car dealer, and ZATCA approval. — [Retail guideline §10.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf); [Tax Invoicing guideline §5.4](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf); [PwC, 2023](https://pwc.com/m1/en/services/tax/me-tax-legal-news/2023/saudi-arabia-eligible-used-goods-and-the-profit-margin-method-effective-date-and-legal-requirements.html); [ZATCA used-cars guideline](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Simplified-Guideline-for-Calculation-of-Value-Added-Tax-on-the-Profit-Margin-for-Qualified-Used-Cars.pdf)
  - Where the scheme does apply: the buyer must issue a purchase document to the non-taxable seller. That document is not a tax invoice but must meet IR requirements. The sales invoice must not show VAT separately and must state "VAT has been charged on the profit margin". — [Tax Invoicing guideline §5.4.1–5.4.2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf)
- **Trade-ins:** a trade-in is partial payment by "non-monetary consideration" valued at fair market value and added to the cash paid. ZATCA's example: a TV sold for SAR 1,200 with a SAR 200 trade-in credit carries VAT of 1,200 × 15/115 = SAR 156.52. An item with negligible resale value (old tyres) is treated instead as a discount. — [ZATCA Guideline on Promotional Offers, 2nd ed. May 2026, §4.1.2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-on-Promotional-offers-under-VAT-Provisions.pdf)
- **Tax point and advance payments (repair deposits):**
  - VAT is due at the earliest of: the supply date, the invoice date, or receipt of the consideration (to the extent received).
  - For a service, the supply date is when performance is completed.
  - ZATCA's deposit example: a 10% deposit of SAR 950 is invoiced and paid on 10 December. VAT of SAR 123.91 is declared in December's period, and the balance is declared when it is invoiced. — [Retail guideline §5.1–5.2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
  - Receiving an advance "necessitates issuance of a tax invoice". In e-invoicing, the advance invoice uses type code 386 and the final invoice uses 388 with:
    - PrepaidAmount (BT-113), VAT-inclusive.
    - The prepayment invoice's ID, date and time, and its UUID (optional for now, to become mandatory).
    - Prepaid taxable and VAT amounts per VAT category (KSA-31 to KSA-34).
  - These amounts are rounded to 2 decimals. If the advance exceeds the final invoice, the excess is refunded through a credit note. — [Detailed Guidelines §8](https://zatca.gov.sa/en/E-Invoicing/Introduction/Guidelines/Documents/E-Invoicing_Detailed__Guideline.pdf)
- **Discounts and coupons:**
  - VAT is charged on the discounted consideration.
  - Discounts granted after the sale (price matching, early payment, returns) need a credit note. Output VAT is adjusted in the period the discount is granted or the note issued, whichever is earlier (Art. 54(1) of the Implementing Regulations).
  - Example: price-matching a SAR 2,200 TV down to SAR 2,000 is done through a credit note. — [Retail guideline §4.2.2, §6.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
  - A discount voucher or coupon is a "non-qualifying voucher": redeeming it is simply a discount on the price. — [Promotional Offers guideline §7.5](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-on-Promotional-offers-under-VAT-Provisions.pdf)
- **Vouchers and gift cards:**
  - A "qualifying voucher" (Art. 19(3) of the Implementing Regulations) must be accepted as consideration and must name the goods, services or supplier.
  - Issuing one, with or without payment, is not a supply.
  - Reselling an existing voucher is not a supply unless the price exceeds face value; only the excess is taxed.
  - On redemption, VAT is due on the goods supplied, with the face value counted as non-monetary consideration.
  - A document that evidences an advance payment for a known supply is not a qualifying voucher and is taxed at issuance as an advance payment. — [Retail guideline §8.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf); [Promotional Offers guideline §7](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-on-Promotional-offers-under-VAT-Provisions.pdf)
- **Loyalty:**
  - Stamp cards ("10th one free") and single-supplier points schemes: redeeming a reward is not a nominal (deemed) supply, because it was paid for through earlier purchases. Surrendering points is not separate consideration, and VAT on the reward items' cost is deductible.
  - Multi-party schemes: the supplier who honours the redemption accounts for VAT on that supply.
  - ZATCA has a separate "VAT Bulletin on Loyalty Program Treatment". — [Promotional Offers guideline §8](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-on-Promotional-offers-under-VAT-Provisions.pdf); [Retail guideline §8.2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **"Free" goods:**
  - A free item bundled with a paid sale (for example a free accessory with a phone) is a discount spread across the bundle, with no separate supply. ZATCA's example is a laptop with a "free" printer.
  - Standalone free gifts are deemed supplies, except when their fair market value is at most SAR 200 per customer per year and the total is at most SAR 50,000 per year. — [Retail guideline §7.2, FAQ 2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **Warranties:**
  - A standard warranty included in the price is part of one single supply.
  - An optional extended warranty or service plan is a separate supply, and its value must be allocated and shown on the invoice.
  - A manufacturer's repair under warranty, including parts, is not a supply. — [Retail guideline §4.3, §9.3](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **Returns and inventory loss:**
  - Returns and cancellations require a credit note and an output-VAT adjustment.
  - Lost or stolen stock needs no input-VAT adjustment, but it must be recorded, and ZATCA may ask for evidence such as a police report. — [Retail guideline §9.2, §9.5](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **Bad debts:** VAT can be recovered after 12 months, with a CPA write-off certificate, for unrelated parties, and with legal action if the debt exceeds SAR 100,000. — [Retail guideline §6.2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **Cash accounting:** allowed only with ZATCA approval, if taxable supplies are at most SAR 5,000,000 in both the prior and current year. — [Retail guideline FAQ 3](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **Returns filing and corrections:**
  - VAT returns are monthly or quarterly, and both the return and the payment are due by the last day of the following month.
  - Errors above SAR 15,000 must be disclosed within 20 days through an amended return. Smaller errors are corrected in the next return (Art. 63 of the Implementing Regulations). — [Retail guideline §12.2, §12.5](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **Records (Art. 66 of the Implementing Regulations):**
  - "Records must be retained within the Kingdom in electronic form (with access to the relevant server…). In cases where the taxable person is resident in the Kingdom, the computer or server must be located within the Kingdom."
  - A permanent establishment of a non-resident may use a centralized system abroad if a workstation in the Kingdom gives access.
  - Original supporting documents must be kept locally. Data entry and processing must be documented, and anti-tampering controls are required. ZATCA may run automated reviews of the software.
  - Records must be in Arabic, and electronic data must be entered in Arabic.
  - Retention: at least 6 years from the end of the tax period. Movable capital assets: the adjustment period plus 5 years. Real estate: 15 years.
  - A third party may keep the records, but the taxpayer remains responsible. — [Tax Invoicing guideline §8.3](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf); [Retail guideline §12.3](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
  - Possible conflict: the e-invoicing guideline separately allows cloud storage if ZATCA gets a direct link (see section 1).
- **Electronic marketplaces (from January 2026, Art. 47(3) of the Implementing Regulations):** a marketplace that facilitates supplies by non-registered resident sellers is deemed to have bought and resold them, and must collect VAT. Platforms limited to payments, advertising or redirecting customers are not marketplaces. — [IR amendments guideline](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Amendments-to-the-Implementing-Regulation-of-%28VAT%29.PDF)

### Inferences
- **Pricing engine:** store prices VAT-inclusive.
  - Derive each line's net as round_half_up(gross × 100/115, 2) and line VAT = gross − net, so that line net + line VAT = line gross (BR-KSA-51).
  - Compute the invoice VAT per category at document level from the summed net (BR-CO-17). Expect occasional 0.01 differences on multi-line baskets and reconcile them explicitly.
  - Never round intermediate values. Use the same rounded figures in the VAT return reports.
- **Trade-ins:** model as a tender (payment method), not as a discount, so VAT stays on the full price of the new phone.
  - Phones bought from individuals carry no input VAT, and their resale bears 15% on the full price. Margin reports must show this, because the margin scheme is unavailable for phones.
  - Keep a purchase record for each trade-in (date, price, IMEI, seller identity) for inventory, cost and audit. Section 4 covers whether any police or regulatory register is also required.
- **Repair deposits:** issue a simplified prepayment invoice (type 386, subtype 0200000) when the deposit is taken. The final repair invoice (388) deducts the deposit through PrepaidAmount. A refund of an unused deposit needs a credit note. Deposit receipts must therefore be e-invoices, not informal vouchers.
- **Coupons and loyalty:** coupons and points redemptions should reduce the line or invoice price (an allowance) so that VAT is charged on cash actually paid. Rewards given free against points need no VAT under a single-merchant scheme. Gift cards should be tracked as a liability with no VAT at sale and VAT at redemption.
- **Returns and price adjustments:** exchanges and refunds must create credit notes that reference the original invoice, within the 15-day post-month deadline. Store credit issued on a return can be treated as a voucher (no VAT at issuance).
- **Hosting:** ZATCA's records guidance says resident taxpayers' records must be on servers in the Kingdom. That is a strong argument for hosting the tax ledger and the e-invoice XML archive, at minimum, in a Saudi region, with at least 6 years' retention and Arabic data. US/EU-hosted Supabase may not satisfy Art. 66(3) as ZATCA interprets it.
- **Online store:** must show VAT-inclusive prices and the merchant's VAT certificate. If PIXA ever aggregates several shops into one marketplace, check the 2026 deemed-supplier rule.

### Gaps
- The verbatim Implementing Regulations article on price display was not retrieved; ZATCA cites Art. 25(2) of the Unified VAT Agreement.
- The ZATCA "VAT Bulletin on Loyalty Program Treatment" was not read.
- No evidence was found of ZATCA adding phones or electronics to the margin-scheme list as of December 2026. A ZATCA Arabic profit-margin page showed a 26 May 2026 update whose content was not visible.
- How ZATCA reconciles the cloud-storage allowance in the e-invoicing guideline with the "server within the Kingdom" record rule in Art. 66(3) needs a ZATCA ruling or a check with an adviser.

## 3. Consumer protection and commerce: price display, Arabic receipts, returns and exchanges, warranties, the E-Commerce Law for the online store, business registration

### Takeaway
A new Saudi **Consumer Protection Law** (76 articles) was approved by Cabinet on 10 November 2026 and, per press reports, published in Umm Al-Qura on 27 November 2026. It takes effect 180 days after publication, around late May 2027, and repeals the E-Commerce Law (2019), the Anti-Commercial Fraud Law and the Commercial Data Law. Its main provisions for a phone shop:
- Minimum warranties: 2 years for new goods, and at least 1 year for used goods by agreement.
- Prices must include all taxes and fees, and surcharges for a particular payment method are banned.
- A 7-day withdrawal right for distance sales, with refund within 14 days.
- Repair shops must get explicit consent to an estimate and itemize parts on the invoice.
- Unsolicited electronic advertising without prior explicit consent is banned.

Until it takes effect, the 2019 E-Commerce Law (7-day return right) governs the online store. VAT rules separately require Arabic invoices and VAT-inclusive prices (section 2).

### Cited Findings
- **New Consumer Protection Law: approval, publication, effective date**
  - Cabinet approved it on Tuesday 10 November 2026. Umm Al-Qura carried the approval news on 13 November. As of 21 November, publication of the full text was unconfirmed.
  - It takes effect 180 days after full publication, and implementing regulations are still pending. — [Horus Valley (secondary blog)](https://www.horusvalley.com/saudi-consumer-protection-new-law/)
  - Al Rayah reports publication in Umm Al-Qura on Friday 27 November 2026: 76 articles in 10 chapters, effective 180 days after publication, with the executive regulations due within the same period. It replaces the Anti-Commercial Fraud Law, the E-Commerce Law and the Commercial Data Law, and repeals Art. 2 of the Commercial Agencies Law. — [Al Rayah](https://alrayah.sa/320683/)
  - Royal Decree number: not found in either source.
- **Warranties under the new law**
  - New products: at least 2 years from delivery. Services: at least 1 year.
  - Used products: may be agreed at no less than 1 year (Horus Valley says the default is 2 years, reducible by agreement to at least 1).
  - The warranty survives a transfer of ownership.
  - Remedies for breach: repair, replacement, return or refund at no cost to the consumer, as detailed in the executive regulations.
  - Spare parts and maintenance must be available for the product's expected life. — [Al Rayah](https://alrayah.sa/320683/); [Horus Valley](https://www.horusvalley.com/saudi-consumer-protection-new-law/)
- **Repair shops (directly relevant to PIXA's repairs module)**
  - Maintenance centres must tell the consumer the needed repairs, their duration and cost, and must obtain **explicit approval before starting work**.
  - They must issue an invoice listing the work done and the parts replaced. — [Al Rayah](https://alrayah.sa/320683/)
- **Price display and offers under the new law**
  - Prices must include all mandatory taxes, fees and costs.
  - Where the same item carries different prices in one store, the consumer gets the lower price unless an unintentional error is proven.
  - Discounts announced outside sale seasons must show the discounted price and the lowest previous price, over a period the regulations will set.
  - Surcharges for using a particular payment method and fake discounts are banned. — [Al Rayah](https://alrayah.sa/320683/)
- **Banned practices under the new law:**
  - Advertising limited offers without enough stock, or advertising unavailable products.
  - Fake reviews.
  - Misleading wording that blocks returns ("no return/no exchange" style).
  - Fees not set out in the contract.
  - Refusing to deal with a consumer without a legitimate reason.
  - Planned obsolescence.
  - Undisclosed advertising.
  - **"Sending direct electronic ads without prior, explicit consent"**.
  - Running prize contests without a licence. — [Al Rayah](https://alrayah.sa/320683/)
- **Distance and e-commerce sales under the new law**
  - Delivery within 15 days unless otherwise agreed. If delivery is late, a refund is due within 14 days of the cancellation notice.
  - Withdrawal within 7 days without giving reasons, subject to exceptions (for goods, counted from delivery).
  - The merchant refunds within 14 days of the notice, by the original payment method unless otherwise agreed, and may wait until it receives the goods or proof of shipment.
  - The consumer normally pays return shipping for a no-fault return.
  - An electronic order may be corrected within 24 hours.
  - Defects must be notified within 60 days of discovery. — [Al Rayah](https://alrayah.sa/320683/); [Horus Valley](https://www.horusvalley.com/saudi-consumer-protection-new-law/)
  - Before payment, merchants should display their trade name, address, a direct contact method, an accurate description and the final price including taxes and fees. — [Horus Valley](https://www.horusvalley.com/saudi-consumer-protection-new-law/)
- **Penalties under the new law**
  - Administrative: fines up to SAR 100,000; suspension or closure for up to 90 days; blocking of websites; recalls; bans on providing services.
  - Criminal, for specified cases such as repeat offences or ignoring court decisions: up to 2 years' imprisonment and/or a fine up to SAR 8 million. — [Al Rayah](https://alrayah.sa/320683/)
- **Current E-Commerce Law (in force until the new law takes effect)**
  - Royal Decree M/126 dated 7/11/1440H.
  - Merchants must disclose their identity and contact details and give clear product, price, shipping-fee and return-policy information before the contract.
  - Consumers may return within 7 days of receipt. Exceptions include perishable goods, custom-made items, unsealed sealed goods, digital products already downloaded, newspapers, and dated services.
  - The consumer pays return shipping for a no-fault return; the merchant pays for defective goods.
  - Refund within 14 days of receiving the returned product.
  - Consumers' personal and financial data must be protected. — [Law-firm article (abdulfatah-alhazmi.com), 2026](https://abdulfatah-alhazmi.com/%D8%AD%D9%82%D9%88%D9%82-%D8%A7%D9%84%D9%85%D8%B3%D8%AA%D9%87%D9%84%D9%83-%D9%81%D9%8A-%D8%A7%D9%84%D9%85%D8%AA%D8%A7%D8%AC%D8%B1-%D8%A7%D9%84%D8%A5%D9%84%D9%83%D8%AA%D8%B1%D9%88%D9%86%D9%8A%D8%A9/)
  - This summary gives no article numbers and states no 15-day delivery rule.
- **Physical-store returns today**
  - A Saudi accounting-software vendor says the Ministry of Commerce allows return or exchange within 15 days for defective or non-conforming goods, and that the Ministry only "recommends" stating the policy on invoices or the website.
  - The vendor cites no official Ministry document, so the figure is weak. — [Qoyod blog, updated 10 Sep 2026](https://www.qoyod.com/blog/sales-management/%D8%A7%D9%84%D8%A7%D8%B3%D8%AA%D8%A8%D8%AF%D8%A7%D9%84-%D8%A7%D9%84%D8%A7%D8%B3%D8%AA%D8%B1%D8%AC%D8%A7%D8%B9/)
  - Consumers complain through the "Balagh Tijari" app or the 1900 line. — [Qoyod blog](https://www.qoyod.com/blog/sales-management/%D8%A7%D9%84%D8%A7%D8%B3%D8%AA%D8%A8%D8%AF%D8%A7%D9%84-%D8%A7%D9%84%D8%A7%D8%B3%D8%AA%D8%B1%D8%AC%D8%A7%D8%B9/); [ZATCA price-display search summary citing the MoC](https://mc.gov.sa/en/mediacenter/News/Pages/04-08-20-01.aspx)
- **Arabic receipts:** VAT invoices, including B2C receipts, must have every field in Arabic, with bilingual allowed (Art. 66(2) of the VAT Implementing Regulations). — [Tax Invoicing guideline §4.2.1](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-for-Tax-Invoicing-and-Records-under-VAT-Provisions.pdf)

### Inferences
- **Repairs module:** before the new law takes effect (around May 2027), build an estimate-and-approval step. It should record the diagnosis, the estimated cost and duration, and the customer's explicit approval (signature or OTP and timestamp), with re-approval when the estimate changes. The final invoice should list the work done and the parts replaced. A repair warranty of at least 1 year for services should be tracked per job.
- **Warranty tracking:** track warranty per serialized item (IMEI): 2 years for new phones, and at least 1 year for used phones unless longer terms are agreed. Print warranty terms on the receipt, and support claims (repair, replacement, refund) linked to the original invoice. The receipt is also proof of purchase.
- **Price controls:** check that shelf, online and POS prices agree and show the lowest previous price on discount labels. Block card surcharges. Avoid "no returns" wording on receipts.
- **Online store:** a disclosure block (trade name, CR, address, contact, VAT certificate). Pre-checkout totals including VAT and delivery. A 7-day withdrawal workflow with exceptions (opened sealed or customized goods). Refunds within 14 days to the original method. A 24-hour order-correction window. Delivery-SLA tracking of 15 days or the agreed time.
- **Marketing:** SMS, WhatsApp and email campaigns need recorded, explicit prior opt-in per customer, with a timestamp and channel. This matches the PDPL marketing rules (section 5).

### Gaps
- Not retrieved: the official Umm Al-Qura or BOE text of the new Consumer Protection Law, its Royal Decree number and its exact effective date. Both sources are press or blog reports, and the implementing regulations have not been issued.
- The official E-Commerce Law text and article numbers, and its Implementing Regulations, were not retrieved because search was unavailable.
- The current Ministry of Commerce rules for physical-store returns and exchanges (any official day counts) and current warranty rules for electronics before 2027 were not verified.
- Unverified: whether an online store needs e-commerce authentication (توثيق) through the Saudi Business Center, which replaced "Maroof". The SBC portal is a JavaScript app that could not be read.
- The obligation to show the CR number on invoices or websites under the 2025 Commercial Register Law was not verified.

## 4. Phone-specific regulation: CST device rules (type approval, IMEI, counterfeit and blacklisted devices), used-phone trading rules, Saudization of mobile shops

### Takeaway
From what was reachable, there are three things a phone shop must deal with:
- **USB-C charging:** SASO and CST made USB-C mandatory on new phones and small electronics from 1 January 2025 (press reports; the official text was not found).
- **Saudization:** phone sales and maintenance have been localized for about ten years (100% Saudization, per press). It is still being enforced; HRSD has closed about 1,950 non-compliant shops.
- **Bulk SMS:** CST's anti-spam regulation governs marketing texts (section 7).

**No official Saudi rule was found** that requires used-phone dealers to capture the seller's national ID or Iqama, keep an IMEI purchase register, or report to the police. Nor was any CST programme found for IMEI registration or blocking. This is a gap, not proof that no such rule exists: the CST, Ministry of Interior and Balady websites were unreachable from the research environment.

Under the PDPL, copying ID documents is banned unless a law requires it. Until a used-phone rule is confirmed, the product should record the seller's ID *number* and the device IMEI, but should not photograph ID cards by default.

### Cited Findings
- **USB-C:** SASO and CST made USB-C the mandatory charging port in two phases.
  - Phase 1, from **1 January 2025**: "mobile phones and electronic devices such as headphones, keyboards, speakers, routers".
  - Phase 2, from **1 April 2026**: laptops.
  - Sources are press reports only; the official SASO or CST text was not found. — [GSMArena, 8 Aug 2023](https://www.gsmarena.com/saudi_arabia_declares_all_devices_must_have_usbc_charging_ports_from_2025-news-59467.php), citing [Khaleej Times](https://www.khaleejtimes.com/world/gulf/saudi-arabia-announces-standard-usb-c-charging-ports-for-all-electronic-devices-from-2025)
- **IMEI:**
  - No CST IMEI registration, validation or blocking programme was found in reachable sources.
  - The only related official rule found is in CST's anti-spam regulation. It requires operators to build "a unified database among operators" against scam and spoof messages, which concerns numbers and senders, not device IMEIs. — [CST Regulations for Curbing SPAM Messages & Calls v3 (Oct 2022), §4.4.1.2 (provider-hosted copy)](https://taqnyat.sa/en/legal/spam-regulation.pdf)
- **Telecom enforcement:** Saudi Gazette's headline reports "SR149 million in fines imposed on violators of the Telecommunications Law in 2025". The article body is paywalled, so the types of violation are unknown. — [Saudi Gazette](https://saudigazette.com.sa/article/662400/saudi-arabia/sr149-million-in-fines-imposed-on-violators-of-the-telecommunications-law-in-2025)
- **Used-phone trading:**
  - Site maps of the Ministry of Commerce (5,971 URLs) and the Ministry of Municipalities and Housing (2,417 URLs) contain no pages on used-phone trading or seller-ID requirements.
  - MOI, Balady, NCAR and BOE were unreachable.
  - STC's consumer trade-in terms list device eligibility, staff inspection and credit to an e-wallet (no cash). They do not mention ID or IMEI checks. — [STC trade-in terms](https://www.stc.com.sa/content/stc/sa/en/personal/devices/purchasing-services/trade-in.html)
- **Activity codes:** HRSD's 2021 ICT localization annex lists ISIC **951210** "إصلاح وصيانة أجهزة الهواتف اللاسلكية" (repair of wireless phones) and **951230** (repair of fixed phones and fax). No code specific to selling used phones was found. — [HRSD annex PDF, 21 Feb 2021](https://www.hrsd.gov.sa/sites/default/files/2021-02/21022021.pdf)
- **ID documents:** PDPL Art. 28 prohibits copying or photocopying official identity documents unless a law requires it or a competent public entity asks. ID and Iqama *numbers* are ordinary, not sensitive, personal data (Art. 1(4)). See section 5. — [PDPL text](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN)
- **Inventory loss:** under VAT rules, lost or stolen inventory must be recorded, and ZATCA may ask for a police report. — [ZATCA Retail guideline §9.2](https://zatca.gov.sa/en/HelpCenter/guidelines/Documents/Guideline-For-Retail-Sector-under-VAT-Provisions.pdf)
- **Saudization of phone shops:**
  - As of 14 September 2025 the localization of phone sales and maintenance shops is in its "tenth year", and shops are described as "committed to the decision".
  - HRSD has closed 1,950 non-compliant establishments.
  - As of H1 2025 there were 19,500+ phone-retail CRs and 8,164 phone-maintenance CRs, with an estimated 83,000+ Saudis working in the sector. — [Al Eqtisadiah, 14 Sep 2025](https://www.aleqt.com/2025/09/14/article_2766546.html)
- **Enforcement in 2025:** HRSD's Makkah branch reported continued joint inspections of "نشاطات الذهب والمجوهرات وقطاع الاتصالات" (gold and jewellery, and the telecom sector) on 26 January 2025. — [HRSD news](https://www.hrsd.gov.sa/media-center/news/الفرق-الرقابية-بمكة-المكرمة-تنفذ-3855-جولة-رقابية-واستمرار-مراقبة-نشاط-الذهب-والاتصالات-والعقار)
- **Compliance concern (search-result snippet only, page not opened):** some shops reportedly keep a Saudi employee for reception and delivery while sending the actual repair work to expatriate technicians outside the shop. — [Al Watan](https://alwatan.com.sa/a/1188491)
- **Nitaqat bands for ICT "operation and maintenance" (which includes 951210)**, from the HRSD annex of 21 February 2021. The annex does not say how these bands relate to the 100% phone-shop rule.

  | Establishment size | Red | Low green | Medium green | High green | Platinum |
  |---|---|---|---|---|---|
  | 6–49 workers | 0–14% | 15–19% | 20–24% | 25–32% | 33%+ |
  | 50–99 workers | 0–22% | 23–26% | 27–28% | 29–34% | 35%+ |

  — [HRSD annex page](https://www.hrsd.gov.sa/knowledge-centre/decisions-and-regulations/regulation-and-procedures/ملحق-نسب-التوطين-لانشطة-الاتصالات-وتقنية-المعلومات)

### Inferences
- **IMEI-first inventory:** keep IMEI-level serialization for every handset bought or sold, including trade-ins and repairs in for service. Record the seller or customer, staff member, branch and timestamp for each movement. That gives auditability for theft disputes and VAT loss records even without a confirmed legal mandate.
- **Trade-in intake:** record the seller's name, ID type and ID number, contact details, IMEI(s), device condition, price paid and the seller's ownership declaration. Do not store ID-card images by default (PDPL Art. 28). Make an "ID copy" option per tenant, only switched on if a regulation or authority requirement is confirmed, with auto-deletion when its purpose ends.
- **Stolen-device checks:** design an optional IMEI check hook in the trade-in flow (manual checklist or provider API) that can connect to a CST or operator blacklist if one becomes available. Avoid shared cross-tenant "suspect" lists: they would be security/criminal data, which is sensitive under the PDPL.
- **Product compliance:** add a USB-C/SASO compliance flag on new-device SKUs to stop sales of non-compliant models. Supplier records should keep SABER/SASO certificate references.
- **Staffing:** given 100% localization in phone retail and maintenance, the HR module should hold each employee's nationality and role, warn when non-Saudis are rostered into shop roles, and help evidence that repair work is done in-house by Saudi staff.

### Gaps
- **CST device rules:** the official text on handset type approval (equipment conformity, model lists, labels) and what retailers must check; any CST programme for IMEI registration, validation or blocking (counterfeit, duplicate or invalid IMEIs); how stolen phones are reported and blocked (police, Absher, CST); registration of imported or personal phones.
- **Official USB-C text:** the official SASO/CST text and SABER certificate requirements for phones and chargers.
- **Used-phone dealers:** any rule on seller ID capture, an IMEI register, record retention or police reporting; the Balady activity code; penalties for handling stolen devices. Not found, and the key sites (MOI, Balady, BOE, CST) were unreachable.
- **2016 localization decision:** its official text, phases, scope and penalties, and any 2024–2026 updates. From memory and unverified: two stages, 50% then 100% of jobs, covering all roles inside phone shops.

## 5. Personal data: PDPL (SDAIA) obligations for a SaaS processing merchants' customer data, and NCA cloud controls

### Takeaway
The Personal Data Protection Law (PDPL) applies in full, together with its Implementing Regulations (IR) and the Transfer Regulation (v2.0, August 2024). Each shop is the **controller** of its customer and staff data. PIXA is a **processor** for tenant data, and a controller for its own account, billing and marketing data.

What the regime requires in practice:
- A written processing contract with mandatory terms, including a list of sub-processors and a disclosure of any foreign-law exposure.
- Consent as the default legal basis; explicit consent for sensitive and credit data; separate opt-in for marketing, with easy opt-out.
- Privacy notices that disclose transfers abroad.
- Data-subject requests answered within 30 days (extendable by 30).
- Breaches reported to SDAIA within **72 hours**.
- Records of processing kept for the life of the processing plus 5 years.
- No copying of ID documents unless a law requires it.
- Destruction of data, including backups, once its purpose ends.

Hosting Saudi personal data on US/EU infrastructure counts as a cross-border transfer. SDAIA has published no adequacy list, and the safeguard routes are narrow, so continuous SaaS hosting abroad has no clear legal path. Together with ZATCA's records-location rule (section 2), this points strongly to hosting in Saudi Arabia.

The National Cybersecurity Authority's mandatory controls (ECC-2:2024 and CCC-2:2024) do not cover a SaaS that serves only private, non-critical-infrastructure shops. Data-localization rules have moved from the NCA to SDAIA's National Data Management Office (NDMO).

Source note: unless another link is given, findings are from official SDAIA texts (Arabic, read via the National Data Governance Platform knowledge centre) and NCA documents, retrieved by a sub-researcher. Translations from Arabic are the researcher's own.

### Cited Findings
**Basics and timing**
- **The law:** Royal Decree M/19 dated 9/2/1443H, amended by Royal Decree M/148 dated 5/9/1444H.
  - Art. 43 (as amended): the law takes effect 720 days after publication in the Official Gazette.
  - Art. 32 (old registration article) is repealed. SDAIA may now keep a national register of controllers and charge fees (Art. 30(4)).
  - Scope (Art. 2): any processing in the Kingdom, and processing abroad of data about residents of the Kingdom. — [PDPL consolidated text (SDAIA)](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN)
- **Implementing Regulations:** they take effect on the law's effective date (IR Art. 38). Commercial or professional use is never exempt as "personal use" (IR Art. 2(3)(b)). — [PDPL Implementing Regulations (SDAIA)](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)
- **Transfer Regulation:** the current version is v2.0 (August 2024), so it was amended after the original. — [Regulation on Personal Data Transfer outside the Kingdom v2.0](https://dgp.sdaia.gov.sa/wps/wcm/connect/666d32b6-b6fd-4296-8be2-cce891ebca52/%D9%84%D8%A7%D9%8A%D9%94%D8%AD%D8%A9+%D9%86%D9%82%D9%84+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%AE%D8%A7%D8%B1%D8%AC+%D8%A7%D9%84%D9%85%D9%85%D9%84%D9%83%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-666d32b6-b6fd-4296-8be2-cce891ebca52-q1h55Zz)
- **Other SDAIA instruments:** DPO Rules v1.0 (Aug 2024), Standard Contractual Clauses v1.0 (Sep 2024), a non-binding transfer risk-assessment guide (Feb 2025), and the National Register Rules. Guides on BCRs, certification, privacy policies, records of processing and destruction are also listed. — [SDAIA DGP Knowledge Center](https://dgp.sdaia.gov.sa/wps/portal/pdp/knowledgecenter)

**Controller vs processor**
- **Definitions:** the controller decides the purposes and means; the processor processes on the controller's behalf (Art. 1(18)–(19)).
- **Choosing a processor (Art. 8):** the controller must pick a processor with sufficient guarantees, monitor its compliance, and stays responsible.
- **Confidentiality (Art. 41):** binds everyone who processes the data, even after the contract ends.
- **Fines (Art. 36):** apply to any private person, which includes processors. — [PDPL](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN)
- **Mandatory contract terms (IR Art. 17(1)):**
  - Purpose, data categories and duration.
  - The processor reports breaches to the controller without undue delay.
  - Whether the processor is subject to other countries' laws, and how that affects compliance.
  - Disclosures required by Saudi law need no prior controller approval, but the controller must be notified.
  - A list of sub-processors and other recipients.
- **Other processor duties:**
  - Warn the controller in writing about unlawful instructions (17(2)).
  - Accept periodic compliance checks by the controller or an independent party (17(3)).
  - A processor that goes beyond its instructions is treated as a controller (17(4)).
  - Sub-processors need prior notice to the controller and a window to object (17(5)).
  - The controller shares its impact assessment with the processor (IR 25(3)). — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)

**Legal bases, consent, sensitive data, ID documents**
- **Legal bases (Arts. 5–7):**
  - Consent is the default and can be withdrawn at any time.
  - Alternatives include: a real benefit to the data subject when contact is impractical, a legal requirement or prior agreement, and the controller's legitimate interests (never for sensitive data).
  - Consent may not be a condition of an unrelated service. — [PDPL](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN)
- **Valid consent (IR 11):** freely given; for specific purposes explained at or before the request; given by a person with full capacity; documented with time and method; separate for each purpose.
  - Explicit consent is needed for sensitive data, credit data and fully automated decisions.
  - Withdrawal (IR 12) must be at least as easy as giving consent. Processing stops without undue delay, and recipients are told to destroy the data.
  - Legitimate interest (IR 16) requires a written balancing assessment before processing; fraud prevention and information security are given as examples. — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)
- **Sensitive data (Art. 1(11)):** racial or ethnic origin; religious, intellectual or political belief; security and criminal data; identifying biometric data; genetic data; health data; and data showing unknown parentage.
  - Art. 1(4) lists the personal ID number and bank account numbers as ordinary personal data, so national ID/Iqama numbers and IBANs are not sensitive.
  - Credit data (data about a person applying for or receiving finance) needs explicit consent, and the person must be notified of disclosure requests (Art. 24).
- **ID documents (Art. 28):** copying or photocopying official identity documents is **prohibited** unless a law requires it or a competent public entity asks. IR 31 adds that such copies must be protected and destroyed once their purpose ends. — [PDPL](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN); [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)

**Data-subject rights and notices**
- **Rights (Art. 4):** to be informed, to access, to receive a copy in a readable format, to correction, and to destruction.
- **Privacy policy (Art. 12):** must state purposes, what data is collected and how, and how it is stored, processed and destroyed, plus the person's rights.
- **Notice at collection (Art. 13):** legal basis and purpose; which data is mandatory and which optional; who is collecting; recipients and **whether data will be transferred, disclosed or processed outside the Kingdom**; consequences of not providing data; rights. — [PDPL](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN)
- **Request handling (IR 3):** answer within **30 days**, extendable by 30 more with notice. Verify identity, log all requests (oral ones too), and send copies in a common electronic format (IR 6(2)).
- **Extra notice items (IR 4):** the controller's legal name, DPO contact, retention period and how to withdraw consent.
- **Complaints:** people can complain to SDAIA within 90 days (IR 37). — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)

**Breach notification**
- **To SDAIA (IR 24):** within **72 hours** of becoming aware, where harm is possible. The notice covers:
  - what happened and when;
  - the categories and number of people affected, and the data types;
  - the risks and the measures taken;
  - whether the people affected will be told;
  - contact details.

  Late information follows with reasons. NCA and other reporting duties still apply.
- **To individuals:** without undue delay, in plain language, with advice on protecting themselves.
- **From processor to controller:** without undue delay (IR 17(1)(d)). — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)
- **Channel:** the breach-notification service on SDAIA's National Data Governance Platform (Register Rules Art. 12(1)). — [National Register Rules](https://dgp.sdaia.gov.sa/wps/wcm/connect/e7bde646-739b-4fb5-b5fb-04b0a1e8ad72/%D8%A7%D9%84%D9%82%D9%88%D8%A7%D8%B9%D8%AF+%D8%A7%D9%84%D9%85%D9%86%D8%B8%D9%85%D8%A9+%D9%84%D9%84%D8%B3%D8%AC%D9%84+%D8%A7%D9%84%D9%88%D8%B7%D9%86%D9%8A+%D9%84%D8%AC%D9%87%D8%A7%D8%AA+%D8%A7%D9%84%D8%AA%D8%AD%D9%83%D9%85+%D8%AF%D8%A7%D8%AE%D9%84+%D8%A7%D9%84%D9%85%D9%85%D9%84%D9%83%D8%A9-%D8%B9%D8%A7%D9%85.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-e7bde646-739b-4fb5-b5fb-04b0a1e8ad72-q87X4NC)

**Records of processing, DPO, registration, impact assessments**
- **Records of processing (Art. 31; IR 33):** kept in writing for the life of the processing **plus 5 years** and given to SDAIA on request. They must describe transfers abroad, their legal basis and the recipients. — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)
- **Data Protection Officer (IR 32; DPO Rules v1.0):** required only if:
  - a public entity processes on a large scale;
  - the controller's *core* activities involve regular, systematic monitoring of people;
  - the controller's core activities involve sensitive data.

  There is no numeric threshold for "large scale", and HR processing does not count as a core activity. — [DPO Rules](https://dgp.sdaia.gov.sa/wps/wcm/connect/8c8387ca-54ad-43f0-9d06-8c3666c68b99/%D9%85%D8%B4%D8%B1%D9%88%D8%B9+%D9%82%D9%88%D8%A7%D8%B9%D8%AF+%D8%AA%D8%B9%D9%8A%D9%8A%D9%86+%D9%85%D8%B3%D9%88%D9%94%D9%88%D9%84+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+%282%29.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-8c8387ca-54ad-43f0-9d06-8c3666c68b99-q1h54ho)
- **Registration with SDAIA's national register (Register Rules Art. 2):** mandatory if:
  - the controller is a public entity;
  - its main activity is processing personal data;
  - it processes sensitive data;
  - it is an individual processing data beyond personal use.

  The certificate is valid for up to 5 years. No registration duty for processors was found. — [National Register Rules](https://dgp.sdaia.gov.sa/wps/wcm/connect/e7bde646-739b-4fb5-b5fb-04b0a1e8ad72/%D8%A7%D9%84%D9%82%D9%88%D8%A7%D8%B9%D8%AF+%D8%A7%D9%84%D9%85%D9%86%D8%B8%D9%85%D8%A9+%D9%84%D9%84%D8%B3%D8%AC%D9%84+%D8%A7%D9%84%D9%88%D8%B7%D9%86%D9%8A+%D9%84%D8%AC%D9%87%D8%A7%D8%AA+%D8%A7%D9%84%D8%AA%D8%AD%D9%83%D9%85+%D8%AF%D8%A7%D8%AE%D9%84+%D8%A7%D9%84%D9%85%D9%85%D9%84%D9%83%D8%A9-%D8%B9%D8%A7%D9%85.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-e7bde646-739b-4fb5-b5fb-04b0a1e8ad72-q87X4NC)
- **Impact assessments:** Art. 22 requires one for products or services offered to the public. IR 25 makes a written assessment **mandatory** for:
  - sensitive data;
  - linking data from different sources;
  - large-scale or continuous monitoring, emerging technology or automated decisions;
  - likely serious harm. — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)

**Cross-border transfers (relevant to US/EU hosting)**
- **Art. 29:** transfers are allowed only for listed purposes, and only if:
  - they do not harm national security or vital interests;
  - the destination has an adequate level of protection, as assessed by SDAIA;
  - only the minimum necessary data is transferred.

  The regulation sets exemptions. — [PDPL](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN)
- **Extra permitted purposes (Transfer Reg Art. 2):** centralized operational processing for the controller's business, providing a service to the data subject, and research.
- **Adequacy (Art. 3):** SDAIA is to publish a list of adequate countries and review it every 4 years. **No list was found on SDAIA's portal.**
- **Exemptions with safeguards (Art. 4)**, using standard contractual clauses (SCCs), binding corporate rules (BCRs) or a certificate from an SDAIA-licensed body:
  - (b) non-recurring or limited transfers: SCCs or a certified recipient; no sensitive data;
  - (c) multinational group operations: BCRs, SCCs or a certificate;
  - (d) providing a service directly to the data subject: the **recipient must hold an accreditation certificate**; no sensitive data.
- **Further conditions:** safeguards must preserve the right to complain to SDAIA and claim compensation, and are reviewed every 2 years. Onward transfers stay subject to the PDPL. If safeguards fail, the transfer must stop (Arts. 5–6).
- **Risk assessment (Art. 7):** mandatory before any transfer under Art. 4, and before continuous or large-scale transfers of sensitive data. — [Transfer Regulation v2.0](https://dgp.sdaia.gov.sa/wps/wcm/connect/666d32b6-b6fd-4296-8be2-cce891ebca52/%D9%84%D8%A7%D9%8A%D9%94%D8%AD%D8%A9+%D9%86%D9%82%D9%84+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%AE%D8%A7%D8%B1%D8%AC+%D8%A7%D9%84%D9%85%D9%85%D9%84%D9%83%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-666d32b6-b6fd-4296-8be2-cce891ebca52-q1h55Zz)
- **SCCs v1.0 (Sep 2024):** four models — controller to controller, controller to processor, processor to sub-processor, and processor to controller. — [SDAIA SCCs](https://dgp.sdaia.gov.sa/wps/wcm/connect/c940260a-632c-49f2-8a01-fe55087f1007/%D8%A7%D9%84%D8%A8%D9%86%D9%88%D8%AF+%D8%A7%D9%84%D8%AA%D8%B9%D8%A7%D9%82%D8%AF%D9%8A%D8%A9+%D8%A7%D9%84%D9%82%D9%8A%D8%A7%D8%B3%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c940260a-632c-49f2-8a01-fe55087f1007-q1h54O6)
- **Transfer risk-assessment guide (Feb 2025):** not binding. — [SDAIA risk-assessment guide](https://dgp.sdaia.gov.sa/wps/wcm/connect/6a37fc53-96ab-4e9a-9108-d9a0cdcda9c4/%D8%A7%D9%84%D8%AF%D9%84%D9%8A%D9%84+%D8%A7%D9%84%D8%A7%D8%B3%D8%AA%D8%B1%D8%B4%D8%A7%D8%AF%D9%8A+%D9%84%D8%AA%D9%82%D9%88%D9%8A%D9%85+%D9%85%D8%AE%D8%A7%D8%B7%D8%B1+%D9%86%D9%82%D9%84+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+%D8%A7%D9%95%D9%84%D9%89+%D8%AE%D8%A7%D8%B1%D8%AC+%D8%A7%D9%84%D9%85%D9%85%D9%84%D9%83%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-6a37fc53-96ab-4e9a-9108-d9a0cdcda9c4-q1h55HC)
- **Saudi cloud regions:**
  - Oracle Cloud lists Saudi Arabia West (Jeddah) and Saudi Arabia Central (Riyadh) as live. — [Oracle](https://www.oracle.com/cloud/public-cloud-regions/)
  - Google Cloud refers to a Dammam region. — [Google Cloud locations](https://cloud.google.com/about/locations)
  - AWS lists Saudi Arabia as an announced (not yet live) region. — [AWS](https://aws.amazon.com/about-aws/global-infrastructure/regions_az/)

**Direct marketing**
- **Art. 25:** sending advertising or awareness material through personal channels (post, email, etc.) needs the recipient's **consent** and a clear **opt-out**.
- **Art. 26:** marketing use is allowed only for data collected directly from the person, with consent, and never for sensitive data. — [PDPL](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN)
- **IR 28 (advertising material):** consent is needed "if there is no prior dealing". Consent must be documented and customizable, and the sender identified. Opt-out must be easy (no harder than opting in), immediate and free. This applies alongside telecom law.
- **IR 29 (direct marketing):** consent under IR 11, an opt-out, the sender identified, and stopping without undue delay after withdrawal. There is no existing-customer exception.
- **Conflict:** IR 28's "prior dealing" exception does not match Arts. 25–26 and IR 29. — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)
- The new Consumer Protection Law (section 3) separately bans "direct electronic ads without prior, explicit consent".

**Retention and destruction**
- **Art. 18:** destroy data without delay once its purpose ends; anonymized data may be kept. Data must be retained where another law sets a retention period (destroy at the later of that period and the end of the purpose) or where it relates to court proceedings. — [PDPL](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN)
- **IR 8:** destroy on request, when the data is no longer needed, on withdrawal of consent (where consent was the only basis), or when processing is unlawful. Destroy **all copies including backups**, subject to legal holds. Anonymized data is no longer personal data (IR 9). — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)

**Penalties**
- **Criminal (Art. 35):** unlawfully disclosing or publishing **sensitive** data with intent to harm or for gain carries up to 2 years in prison and/or a fine up to SAR 3 million, doubled for repeat offences.
- **Administrative (Art. 36):** a warning or a fine up to **SAR 5 million**, doubled for repeat offences.
- **Other measures:** seizure of tools, confiscation of proceeds and publication of the decision (Arts. 37–38); compensation claims by those harmed (Art. 40).
- **Enforcement:** no published SDAIA enforcement actions were found. — [PDPL](https://dgp.sdaia.gov.sa/wps/wcm/connect/d60cac13-b94f-4e58-9af5-14c4979c376d/%D9%86%D8%B8%D8%A7%D9%85_%D8%AD%D9%85%D8%A7%D9%8A%D8%A9_%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA_%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-d60cac13-b94f-4e58-9af5-14c4979c376d-q1h53SN)

**NCA controls and data localization**
- **ECC-2:2024 (Essential Cybersecurity Controls):** mandatory for government entities, their companies, and private entities that own, operate or host Critical National Infrastructure. Everyone else is "strongly encouraged". — [NCA ECC-2:2024](https://cdn.nca.gov.sa/api/files/public/upload/86e09090-44e4-481f-bc28-355673607654_ECC--2024-EN.pdf)
- **CCC-2:2024 (Cloud Cybersecurity Controls):** **explicitly excludes** cloud providers that serve only individuals and private entities which are not critical-infrastructure operators.
- **Localization moved:** the 2024 versions deleted the in-Kingdom hosting, processing and disaster-recovery controls (CCC 2-3-P-1-10/11; ECC 4-2-3-3). Entities "must refer to the NDMO regarding data localization", and the NCA pages are dated 31 July 2025. — [NCA CCC-2:2024](https://cdn.nca.gov.sa/api/files/public/upload/6d5408a3-d8e6-4e96-963b-2c7198e5b7c2_CCC-2-2024-EN-.pdf); [NCA CCC page](https://nca.gov.sa/en/regulatory-documents/controls-list/ccc/); [NCA ECC page](https://nca.gov.sa/en/regulatory-documents/controls-list/ecc/)
- **Security still required:** IR 23 requires controllers to apply NCA controls, or recognized cybersecurity best practice where NCA controls do not bind them. — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)

### Inferences
- **Processing agreement and sub-processors:** PIXA needs a standard processing agreement in its terms, containing every IR 17(1) term:
  - the purpose, data categories and duration;
  - breach notice without undue delay;
  - a sub-processor list (database/hosting, SMS gateway, WhatsApp provider, email, error tracking);
  - a statement of foreign-law exposure (for example, US cloud providers).

  Sub-processor changes need advance notice and an objection window.
- **Hosting:** the PDPL transfer rules (no adequacy list, narrow exemptions) and ZATCA's VAT records rule (servers in the Kingdom for resident taxpayers, section 2) both point to hosting tenant data in a Saudi region. Oracle's Jeddah/Riyadh regions and Google's Dammam region are reported live; AWS's Saudi region is only announced. Overseas support access to tenant data also counts as a transfer, so restrict and log it.
- **Consent capture:** record purpose-specific, timestamped consents per customer (marketing via SMS, WhatsApp or email, loyalty, reviews), each unbundled and separate. Withdrawal must be at least as easy as opt-in, and every message needs an opt-out link or keyword. Do not rely on the "prior dealing" exception; the new Consumer Protection Law also requires prior explicit consent for electronic ads.
- **ID data:** store ID/Iqama numbers as ordinary personal data. Keep ID scanning or photography *off* by default. Enable it only where a specific law or authority requires it (Art. 28 exception; see section 4), and auto-delete copies when their purpose ends. Flagging customers as suspected sellers of stolen phones is security/criminal data, which is sensitive and needs explicit consent or a legal basis, an impact assessment and possibly registration. Avoid such shared blacklists across tenants.
- **Biometric attendance:** fingerprint or face clock-in makes HR data sensitive. That triggers explicit consent, a mandatory impact assessment and registration with SDAIA, so prefer PIN, QR or geofenced clock-in.
- **Tenant tooling:** each shop needs tools for data-subject requests (export in an electronic format, correction, deletion or anonymization within 30 days). Legal holds must protect VAT invoices and records for at least 6 years (section 2), so anonymize customer fields where deletion conflicts with tax retention. Tenants also need a breach workflow (alerting, incident timeline, a 72-hour SDAIA report template), editable privacy-notice templates that disclose any transfers abroad, and a records-of-processing export.
- **Backups:** deletion must reach backups (IR 8). Use bounded backup retention, or crypto-shredding per tenant or customer.

### Gaps
- Not confirmed from official sources: the effective date (widely reported as 14 September 2023), the end of the one-year grace period (reported as 14 September 2024), and the issue dates of the IR and the original Transfer Regulation (reported as September 2023). BOE and sdaia.gov.sa refused automated fetches.
- Any SDAIA adequacy list or decisions; whether any accreditation/certification body has been licensed (needed for Art. 4(d) transfers); published SDAIA enforcement actions.
- The CST Cloud Computing Regulatory Framework (whether a SaaS serving Saudi customers must register with CST, and its data-classification or location rules). cst.gov.sa was unreachable.
- The NDMO's current data-localization rules for private-sector data.
- Azure's Saudi region status and Supabase's region availability.
- Mandatory retention periods under commercial, labour and other laws beyond VAT. Rules for controllers located outside the Kingdom to register.

## 6. HR touchpoints: WPS/Mudad payroll files, GOSI, attendance rules

### Takeaway
Every private employer with one or more employees has been under the Wage Protection System (WPS) through Mudad since 31 December 2020. Wages must be paid through accredited banks, and since 1 March 2025 the WPS file must be uploaded within 30 days. Mudad checks the file against GOSI.

GOSI for Saudis on the legacy track is 9% + 9% annuities, 2% occupational hazards (employer only) and 0.75% + 0.75% SANED. Saudis first insured after 3 July 2024 pay annuities that rise by 0.5 percentage points a year to 11% by 2028 (commentary sources). For non-Saudis the employer pays 2% hazards only. The contributory wage is basic plus housing, capped at SAR 45,000.

The Labor Law gives hard rules an attendance and payroll module can enforce: hour limits, the Ramadan schedule, breaks, an overtime premium of 50% of basic, deduction caps, a fines register, leave entitlements and the end-of-service formula.

### Cited Findings
**WPS / Mudad**
- **Legal basis:** WPS was set up by Ministerial Decision 803 (12/2/1434H) under Labor Law Arts. 22 and 243. It started on 1 June 2013 with the largest employers and was phased in over 17 stages.
- **Coverage:** since 31 December 2020 it covers every private-sector entity "with one or more employees", for both Saudi and expatriate staff. — [ILO note on Saudi WPS](https://www.ilo.org/media/234261/download)
- **Requirements:** the employer must be registered with GOSI, pay salaries by bank transfer, and pay regularly.
- **Mudad:** launched December 2020, it is the platform for submitting WPS files.
- **Payment channels:** bank accounts, digital wallets and payroll cards are accepted.
- **File format:** an HRSD format with a header group (file and entity data) and one record per employee transaction. The bank returns a stamped WPS file.
- **GOSI check:** Mudad validates the file against the GOSI database.
- **Compliance rate:** compliant employees ÷ (GOSI-registered + non-GOSI-registered employees) × 100. — [ILO](https://www.ilo.org/media/234261/download)
- **Labor Law Art. 90(6):** establishments must pay wages into workers' accounts at banks accredited in the Kingdom (the Minister may exempt).
- **Pay frequency:** monthly-paid workers are paid once a month; daily-rated workers at least weekly.
- **Art. 94:** for unlawful deductions or late wages, the Labor Court may fine up to double the amount. — [HRSD Labor Law, Part Six](https://www.hrsd.gov.sa/en/node/5576008)
- **Upload window:** cut from 60 to 30 days from 1 March 2025; HRSD announced this in February 2025. — [Deloitte, 6 Feb 2025](https://www.deloitte.com/middle-east/en/services/tax/perspectives/update-on-wage-protection-system-file-uploading-period.html)
- **Unconfirmed vendor claims:** wages due by the 10th; an 80–90% compliance threshold; fines from SAR 3,000 per employee and SAR 5,000–50,000, plus suspension of services. None of these is backed by an official source. — [NeuralHR (commentary), Aug 2026](https://neuralhr.ai/en/resources/insights/saudi-wps-mudad-compliance-guide)

**GOSI**
- **Legacy-track Saudis:** annuities 9% employee + 9% employer; occupational hazards 2% employer; SANED 0.75% + 0.75%. That totals 9.75% employee and 11.75% employer.
- **Non-Saudis:** the employer pays 2% hazards only.
- **Contributory wage:** basic plus housing (cash or in kind), capped at SAR 45,000 a month. — [PwC Tax Summaries, reviewed 29 Jul 2026](https://taxsummaries.pwc.com/saudi-arabia/individual/other-taxes)
- **New-track Saudis (no contributions before 3 July 2024, under Social Insurance Law M/273, 1445H):**
  - Annuities per side: 9% → 9.5% (1 Jul 2025) → 10% (1 Jul 2026) → 10.5% (1 Jul 2027) → 11% (1 Jul 2028).
  - Current totals: employer 12.75% and employee 10.75%, including SANED and hazards. — [SCPL (commentary), updated 4 Dec 2026](https://scplksa.com/gosi-contributions-saudi-arabia)
  - SPA confirms that GOSI began applying the previously announced provisions on 1 July 2025. — [SPA](https://www.spa.gov.sa/N2349640)
- **Deadlines and fines (commentary, citing GOSI FAQs):**
  - Register joiners by the last day of the joining month, and deregister leavers by the last day of the leaving month.
  - Contributions are due within the first 15 days of the following month; late payment costs 2% per month, capped at 100%.
  - Failure to register can cost up to SAR 50,000 per worker under Art. 59(1) of the 1445H law.
  - Commissions and sales percentages count toward the contributory wage. This conflicts with PwC's "basic + housing". — [SCPL](https://scplksa.com/gosi-contributions-saudi-arabia)

**Labor Law: attendance, overtime, deductions, leave, termination (HRSD's current English text)**
- **Working hours:**
  - Max 8 hours a day or 48 a week (Art. 98). In Ramadan, Muslims work max 6 hours a day or 36 a week.
  - No more than 5 consecutive hours without a break of at least 30 minutes, and no more than 12 hours' presence a day (Art. 101). Breaks are not working time (Art. 102).
  - Shifts may be averaged over up to 3 weeks with Ministry approval (Art. 100).
- **Weekly rest:** Friday by default; another day is allowed after notifying the Labor Office. It is paid, lasts at least 24 hours and cannot be cashed out (Arts. 104–105).
- **Overtime:** the hourly wage plus 50% of the basic wage (Art. 107). The ceiling is 10 hours a day or 60 a week (Art. 106), and an annual cap is set by the Minister.
- **Deductions:**
  - Damage: at most 5 days' wages a month (Art. 91).
  - Loan or advance recovery: at most 10% of the wage (Art. 92).
  - Court debts: up to 25% of the wage.
  - Total deductions: at most half the due wage (Art. 93). — [HRSD Part Six](https://www.hrsd.gov.sa/en/node/5576008)
- **Disciplinary fines:**
  - At most 5 days' wage per violation, and 5 days' wage a month in total (Art. 70).
  - Fines require written charges and a recorded defence (Art. 71).
  - Fines must be entered in a special register and used only for workers' benefit (Art. 73). — [HRSD Labor Law, Part Five](https://www.hrsd.gov.sa/en/node/5576001)
- **Leave:**
  - Annual leave of at least 21 days, rising to 30 after 5 years; unused leave is paid out at separation (Arts. 109, 111).
  - Special leave: 5 days for marriage or the death of close family; 3 days for the death of a sibling; 3 days for a birth (Art. 113).
  - Sick leave: 30 days at full pay, then 60 at three-quarters, then 30 unpaid (Art. 117).
  - Hajj leave of 10–15 days, once (Art. 114). — [HRSD Part Six](https://www.hrsd.gov.sa/en/node/5576008)
- **Contracts and probation:**
  - Written contract on the Ministry template (Arts. 51–52).
  - Probation of at most 180 days (Art. 53).
  - Notice for an indefinite contract: 30 days from the employee, 60 days from the employer (Art. 75).
- **End of service:**
  - End-of-service benefit (EOSB): half a month's wage per year for the first 5 years, then a full month per year (Art. 84).
  - On resignation: one-third after 2–5 years, two-thirds after 5–10 years, the full amount after 10 years (Art. 85).
  - Final dues within 1 week if the employer ends the contract, or 2 weeks if the worker resigns (Art. 88). — [HRSD Part Five](https://www.hrsd.gov.sa/en/node/5576001)
- **Qiwa:** HRSD calls it "the main digital platform for all services of the Saudi labor system". — [HRSD](https://www.hrsd.gov.sa/en)

**Saudization of mobile-phone shops (HR impact)**
- The localization of mobile-phone sales and maintenance shops is in its "tenth year" as of September 2025, and shops are described as "committed to the decision". HRSD closed 1,950 non-compliant facilities. As of H1 2025 there were more than 19,500 phone-retail CRs and 8,164 maintenance CRs, and the sector employs an estimated 83,000+ Saudis. — [Al Eqtisadiah, 14 Sep 2025](https://www.aleqt.com/2025/09/14/article_2766546.html)

### Inferences
- **Payroll:** produce a monthly WPS-ready per-employee salary export in the Mudad/bank format. Require an IBAN or payroll card per employee (no cash salaries), and track the 30-day upload window. Reconcile with the GOSI contributory wage so the WPS compliance rate stays high.
- **GOSI:** store a per-employee GOSI track (legacy or new, based on 3 July 2024), nationality and a separate contributory wage. Hold the rate tables as date-effective rows so the 1 July 2027 step needs no code change.
- **Attendance engine:**
  - Daily and weekly limits, with a Ramadan mode for Muslim staff.
  - The 5-hour/30-minute break rule and the 12-hour presence cap.
  - An overtime ceiling of 10h/60h, with the premium computed on the *basic* wage.
  - Friday or configured rest day per branch.
- **Deductions:** enforce the caps (5-day fines, 10% advance recovery, half-wage total). Keep an immutable fines register, plus leave ledgers and an EOSB/final-settlement calculator.
- **Saudization:** mobile-phone retail and maintenance are reportedly 100% localized. Store each employee's nationality and role, and warn when a non-Saudi is assigned to sales, repair or other shop-floor roles in a phone branch.

### Gaps
- **Mudad:** the exact WPS file fields and template, any Mudad API or partner programme, the official compliance threshold and penalty amounts. mudad.com.sa refused automated fetches.
- **GOSI:** the official new-track schedule from gosi.gov.sa or the 1445H law text (laws.boe.gov.sa was unreachable), and whether commissions count as contributory wage.
- **Labor Law amendments (effective 19 Feb 2025):** the Royal Decree number. The HRSD pages look like the amended text (180-day probation "in all cases", 30/60-day notice), but the amendment dates were not confirmed.
- **Labor Law details:** maternity leave (Art. 151) and the annual overtime cap figure.
- **Records:** mandatory attendance and wage registers, their retention periods, and whether electronic attendance is accepted.
- **Saudization:** the official text and scope of the mobile-shop localization decision (from memory and unverified: 2016, 50% then 100% of jobs in phone sales and maintenance, including roles such as accounting). Also Nitaqat rules, the SAR 4,000 threshold for full counting, the Qiwa contract-documentation obligation, and Iqama-expiry and CCHI rules.

## 7. SMS sender-ID registration (CST) and consent for marketing messages

### Takeaway
Bulk SMS in Saudi Arabia is governed by CST's "Regulations for Curbing SPAM Messages & Calls" (Version 3, October 2022). The core rules:
- Every sender name and message template must be registered through a CST-licensed provider.
- Advertising sender names carry the suffix "-AD".
- Promotional texts are blocked by default at the operator until the user opts in to that sender, and the sender needs express consent that is not buried in a privacy policy.
- Opt-out must be honoured within 24 hours.
- Promotional texts may not be sent between 22:00 and 09:00, or between 01:00 and 12:00 in Ramadan.

The PDPL (consent plus opt-out, documented, sender identified) and the new Consumer Protection Law (no electronic ads without prior explicit consent) point the same way. Marketing therefore needs a recorded, per-channel opt-in.

### Cited Findings
- **The regulation:** CITC/CST "Regulations for Curbing SPAM Messages & Calls", Version Three (RC01), October 2022, replacing the 2010 and 2018 versions. It rests on the Telecommunications and IT Law (Royal Decree M/106 dated 02/11/1443H). — [Regulation EN (copy hosted by licensed provider Taqnyat)](https://taqnyat.sa/en/legal/spam-regulation.pdf); [AR copy](https://taqnyat.sa/ar/legal/spam-regulation.pdf)
- **Message types (§4.1, §4.6.11):** promotional, service, awareness, warning and personal. Private entities may send promotional, awareness and service messages. Messages from outside the Kingdom may only be service or personal messages. — [Regulation](https://taqnyat.sa/en/legal/spam-regulation.pdf)
- **Registration (§4.2–4.3):**
  - Operators run a shared "Bulk SMS e-System" that registers sender names *and message templates*. Unregistered names or templates are filtered out, and two senders cannot share a name.
  - The person who registers, reviews and approves a sender name must be a Saudi national.
  - Government bodies get priority on a name; otherwise the first to register wins. — [Regulation](https://taqnyat.sa/en/legal/spam-regulation.pdf)
- **"-AD" (§4.3.10):** "The suffix (-AD) is added to all senders' names that are classified as advertisements". Promotional content may not be sent under a service sender name, or the reverse (§4.5.2, §4.6.4). — [Regulation](https://taqnyat.sa/en/legal/spam-regulation.pdf)
- **Consent:**
  - At the operator, promotional messages are "initially blocked completely". Users opt in per sender, and changes take effect within 24 hours (§4.4.8.2, §4.4.8.4).
  - Senders must obtain *express* consent. Consent inside privacy policies or service contracts does not count, and the sender must keep proof (§4.6.6.1). — [Regulation](https://taqnyat.sa/en/legal/spam-regulation.pdf)
- **Opt-out (§4.6.6.2–4.6.6.4):** available at any time through traditional and electronic channels. Sending stops within 24 hours, and the sender confirms the opt-in or opt-out to the user. — [Regulation](https://taqnyat.sa/en/legal/spam-regulation.pdf)
- **Sending hours (§4.4.10, §4.6.8):** no promotional or awareness messages from 22:00 to 09:00. In Ramadan the quiet period is 01:00 to 12:00, KSA time. — [Regulation](https://taqnyat.sa/en/legal/spam-regulation.pdf)
  - Other sources conflict: Twilio says 09:00–20:00, and 4jawaly says "usually 8am–9pm". Unifonic matches the regulation. — [Twilio Saudi SMS guidelines](https://www.twilio.com/en-us/guidelines/sa/sms); [4jawaly, 2 May 2026](https://www.4jawaly.com/ar/post/sender-id-activation-saudi-4jawaly/); [Unifonic, Jan 2023](https://www.unifonic.com/en/resources/a-short-guide-to-the-sms-compliance-landscape-in-ksa)
- **Other sender duties:**
  - Use only CST-authorized providers (§4.6.3).
  - No "system to system" promotional campaigns (§4.5.3, §4.6.5); how this applies to API-driven campaigns should be checked with a provider.
  - No promotional SMS from ordinary mobile numbers (§4.6.9).
  - One-time-password (OTP) texts must state why the code was sent (§4.6.2).
  - No harvesting or dictionary attacks (§4.6.10).
  - Awareness messages are capped at one per day per user (§4.6.7.3).
- **Provider controls:** identical messages to more than 50 numbers within 1 minute are held for checking (§4.5.1). Providers must use login OTP and IP allow-listing (§4.5.4).
- **Complaints:**
  - Scam texts are reported to **330330**.
  - Four or more reports from different numbers within 60 days suspend the sender name, which is cancelled if the sender does not re-verify its identity within 30 days.
  - No fine amounts are stated; CST acts "in accordance with its regulations" (§6.4). — [Regulation](https://taqnyat.sa/en/legal/spam-regulation.pdf)
- **Documents for registration (provider guidance, not the regulation):**
  - Valid CR and the company's 700 unified number.
  - Signed contract.
  - Authorization letter on company letterhead, certified by the Chamber of Commerce.
  - Promotional names end in "-AD" (e.g. "MyBrand-AD"); service names are used for OTPs.
  - Review by CST and the three networks takes about 24–72 working hours. — [4jawaly](https://www.4jawaly.com/ar/post/sender-id-activation-saudi-4jawaly/)
  - Mobily also asks for the VAT certificate and national address. — [Mobily Bulk SMS](https://www.mobily.com.sa/wps/portal/web/business/mobility/bulk-sms-business/details/bulk-sms-business/bulk-sms-business)
  - Registration goes only through CST-licensed providers. — [Taqnyat compliance guide](https://taqnyat.sa/assets/download/compliance-en.pdf)
- **International aggregators:** Twilio says it cannot register sender names for Saudi-based brands because of a regulation banning resale of domestic traffic (not named). It says links must be allow-listed, and SMS containing WhatsApp links or numbers is blocked. — [Twilio](https://www.twilio.com/en-us/guidelines/sa/sms)
- **WhatsApp:**
  - No Saudi rule specific to WhatsApp was found.
  - The spam regulation's definition of "electronic message" covers email, SMS, MMS, Flash SMS and fax, but not WhatsApp (§2.2).
  - WhatsApp Business API messaging runs under Meta's policy through a Business Solution Provider. — [Regulation](https://taqnyat.sa/en/legal/spam-regulation.pdf); [Taqnyat compliance guide §8–9](https://taqnyat.sa/assets/download/compliance-en.pdf)
- **PDPL overlay:** Arts. 25–26 and IR 28–29 require consent for marketing and an easy, free opt-out, with the sender identified. See section 5. — [PDPL IR](https://dgp.sdaia.gov.sa/wps/wcm/connect/c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9/%D8%A7%D9%84%D9%84%D8%A7%D8%A6%D8%AD%D8%A9+%D8%A7%D9%84%D8%AA%D9%86%D9%81%D9%8A%D8%B0%D9%8A%D8%A9+%D9%84%D9%86%D8%B8%D8%A7%D9%85+%D8%AD%D9%85%D8%A7%D9%8A%D8%A9+%D8%A7%D9%84%D8%A8%D9%8A%D8%A7%D9%86%D8%A7%D8%AA+%D8%A7%D9%84%D8%B4%D8%AE%D8%B5%D9%8A%D8%A9+AR.pdf?MOD=AJPERES&CONVERT_TO=url&CACHEID=ROOTWORKSPACE-c863ed7e-4bdf-4bb7-b30d-704db0a8b4b9-q1h53um)
- **Consumer Protection Law overlay:** the new law (effective around May 2027) bans "sending direct electronic ads without prior, explicit consent". — [Al Rayah](https://alrayah.sa/320683/)

### Inferences
- **Sender names per tenant:** each shop needs its own registered sender names, at least one "-AD" promotional name and one service name for OTPs, receipts and repair-status updates. Registration goes through a CST-licensed Saudi provider using the shop's CR, 700 number and authorization letter. PIXA should offer guided onboarding with a licensed local aggregator; international aggregators such as Twilio cannot register Saudi brand senders. Message templates must also be registered.
- **Campaign engine:**
  - Block sends outside 09:00–22:00 (Ramadan: allow only 12:00–01:00).
  - Send only to contacts with a recorded express opt-in for that channel and sender.
  - Process opt-outs (STOP keyword or link) well within 24 hours and confirm them.
  - Never mix promotional content into service-sender messages.
  - Throttle so identical texts do not trigger the 50-numbers-per-minute hold.
  - Clarify the "system to system" ban with the chosen provider before automating campaigns.
- **Transactional messages:** OTPs, e-receipts, warranty notices and repair-ready alerts go through the service sender. They do not need marketing consent, but they must not contain promotions.
- **WhatsApp:** treat WhatsApp marketing under the same consent and opt-out discipline (PDPL and the new Consumer Protection Law apply regardless of channel), plus Meta's policy.

### Gaps
- Whether the October 2022 spam regulation (v3) was replaced or amended by December 2026; the CST original was unreachable.
- Fine amounts for spam violations under the Telecommunications and IT Law.
- The name and text of the regulation behind Twilio's statement about resale of domestic traffic.
- Any Saudi rule specific to WhatsApp Business marketing.
