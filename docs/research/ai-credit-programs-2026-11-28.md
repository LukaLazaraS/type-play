# AI startup credit programs for TypePlay (HQ, 2026-11-28)

Luka asked (11-28): Microsoft, Anthropic and others give startups free AI tokens (he remembered $150,000 from
Microsoft); can TypePlay get them, and could they pay for free plans (even Ultra free for the first months)?

TypePlay today: self-funded Individual Entrepreneur (Georgia, registered 2026-11-20), no investor or accelerator, the
game agent on the first-party Claude API (Start tier, $500 monthly spend cap: `docs/parked.md` row 24).

## What each program gives a self-funded startup (vendor pages read 2026-11-28 in the automation Edge)

| Program | Self-funded (us) | With an investor or accelerator | Pays for Claude? |
|---|---|---|---|
| Anthropic, Claude Startups (claude.com/programs/startups) | **Closed**: "our current cohort is now full, and we're not accepting new applications"; newsletter for the next cohort | Partner-VC route: up to $100K API credit (search results; the page's "I'm backed" part not read) | Yes, first-party API only (page FAQ) |
| AWS Activate (aws.amazon.com/startups/credits) | **Founders: $1,000, up to $5,000** (self-funded, pre-Series B, founded in 10 years, AWS account on a paid plan, a working company website) | Portfolio: up to $200,000 with an Activate Provider's Org ID (accelerator, angel, VC); AI credits after that, invite only | **Yes**: Activate credits are redeemable for third-party models on Amazon Bedrock, Anthropic named (AWS's own post) |
| Microsoft for Startups (learn.microsoft.com "changes-microsoft-for-startups") | **Up to $5,000** Azure credits, for startups new to Azure, no funding needed (since 2025-07-02; the name Founders Hub is retired) | Referral code from the Microsoft for Startups Investor Network: more credits; the $150,000 is "over time" with progress and Azure use | **Unclear**: Claude on Azure Foundry is billed as Marketplace; founders report it was not taken from their credits (forum reports, unverified) |
| Google for Startups Cloud (cloud.google.com/startup) | Prototyping stage for pre-funded builders (amount not read) | Up to $350,000 over two years (AI startups: year 1 up to $250,000), for Pre-Seed to Series A funding | **No**: "Third-party models are billed directly and are not covered by the program credits" (page footnote 2) |
| GITA, Georgia (gita.gov.ge) with 500 Global's Georgia Startup Academy | Cash grants GEL 50,000 (stage 2) and GEL 150,000 (stage 3); 2026 cohort runs 2026-07-06 to 2027-06-25, so the next intake is about mid-2027 | n/a | Yes (cash). Whether an IE qualifies: unverified ("a registered legal entity in Georgia, or ..." cut off) |

## Conclusion

- The big numbers ($100K-$350K) need an investor or an accelerator. Self-funded, each vendor gives about $1,000-5,000.
- Only AWS's credits pay for Claude (through Bedrock). Google's don't; Microsoft's are doubtful for Claude.
- Worth doing now: **AWS Activate Founders** ($1,000, up to $5,000). It needs an AWS account on a paid plan (Luka:
  account, card, ~10 min), then the application (company website typeplay.app). Using it means running the game agent's
  model calls through Bedrock (the Agent SDK supports Bedrock; a server change and a cost check), which also sits
  outside the Anthropic org's $500 monthly cap.
- Later: Claude Startups when it reopens (newsletter); GITA's next intake (~mid-2027); an accelerator that is an
  Activate Provider / Microsoft Investor Network member would unlock the big tiers (500 Global's Georgia program, Y
  Combinator: both equity decisions, Luka's).

## Decision (HQ, 2026-11-28, after Luka: "if you think we should apply AWS, Microsoft or even google, let's do it")

- **Microsoft, corrected:** its startups page (microsoft.com/startups, read 11-28) says "up to $150K USD in Startup
  credits ... Unlock more credits as you grow on Azure": the path needs no investor (Luka was right), credits grow with
  Azure use, the start without an investor is up to $5,000. **But Claude on Microsoft Foundry is a Marketplace product
  and startup credits don't pay for it**: Microsoft Q&A answers ("no known exceptions"), The Register 2026-03-13
  ("Founder finds Azure startup credits don't apply to Claude"), a $17,600 and a $1,600 surprise bill. They pay for
  Azure's own models (OpenAI) and Azure hosting, which TypePlay doesn't use (Claude Agent SDK; Hetzner). **Not applied
  for now.** It becomes worth it if TypePlay ever adds a cheap tier on OpenAI models through Azure (a different agent
  harness than the Claude Agent SDK).
- **Google: not applied.** Its credits don't cover third-party models (Claude); the big tier needs funding.
- **AWS Activate Founders: applying.** The AWS sign-up page was left open for Luka in the automation Edge 11-28 (choose
  the Paid plan: Activate needs "AWS Account on Paid Tier Plan"); then HQ fills the Activate application.
- **11-28:** Luka made the AWS account "TypePlay" (id 5178-2048-6776) on the **Free plan** ($100 sign-up credit,
  182 days). AWS's docs: "Free account plans are not eligible for other promotional credits", so it must be upgraded to
  Paid (no fee for the upgrade; pay-as-you-go beyond credits; the remaining credit carries over). The Activate
  application then needs an AWS Builder ID (a personal profile, Luka's) and our domain's email (hello@typeplay.app,
  forwarded to his Gmail, `docs/cloudflare.md`); AWS reviews it in "usually 7-10 business days" (AWS's step-by-step
  guide). HQ adds a budget alert after the upgrade.
- **11-28, applied:** account upgraded to Paid by Luka; Builder ID made by Luka; HQ filled the Activate profile and the
  **Founders tier** application (TypePlay, Startup, Gaming, Tbilisi 0159, typeplay.app, founded 2026-11-20, 1-10
  people, bootstrapped, no valuation, launch 2026-12-01, description naming Claude on Amazon Bedrock) and linked AWS
  account 5178-2048-6776 ("Account linking successful"); Luka ticked the terms and submitted. AWS: "We will get back to
  you in 5 to 7 business days" (by about 2026-12-09), by email to his Gmail.
- **Answer, 2026-12-08: refused.** AWS Startups emailed "unable to process your application as it does not meet the internal
  requirements of the AWS Activate Founders program" (checks named: valid billing and AWS account details; consistent business
  information; connection to accounts linked to misuse). Read in Gmail 2026-12-16.
- **Budget alert:** AWS Budgets "TypePlay any AWS spend" (zero-spend template, $1 a month, any usage before credits,
  email to hello@typeplay.app). When the game agent moves to Bedrock on credits, that job replaces it with a budget
  that counts credits (or a higher amount), or it will email on every day of use.

## Free Ultra for the first months: HQ's view

Not recommended. Ultra is 600 credits a month, about $36 of API at full use (1 credit = $0.06 of API; `docs/pricing.md`);
our Start tier's $500 monthly cap is used up by ~14 full-use Ultra users, after which every build stops for everyone.
Self-funded credits ($1,000-5,000 from AWS) are about 28-140 full-use Ultra user-months. Free months also invite many Google
accounts per person and teach a price of zero. Beta testers used 145 credits in 3 weeks on average
(`docs/beta/beta1-findings-2026-11-19.md`), far below Ultra. The metric that matters is free-to-paid conversion; a
short trial keeps it (e.g. 7 days of a paid plan with a card on file, Paddle supports trials), the Free plan stays as is.
