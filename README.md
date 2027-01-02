# Cape Town Challengers Ladder

Rankings, challenges and results for the men's singles ladder hosted at Claremont Tennis Club, run by the Ladder Director (Fin Manjoo). Built like ctt.salwood.co.za: no build step, no dependencies.

- `server.js` reads the ladder's Google Sheet **on the server**, works out the ladder and serves the site plus a read-only API. The browser never sees the sheet, so full names, phone numbers and emails stay private.
- `ladder.js` is the rules engine (also loaded by the page, for "can I challenge this player?").
- `app.js` is the site, `pages.js` the About / Rules / Join / Credits wording (a first draft for Fin), `styles.css` the clubhouse look.
- `sample/` holds a made-up ladder (26 invented players, about eight weeks of play), used until a real sheet is connected. Rebuild it with `node tools/sample.js`.
- Tests: `node --test`.

Run locally with `node server.js` and open http://localhost:8419.

## How the ladder is worked out

Nothing stores positions. Every time the sheet is read, the ladder is **replayed from the start**, in date order. Fixing a row in the sheet therefore fixes everything after it, and every player's rank history comes for free.

- **Joins:** each player enters on their Joined date at their Entry Position (blank means the bottom), and everyone below moves down one. The launch-day seeding is just everyone's Entry Position on the launch date. Each Entry Position is used once, on that player's Joined date, so the same number on different days is fine. **Adding a player touches only his own row** (Joined date and Entry Position): never renumber anyone else, as the site moves them down itself, and changing a founder's Entry Position rewrites the ladder from launch day on.
- **Results:** if the lower-ranked player wins, they take the loser's place and everyone in between moves down one (leapfrog). If the higher-ranked player wins, nothing changes. This applies to challenges, placement matches, forfeits, and League / TSA / Club Champs / club ladder results. Incomplete (rain-abandoned) matches are shown but never count. Friendlies aren't entered at all.
- **Forfeits:** three in a row costs a further 5 places. Any completed match resets the count.
- **Injury and illness freezes:** you hold your place for 2 weeks, then drop 1, then 2 more, 3 more and so on every 2 weeks until the freeze's To date. (The rules say "continuing by an additional spot". Read here as 6, 7, … more each fortnight; Fin to confirm.)
- **Challenge range:** up to 4 places up, skipping frozen players. Newcomers get one placement match (capped at #2), and their first challenge counts as it.
- Rows dated after today wait until their day.

## The admin page

`#/admin` (password: `ADMIN_KEY`, `dev` locally; the old `#/checks` links still work) has four tabs. **Checks** lists everything in the sheet that breaks a rule or doesn't add up, newest first. The **Players** tab has **Add a player**: name, club, phone, visitor pass and the place he goes in at (blank: the bottom). **Check** shows where he lands and who moves down one; **Add him to the sheet** then writes a single new row to the Players tab (Joined today, his Entry Position) and touches nobody else's. The box at the top (**Whose details**) also finds anyone already on the ladder, by typing part of his name, club or place: the form then edits him. **Check** lists what changes; **Save changes** writes only those cells of his row (never Joined), and a new name is also written into every Fixtures, Freezes, Adjustments and Badges row that names him. **Place on the ladder** moves him: if nothing has moved the ladder since his Joined date (no result that counts, no Adjustments move or drop, no injury drop), his Entry Position is corrected, as if he'd gone in there (the site finds the number that lands him on that place, and doesn't flag the change in Checks). Otherwise his start stays as it was and an Adjustments row is added for today (Move to, Spots = the place, Reason "place corrected"), or today's Move to row for him is changed. Check says which, and who moves. **Take him off the ladder** (also in the edit form, each with a Check first): **Off the ladder for now** adds a Freezes row (Off ladder, from today, no To date, Approved), quiet and reversible, and **Bring him back** later puts today in its To date, so he goes back in where he was; **Left the ladder** adds an Adjustments row (Leave, today), which the public movements show; **Delete him** deletes his Players row, offered only when no row on any other tab names him (someone added by mistake). New rows go in the first unused row, so the Freezes tab's ready-made rows of unticked checkboxes are used rather than skipped. The site never writes into a column whose header cell is a formula (like Full Name). Checks it lists, for example:

- a Joined date or Entry Position changed after the Launch Date, with who it moved (shown for two weeks; the site remembers what it last saw in `PROFILE_DIR/players-placed.json`)
- two players going in at the same Entry Position on the same day, or a gap in the starting order
- challenges more than 4 places up, or against a frozen player
- two challenges in a week, or a rematch inside 4 weeks
- matches played while injured
- visitors without a valid pass
- unknown player names
- open challenges past their 10-day (or rain) window
- freeze requests not approved yet
- holiday freezes over the 14-day / 6-month allowance

It never changes anything: the Director decides.

The **Updates** tab says when the site last read the sheet and the rules doc (or why it couldn't). The sheet is read every minute by itself, About, Join and How it Works tabs included; **Read it now** does it straight away. The rules doc is only read when the site starts and when the Director presses **Re-read the rules** (shown only when Settings has a Rules Doc link). Above those, **What's new on the site** lists changes the Director would notice, newest first, in plain words with a link to the right page: the entries are hand-written in `news.js` (add one at the top with each such change; never mention badges there, as the file is public). Each browser remembers the newest entry it has shown, so the Updates tab carries a dot, and new entries a New label, until it's opened.

## The sheet

One Google Sheet (the Director's copy has a Guide tab explaining each tab to Fin) with these tabs. Header names matter, but column order and capitals don't, and extra columns are ignored. Player cells can hold the player's **ID or full name**. A data-validation dropdown from the Players tab makes typos impossible. Dates can be `2026-11-25`, `2026/11/25` or `25/11/2026`.

**Players**: everyone who's ever been on the ladder.
| Column | Notes |
|---|---|
| Full Name | Filled in by a formula (First + Last Name) and used for the player dropdowns on the other tabs. Ignored by the site. |
| ID | Optional short code (P01…). Blank uses the full name. |
| First Name, Last Name | Private. The site shows "David A." (more of the surname when two would clash, "van W." for particles). |
| Display Name | Optional override for the public name. |
| Club | Shown as a badge. Used for the club filter. |
| Member | Y for Claremont members. Blank guesses from the club name. |
| Birth Year | Optional and private. Age groups are not shown for now. |
| Joined | Date they go on the ladder. Blank: the Launch Date for the founding players; for anyone added after launch, the day the site first saw them (or their first match, if it is earlier). Fill it in to be sure. |
| Entry Position | Where Fin places them. Blank means the bottom. |
| Visitor Pass Until | Non-members: when their R250 pass runs out. |
| Phone, Email, Notes | Private, never sent to the site. |
| Challenge Range | Optional. 1 puts a player in the 1-place tier (they only play the player directly above or below). Blank is the usual range. |

**Fixtures**: every match, ladder or not, one row from the challenge to its result. (Until Dec 2026 this was two tabs, Challenges and Matches. The site still reads those two when there's no Fixtures tab with rows, and `node tools/fixtures.js <folder>` merges CSV copies of them.)
| Column | Notes |
|---|---|
| ID | Optional, e.g. 12. |
| OpenedDate | The day the challenge was made. Blank on outside matches (league, TSA…) and on a ladder match only sent in afterwards. A ladder row with no OpenedDate and no result yet is flagged on the admin page. |
| Player 1 (Challenger), Player 2 (Defender) | Plain "Challenger"/"Defender" or "Player 1"/"Player 2" headers work too. Outside matches use them for the two players either way round. |
| Status | Requested (a player has challenged; the other hasn't replied yet), Finalising (both agreed, sorting out the details), Confirmed, Rain, Played, Cancelled, Forfeit. An old Open reads as Requested, and Finalizing works too. Rain means rained out on its Match Date: the replay must be within 7 days of it; once a new day is agreed, change the Match Date and set it back to Confirmed. A row with a Winner counts as played whatever its Status. Requested, Finalising, Confirmed and Rain rows appear on Fixtures and as ⚔ marks, tagged with their status; Requested and Finalising don't stop anyone being challenged. Only Confirmed ones can be the Feature match or Title Match poster. |
| Match Date, Time, Venue | Shown as soon as they're filled in; once played, Match Date is the day it was played. Times show in 24-hour form (10:30am and 17:00pm read 10:30, 17:00). |
| Format | The agreed 3rd set: Full 3rd set, 4-game short set or 10-point tiebreak (dropdown). Shown on the fixture. |
| Winner | Filled in once it's played: that's the result. |
| Score | Either player's side, e.g. `6-4 3-6 10-7` (a third set of 10+ reads as a match tiebreak), `7-6(5) 6-2`, `6-4 2-1 ret`. A retirement is always written with the winner's games first. |
| Jump | Only when the higher-ranked player retired from an outside match, from 1 January 2027: how far up the winner chose to go (`Ladder.retireJump`). `Full`, or `5` to `8`, if they were ahead with a set finished; otherwise `4` or `Stay`. The player picks it on the site with the result; until it's filled in nobody moves, and it's on the admin page's To do. |
| Type | Challenge (default), Placement, Forfeit, League, TSA, Club Champs, Club Ladder, Incomplete. Outside matches get a row when they're known: before they're played if they're arranged in advance, otherwise once the result is in. |
| Event | E.g. "WP Masters", shown next to the result. |
| Notes | Private. |

**Freezes**
| Column | Notes |
|---|---|
| Player, Reason | Holiday, Injury, Illness, Singles League, TSA tournament, Club Champs, Festive break, Off ladder, Other. The festive break is optional: only players who take it get a row, and blank dates mean the whole break (Festive From / To in Settings). It doesn't use up the holiday allowance. **Off ladder** quietly takes a player off: from the From date they're not on the ladder (everyone below moves up one), with nothing in the public movements or on their record (while they're off, even their earlier lines, like joining, leave the recent movements); on the To date they go back in at the place they left (blank To: until further notice; a Move to that day overrides it). Their results and profile stay, and the admin page lists who is off. |
| From, To | Blank To means open-ended (e.g. injured until fit). |
| Approved | A checkbox. Only ticked rows count, since only the Director signs off. |

**Adjustments**: the Director's manual changes.
| Column | Notes |
|---|---|
| Date, Player | |
| Action | `Move to` (Spots = new position), `Drop` (Spots = places down), `Leave`, `Warning` (shown on the profile's ladder record, no movement). All the `Move to` rows on one date are applied together, so a big reshuffle comes out exactly as written, whatever order the rows are in. |
| Spots, Reason | |

**Settings**: `Setting` / `Value` rows, all optional: Ladder Name, Director, Director WhatsApp (e.g. 27794782718), Launch Date, Placements From, Challenge Range, Match Window Days, Rain Window Days, Rematch Cooldown Days, Challenge Every Days, Forfeits In A Row, Forfeit Penalty Spots, Injury Grace Days, Holiday Max Days, Holiday Every Months, Festive From, Festive To, Home Club, Rules Doc (a link to the rules doc, see below). Festive From / To are the optional festive break: matches carry on, and players who take it get a Festive break row on Freezes. Placements From is the first day a newcomer owes a placement match (blank: anyone joining after the Launch Date); before it, the Director slots late entries in with Entry Position.

## The rules page

The full rules come word for word from the Director's Google Doc, "Rules: Challengers Ladder" (linked from Settings → Rules Doc). The site reads it itself with the same service account as the sheet: when it starts, and when the Director presses **Re-read the rules** on the admin page's **Updates** tab (the doc is only read when asked, so a half-edited doc never goes live by itself; the Updates tab also says when the sheet was last read, which happens every minute anyway). rules.js lays it out (headings with anchors for the contents links, the bank details in the bank box, the ladder's old name updated), and the last good copy is kept in `PROFILE_DIR/rules.json`, so a failed read or a restart keeps it. A doc with fewer than 3 sections is refused (probably the wrong doc). For this the doc is shared with the service account as Viewer and the **Google Drive API** is enabled in its Google Cloud project.

With no copy of the doc at all, the site shows its built-in copy in pages.js. To refresh that: export the doc as Markdown (File → Download → Markdown), run `node tools/rules-from-doc.js <file.md>` and check the diff. Locally, a `Rules.md` in the `DATA_DIR` folder stands in for the doc. The site enforces the rules it can: range, Title Shot, cooldowns, freezes, injury decay.

## Ask about the rules

The Rules and How it works pages have an **Ask about the rules** box. The server (ask.js) sends the question with the full rules, as plain text with each section tagged, to Google's Gemini API and asks for a short answer from those rules only, plus the sections it used (shown as links). When the rules don't cover a question, the answer says so and offers the Director on WhatsApp.

Each question is kept for a year in `PROFILE_DIR/ask-log.json` with its answer (or why there was none), never who asked. Under the answer, **Did this answer help?** takes Yes, Partly or No, and for the last two an optional reason (`/api/ask/feedback`, by the answer's random id, within a day). The admin page's **Site stats** tab shows them under Rules questions: the totals, Needs a look (not in the rules, or helped only partly or not at all) with Done, and by rules section; Remove deletes a question for good. A browser that has had the admin page open can try the box without anything being kept. At most 500 a day and 5,000 in all are kept.

The assistant has no tools and is sent only the question, its instructions and the public rules (no bank details), and its answers and the questions are always shown as plain text, so a trick question can only spoil its own answer. Keep it that way: never give it private data, and always escape what it or a player wrote.

- `GEMINI_API_KEY` (Coolify, runtime only) switches it on; without it the box doesn't appear. Make the key in Google AI Studio on a project **without billing**, so it stays on the free tier.
- The model is the newest Flash-Lite the key can use (it has by far the most free requests a day); `GEMINI_MODEL` picks another.
- Limits: 300 characters a question, 8 questions an hour from one address, `ASK_DAILY_LIMIT` a day for the whole site (default 300). The same question the same day is answered from memory. When Google is busy, slow or cuts the answer short, it's tried again, three goes at most.
- On the free tier Google may use the questions to improve its models, so the box asks people not to include personal details.
- `GEMINI_API_BASE` points it at a stand-in for testing.

## About, Join and How it works

These three pages are the Director's own words, from the sheet's **About**, **Join** and **How it Works** tabs, and they update with the rest of the sheet (no redeploy). Each tab is plain text in column A, one paragraph per row with a blank row between, so nothing needs formatting; pages.js (`sheetPage`) lays it out from the words:

- The first row is the page title. A short line in Title Case with no full stop is a heading (a sub-heading if it ends in ":"), and "1. Something" is a numbered step.
- "Label In Title Case: the rest" shows the label in bold. After a line ending in ":", the label lines and short lines that follow become a list.
- Rows with no blank row between them (a name over a title) stay together as a sign-off.
- `[Rules]`, `[How it works]`, `[Join]` and `[About]` become links, `[text](https://…)` links out, and a line that's only `[… WhatsApp …]` becomes the button to message the Director.

The site adds its own parts around them: the bank box after the visitor-pass paragraph and a privacy note on Join, the contact card on How it works, and links on from About. If a tab is missing or empty, the site's built-in wording (`about`, `join`, `howItWorks` in pages.js) is shown instead. `sample/` holds a copy of the tabs for when the site runs without the sheet: refresh it from the sheet when they change.

## Player profiles

Players fill in their own profile (playing since, nationality, plays and backhand, racquet, ladder availability, tennis achievements, a personal summary and a photo; the questions are the `FIELDS` list in profiles.js) on the site, through a personal link. **Everything waits for the Director's approval**, text and photo alike: the site only ever shows approved profiles.

- **Links:** on the admin page (or on a player's profile, once the admin page has been opened with the key), **Send link** makes a new personal link (`/#/me/<code>`) and opens WhatsApp to the player's number from the Players tab's **Phone** column (with no number there, WhatsApp opens with the message ready and the Director picks the chat). A new link cancels the old one, so it's also the reset. Only a hash of each code is stored. On public profiles, "Is this you? Get your profile link" WhatsApps the Director to ask for one.
- **Approving:** the admin page lists what's waiting, with the new photo and the changed answers; **Approve** puts it live, **Reject** throws it away (the approved version stays up).
- **Photos:** cropped to a circle and shrunk to 600×600 in the player's browser (which also drops the photo's hidden location data). The server keeps only real JPEGs under 450KB, under random names. Photos still waiting are only visible with the admin key.
- **Limits:** answers have length limits and fixed choices, the consent box must be ticked, request bodies are capped at 700KB, and one address can save 10 times an hour.
- **Storage:** `profiles.json` and `photos/` in `PROFILE_DIR` (default `./profiles`, git-ignored). **On the server this must be a persistent folder:** in Coolify, add Persistent Storage mounted at `/app/profiles`, or a redeploy loses every profile. Back that folder up with the server. `PROFILE_DIR=off` switches profiles off.
- **Testing locally:** set `TEST_WHATSAPP` to your own number (e.g. `27821234567`) and every Send link goes there instead of to the player.

## Online challenges

The same personal link opens the player's own ladder page, where they challenge, book and report results themselves (bookings.js, and the play routes in server.js). The sheet stays the record: each agreed step is written to the **Fixtures** tab by the service account (so it must be an Editor of the sheet).

- **Switch:** the Settings tab's **Online Challenges** row. `Off` (or no row): nothing changes. `Test: Fin Manjoo, David Alexander`: only those players, and only with each other; their challenges go in as Type **Test**, which the ladder, Fixtures, Results and checks all ignore. `On`: everyone with a link. Results don't depend on this switch (below).
- **Challenge:** checked against the rules (`Ladder.canChallenge`, as the site already shows them), in one step with the challenger's times: up to three (date up to the challenge's deadline, time, venue) and the 3rd-set format, all checked before anything is written. Then a new Fixtures row: the next ID, today's OpenedDate, both full names, Status Finalising, Type Challenge (or Placement, or Test), Notes "Made on the site". A player already in a challenge with someone gets no second Challenge button for them.
- **Booking:** the other player picks one of the challenger's times, or either player offers up to three new ones (date up to the challenge's deadline, time, venue) and the 3rd-set format; Status goes to Finalising. The other picks one: Match Date, Time, Venue, Format and Status Confirmed are written. The challenger can withdraw before then (Status Cancelled). Booked players get an "Add to my calendar" file.
- **Results:** for every player with a link, whatever the switch says, and for every scheduled real match of theirs in Fixtures, however it got there (on the site or typed in by the Director): a challenge or placement with Status Confirmed, or an outside match (League, TSA, Club Champs, club ladder) with a Match Date and no result yet, against another ladder player. The row needs an ID. Without online challenges the page shows only these matches, not challenges or suggestions. From an hour before the start time (from the start of the day when the Time cell can't be read; straight away with no Match Date), either player enters the winner and score (written from the winner's side); the other confirms it, and only then are Winner, Score, Match Date and Status Played written, so the ladder moves. "No, it's wrong" flags it for the Director on the admin page's checks (and opens WhatsApp to him); a result not confirmed within two days is flagged too.
- **Add a match** (one outside the ladder: CT Singles League, TSA, Club Champs, club ladder): at the bottom of a player's own page, and on the admin page's Challenges tab (`/api/admin/add-match`, with both players). Both must be on the ladder. `Bookings.checkOutside` checks the type, event, location, date and time (the time can be left out once the day has gone; a player can go back 14 days, the Director to the launch date), and the same two players can't have two on one day. It writes a Fixtures row with its Type and Event, and no OpenedDate. The balls' brand is optional and always goes in as a new tin (`Bookings.eventBalls`), here and with the result. Once it's on Fixtures it can be the feature match, and it's in Next up and the Round-up message. A venue that isn't in `venues.json` has no weather and no live score from a player's phone: add its courts there (from OpenStreetMap). Added by a player, its Status is Awaiting approval: only the two players see it, on their own pages, and no result can be entered, until the Director approves it in To do (Confirmed; Not approved makes it Cancelled). Added in Admin, it's Confirmed straight away. The result is then entered and confirmed as above. Either player can remove it until a result is entered (Status Cancelled); the Director edits, removes or enters the result of one on the Challenges tab. Until it's played it's in the public view's `outside` list, never in `fixtures`, so it touches no challenge rule (weekly limits, who can be challenged, the feature match). It drops off Fixtures 14 days after its day if no result comes in. On Fixtures and Results its card has a blue strip with the event.
- **What's being agreed** (offered times, a result waiting to be confirmed, a dispute) and a log of every step are kept in `PROFILE_DIR/bookings.json`, never in the sheet.
- **Messages:** after each step the player gets a WhatsApp button with a ready-written message for the other player. It ends with `/#/my`, never anyone's personal link: on a phone where that player has opened their own link before, `#/my` goes straight to their ladder page (the site remembers it on that device); anywhere else it says where to find their link, with a button to ask the Director for it.
- **Suggested challenges** (`Ladder.suggest`): everyone the player can challenge today, best first: places a win gains, then someone who hasn't played for two weeks or more, a poor run of form, times both say they're free (their profiles' Ladder availability), a first meeting or a rematch; someone already arranging another challenge goes down the list, and anyone the player is already arranging one with is left out. Up to three: with fewer than three free today, the rest are players locked out for now (`Ladder.opensOn`), soonest first, each with the day they open up and what's stopping it today. Only locks that end on a known day count: a freeze with an end date, either player's match lined up (from the day after its date), one challenge a week, the rematch cooldown. While testing it's a preview, with the player's own limits set aside.
- **On this device:** the first time a link is opened on a device, a welcome asks "Are you …?" (`welcomePage` in app.js, from `/api/me/<code>/who`). Nothing is remembered, and the link doesn't count as opened, until they tap Yes. That remembers it on that phone, so the ladder shows a **Your ladder page** button for that player.

## Notifications

Any player can turn them on from the **Notifications** tab on their own page. Nothing is sent to anyone who hasn't.

- **What's sent:** a new challenge, times offered, a match booked, moved or cancelled, a challenge refused or withdrawn, a result to confirm, and whatever the Director's WhatsApp to the player would say after something he does. `notify()` in server.js, after each step is saved; never waited for.
- **Choices:** the tab turns notifications on or off on that device, and once it's on lists what they hear about (`Push.KINDS`): their own challenges always, the others as they choose, for all their devices. The admin page's **Site stats** tab lists who has them on (since when, whose push service, and which optional ones), never a device's address. New articles and All match results are off until chosen. An article is sent once, when an article is first published (`firstShown` in stories.js), not when one is hidden and shown again. A result is sent once, when the site first reads it from the sheet with its score (`notifyResults`), to everyone who asked but the two who played; more than three at once go as one.
- **How:** `push.js` encrypts and signs each message and posts it to the phone's own push service (Apple, Google, Mozilla, Microsoft), with no account or library. `sw.js` shows it. The site's key pair and the players' devices are in `PROFILE_DIR/push.json`. Don't delete it: everyone would have to turn notifications on again.
- **iPhones** only allow it from the Home Screen (iOS 16.4 or later). The page's manifest (`/api/me/<code>/app.webmanifest`) opens the Home Screen app on the player's own link, as the app can't see what Safari remembers. The Notifications tab shows the steps, and the app's first screen turns them on.
- **The offer**: after sending or answering a challenge, a player with them on nowhere is offered them (`ntOffer` in `app.js`), until Not now on that device.
- **A new personal link** clears the player's devices. A device still on signs itself up again when the new link is opened there.
- **Icons:** `python tools/icons.py` draws them from the logo.

## Visitors

The site admin's **Traffic** tab on the admin page, `#/admin/traffic`. The admin page takes either key: the Ladder Director's (`ADMIN_KEY`) shows his tabs; the site admin's (`BADGE_PAGE_KEY`, the owner key) shows his and the site admin's own: Traffic, Site feedback (`#/admin/feedback`) and All badges (`#/admin/badges`). The old addresses (`#/traffic`, `#/feedback/inbox`, `#/badges`) forward there (`traffic.js`, kept in `PROFILE_DIR/traffic.json`). Each page opened is counted by day, from the browser (`POST /api/hit` with the page name only; a player's own page is `me`, never its code). A visitor is told apart within one day only, by a hash of their address and browser with a salt thrown away at midnight; no cookies, no addresses kept. Link previews and bots aren't counted, nor any phone that has unlocked the admin or owner pages (`ladder-staff` in its local storage). For players, only the days they open their own page are kept (first, last, how many). The last 400 days are kept.

Since 2026-12-21 the hit also says what was opened inside the page (`sub`: a Stats table, a Rules section, `match` for a shared result or fixture, `older` for page 2 on; never a code) and whether it was a switch inside the open page (`sw`: listed under the page, not another view). The first hit after the site loads starts a visit and carries `from` (a share link's page leaves `ladder-from` in session storage; else a player's link, an invite, a reload, Google, another site, typed) and `ms` (how long the site took to show); the server keeps, per day and side, visits, the first page and whether the visit went on, sources, speed bands and the Cape Town hour. The same endpoint takes `{ tap }` (the buttons in `Traffic.TAPS`, once a day per visitor; `inv-join` when a visit that came by an invite WhatsApps or sends the Join form), `{ problem }` (`load`, `gaveup`) and `{ err, page }` (a browser error from the site's own scripts, cleaned of links, long codes and numbers, at most 50 different a day). `/api/traffic` adds weekday × hour (90 days), weeks (13) and months (12), the errors (30 days) and `chLog`: challenges made on the site in each period and how many have since had a time agreed and a result.

## Badges

Players earn achievement badges, shown on their profile as medals in four tiers: **Club**, **Challenger**, **Masters** and **Grand Slam** (each frame grander than the last). **Which badges exist, and how each is earned, is secret**: a profile only ever shows the badges that player has earned, with what it was for and how many players have it, plus a "?" for the rest. Nothing in this repo names one.

- **Showing them to players:** a switch at the top of `#/badges` (saved in `badge-settings.json` in `PROFILE_DIR`, so it survives a redeploy). Off on the live site until first switched on; while off, badges are still worked out and `#/badges` shows who has what.
- **The rules** are in `secret/` (`badges.js`, its tests, `awards.json` for badges given by hand, and later `art/<id>.svg`), which is git-ignored. The repo holds `secret.enc`, an AES-256-GCM encrypted copy. The server unlocks it at start with `BADGE_SECRET`; without the key the site runs with no secret badges.
- **Working on them** (on the owner's computer, where `secret/` and the key file `.badge-secret` live): edit `secret/`, run `node --test`, then `node tools/secret.js lock` and commit `secret.enc`. Keep commit messages vague ("Badges update"): they're public. On another computer, `node tools/secret.js unlock` with the key restores `secret/`. **Keep a copy of the key in a password manager**: without it nobody can open `secret.enc`.
- **The full list:** `#/badges` (password `BADGE_PAGE_KEY`, `dev` locally) shows every badge, who has it and since when, and the ones nobody has yet. The Director's `ADMIN_KEY` doesn't open it.
- **The Director's own badges:** a **Badges** tab in the sheet (Date, Player, Badge, Tier, Reason) gives any badge he likes. Tier is Club, Challenger, Masters, Grand Slam or Limited Edition (one-offs for special occasions; blank: Masters); Reason is shown with it. These are the only badges he knows about.
- **Remembered:** a few things the sheet forgets (that a challenge was once rained off) are noted in `badge-notes.json` in `PROFILE_DIR`.
- **Artwork:** `/badge-art/<id>.svg` is only served for a badge someone has earned. Until a badge has art, its medal shows its initials.

## Connecting the real sheet

Set `SHEET_ID` (the long ID in the sheet's URL). Then either:

- **Private (recommended):** create a Google Cloud service account, share the sheet with its email as **Editor**, and put its JSON key in `GOOGLE_SERVICE_ACCOUNT` (the JSON itself, or a file path). Editor is only for the admin page's **Players** tab, which adds a player (one new row) or edits one (his cells, and his name where other tabs use it); everything else is read-only. Shared as Viewer, the site still works and the form says to add the row by hand.
- **Quick:** share the sheet as "anyone with the link can view". The ID is only on the server, but anyone who learns it can read the full names.

Before the Launch Date the site shows the starting order (the ladder as it will stand on launch day) with challenges closed, so players can see their seeding early.

Until the sheet has its first row in **Fixtures** (or the old Challenges or Matches tabs), Fixtures, Results and Stats show the made-up matches from `sample/` (with the made-up players' profiles), under a notice that they're examples and not real. The ladder and the real players' profiles are always the real ones. The first fixture Fin enters switches the examples off by itself.

Nobody is blocked for an unpaid visitor pass: the admin page only notes a non-member playing without one, for the Director to follow up.

To try a copy of the sheet locally, export each tab as CSV into a folder and run `DATA_DIR=<folder> TODAY=2026-12-03 node server.js`: `TODAY` pretends it's another day.

The sheet is read at most once a minute (`CACHE_SECONDS`). The page checks every 5 minutes and has a Refresh link.

## What players can do (v1)

- **Viewing as:** pick yourself on the ladder (remembered on the phone). It isn't a login, just a convenience. Challengeable players get a Challenge tag, and every profile says whether you can challenge them and why not.
- **Challenge:** with online challenges on (see above), from their own ladder page. Otherwise a profile lists the four steps: arrange it with the other player (Fin can give their number), both send Fin the agreed day, time, balls and 3rd-set format (a button writes the message), Fin checks it against the rules, and it goes live on Fixtures.
- **Report a result, ask for a freeze:** WhatsApp buttons that open a ready-written message to Fin. Fin adds the row to the sheet.

## Hosting

Same as ct-tennis: a Coolify app (build pack `dockerfile`, Node on port 80), behind a Cloudflare Tunnel route (e.g. `ladder.salwood.co.za`).

- Environment: `SHEET_ID`, `GOOGLE_SERVICE_ACCOUNT` (optional), `ADMIN_KEY`, `BADGE_SECRET` and `BADGE_PAGE_KEY` (badges).
- Persistent Storage at `/app/profiles` for player profiles (see Player profiles above).
- Phones pick up a deploy without a refresh (fingerprinted CSS/JS links, page served `no-store`).

### Deploying

A push doesn't deploy: Coolify is on the home network, so GitHub can't reach it. After pushing `main`, run

    node tools/deploy.js

It asks Coolify to redeploy, follows the deployment until it finishes, then checks the site answers `/health`. The Coolify address and API token come from the shared `C:\Code\.coolify.env` (one folder above this repo, used by every repo that deploys to Coolify, never committed):

    COOLIFY_URL=http://192.168.3.60:8000
    COOLIFY_TOKEN=<api token with read + deploy>

The ladder's Coolify app ID is in the script.

For the club site (WordPress, Digifox theme), ask the admin for a CNAME `ladder.claremonttennis.co.za` pointing at the tunnel, plus a "Ladder" menu link.
