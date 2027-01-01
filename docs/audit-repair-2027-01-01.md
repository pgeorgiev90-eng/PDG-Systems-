# PDG Systems — audit repair, 2027-01-01

## Verified observations before changes (not evidence of deployment)
- Public browser catalog requested with `?page=2`: 989 matching products, 24 cards, URL reduced to `catalog.html`. This disproves a complete catalog outage **at that observation only**, not a previous/intermittent outage. A page parameter resetting to the first result set is confirmed.
- Public shop with blank query: no category-error text; 12 featured items, status "Страница 1 от 83 · 989 артикула". One AI launcher in each of these pages. Product example EUR 950.30 net and EUR 1140.36 gross (20% VAT).
- Repository base: `fb18d37266b99595d5a7de216ea58feed72e18b4`. Existing CSV parser rejects a manufacturer code matching more than one product; stable #ID selects a single product. Actual product records, codes, prices, authentication and payment processing are not modified.
- Existing hidden honeypot wrappers already use `hidden`, `tabindex=-1`, `autocomplete=off`. Added explicit ARIA treatment without removing server-side protection.

## Repair in review
- Real client-side page windows of 24, preserved URL, bounded invalid/out-of-range input, next/previous pushState, filter reset, Show more, retry and bounded API calls. Technical-facet failure degrades to basic catalog.
- Shop empty/error/retry state is explicit, rather than hiding the entire featured section on API failure.
- Display stable #ID on product cards, product detail and ambiguity messages. Preserve manufacturer code and refuse ambiguous rows. Gross EUR primary, net secondary, including server rendering.
- Align primary corporate navigation on nine landing/shop pages while keeping local shop/cat actions; correct stale banner and copyright; clarify hidden honeypot. OPS landing retains local sections and includes link home. Six compatibility pages use meta refresh and fallback links, not server-side HTTP 301.
- Existing single AI widget retained; offline helper remains as integrated help, not a second visible launcher.
- Tests: `node --test tests/audit_pagination_sku_test.cjs` (7/7 local); `node tests/catalog_filters_test.cjs` (passed local); changed JavaScript syntax checked; static markup checks on 10 pages. Additional browser-DOM tests in CI; PHP and full JSDOM runtime unavailable in local environment.

## Qwen collaboration
Private bounded text tasks:
- A1 `19eee445-7f1e-406f-b0eb-caa316926740`: diagnostic hypotheses, not evidence of outage.
- A2 `bb2fb0f2-7383-48d4-9d5b-3edf5ff26ac6`: VAT test design; corrected erroneous gross-base assumption.
- A3 `c2a0e9ef-5fa8-44a0-911e-d09c6d1f79aa`: pagination, clamp, filter reset, history; incorporated into tests.
- A4 `13abc0ac-09d1-4d4c-8b37-2386f0e8250c`: variant validation and net-price examples; corrected distinction between repeated input rows and ambiguous product codes.
- A5 `2965a646-066a-4153-aa88-8cf104235013`: confirmed corrected lessons in the supplied context; model explicitly reported no persistent memory write capability. No claim of RAG ingestion or weight training.

## Pending separate decisions / tests
- Live verification after a scoped release, including mobile/keyboard, product/cart VAT and each newly added alias. Production deployment is not implied by this record.
- Server-side HTTP 301 aliases may be installed after review of live Apache configuration. Do not replace the live .htaccess blindly.
- Guest CAD requires an isolated local demo without account/private project endpoints or checkout; do not remove the editor's server authentication.
- OPS login UI requires separate repository and session/API authorization tests. Hidden DOM alone isn't evidence of data disclosure or auth bypass.
- Corporate email alias must exist and receive mail before changing contact details; real payment/subscription activation requires payment integration and owner-approved plan.
- Persist this record in project version control. To automatically ingest to RAG, use a verified private knowledge destination with least privilege, source/test metadata, deduplication and independent fresh-session retrieval. Do not copy private code, logs, PII or secrets into text-only model requests.

## Update: validated review and isolated demo
- Initial branch CI run 53156816431, job 164608174412: actual log confirms 7/7 unit tests, PHP server-rendered price test, existing desktop/mobile filter suites, manufacturer and shared-category suites, and direct URL/history/facet-degradation/retry DOM regression.
- A6 Qwen task `e5d5ef71-2fa1-4627-88b0-84f0d310df00`: local guest/OPS acceptance checklist; OPS work is separate PR 7, with isolated anonymous/authenticated HTTP checks and full CI run 53157709138.
- A7 Qwen task `001ec24e-5951-4aa5-b7ef-9d8fad4267fe`: grid boundaries, overlap, empty state and no persistence; incorporated in minimal guest demo. Added cad-demo.html/js and 4/4 local tests. This is a fixed synthetic placement demo, not the real CAD editor; cannot save, access account projects, buy, connect to API, or generate engineering documentation.
