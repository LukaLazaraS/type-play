# The open launch's waitlist mail (written 2026-11-30; nobody to send it to)

**2026-12-09, launch day:** `waitlist-mail.mjs plan` and `admin:live waitlist list` both said the waitlist is empty
(nobody pressed "Tell me when it opens"), so no mail went out and no address was kept. The closed-beta page that collected
them is gone with open sign-up.

Who: everyone who pressed "Tell me when it opens" on the closed-beta page (the `WaitlistEntry` table, live database).
The privacy policy says the address "is kept until we've told you or you take it off the list", so each address is
deleted right after its mail is confirmed sent. When: launch day, once open sign-up is live (`BETA_INVITE_ONLY: "0"` and
`NEXT_PUBLIC_CLOSED_BETA: "0"` deployed), never before: the mail says it is open.

How: as beta 2 (`beta2-2026-11-19.md`): one mail per person from Luka's Gmail in this PC's automation Edge, plain text, no
one else's address on it, a minute or two apart, Outlook and Hotmail addresses last, each checked before Send (recipient,
subject, day, address, link) and confirmed sent. The script prepares the mails and deletes each address after its send;
it sends nothing itself (`apps/server/scripts/waitlist-mail.mjs`).

1. `node apps/server/scripts/waitlist-mail.mjs plan`: reads `admin:live waitlist list`, writes every mail to
   `data/waitlist-mail/plan.json` (git-ignored), prints how many (addresses half hidden).
2. For each: `node apps/server/scripts/waitlist-mail.mjs next` prints To, Subject, the body and a Gmail compose link that
   opens the mail filled in. Open the link in the automation Edge, check it, press Send, wait for Gmail's "Message sent".
3. Then `node apps/server/scripts/waitlist-mail.mjs sent <email>`: takes the address off the live waitlist (`admin:live
   waitlist remove`, one audit row with the address scrambled) and marks it sent. A send that failed: don't run it, the
   address stays.
4. `node apps/server/scripts/waitlist-mail.mjs status` at the end: all sent; then `npm run admin:live -w @typeplay/server --
   waitlist list` says "nobody on the waitlist". Delete `data/waitlist-mail/` (it holds the addresses).

## The mail

`{day}` is the day they asked, written "4 November"; `{address}` is their own address. If billing isn't live yet when it
goes out, the mail is still true: it names only the free plan.

**Subject:** TypePlay is open: make your first game

> Hi there,
>
> On {day} you asked to hear when TypePlay opens. It's open now, for everyone.
>
> TypePlay makes a game from one sentence. You type the game you want, an AI builds it, and you play it in your browser.
> Then you change it by writing what you want: "make the fox faster", "add coins", "make it night".
>
> Start here: https://typeplay.app/create
> Sign in with the same Google account ({address}).
>
> Good to know:
> - Free is 20 credits a month, no card, up to 5 a day. A new game uses about 4 to 5 credits, so about 4 new games a month.
> - A new game takes 10 to 25 minutes. You can close the tab: it keeps building, and it waits for you under My games, at
>   the top right.
> - Simple ideas work best on the free plan, for example "An endless runner where a fox jumps over logs at night".
> - It plays on your phone too, and Share gives you a link to send a friend.
>
> When you've played it, reply and tell me what you liked, what confused you, or what broke. I read every reply.
>
> Luka
> TypePlay
>
> You're getting this because you asked on typeplay.app to be told when TypePlay opens. This is the only mail about it:
> your address is now off that list.

The numbers are beta 2's mail's (`docs/pricing.md` "The free plan"); the text lives once more in the script
(`bodyOf`), which is what is sent.
