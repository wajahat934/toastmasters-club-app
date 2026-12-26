# Toastmasters club app — handoff

**Repo:** `C:\Users\mwaja\toastmasters-club-app` · **Live:** https://wajahat934.github.io/toastmasters-club-app/
**State:** live and in real club use. `main` is production — every push reaches members within ~1 minute.

---

## Do this before anything else

1. **Bump the cache-buster.** `index.html` carries `?v=NN` on four asset URLs — and
   `demo/index.html` carries three more (the hosted sandbox at `/demo/` shares the ROOT
   app.js/styles/assets, so it goes stale silently if its `?v` is forgotten). Bump ALL of them on
   every deploy or browsers serve the old `app.js`. Currently **v=194**.
2. **Verify against a demo copy, not the live app.** Copy the repo to a scratch folder and replace
   `config.js` with placeholder values (`https://YOUR-PROJECT.supabase.co`) — the app then runs in
   DEMO MODE with fake in-memory data. Serve it and drive it with the browser tools.
3. **There is now a service worker (`sw.js`), and it is network-first on purpose.**
   Read the comment at the top of it before touching it. A cache-first worker would fight the
   `?v=NN` ritual and pin members to an old `app.js` with no way to push them off — the worst
   failure this codebase could have. It was tested both ways: online a changed file is served
   fresh, offline the cached copy is served. It exists because a browser will not offer to install
   a site that has no service worker. If it ever misbehaves in the wild, replace the file's body
   with `self.registration.unregister()` and it clears itself from every device on the next visit.
4. **Watch for backslash halving.** Writing JS through Bash/python heredocs eats one level of
   backslash. `\b` in a patch became a literal backspace byte inside three regexes once, and the
   file still parsed. After any scripted edit: `node --check app.js` **and** grep for control
   characters.
5. **Never rewrite files through PowerShell text commands.** PS 5.1 `Get-Content` reads BOM-less
   UTF-8 as ANSI, so a `-replace` + `Set-Content` round-trip double-encodes every non-ASCII byte.
   The v=71 cache bump did exactly that to index.html and shipped "Â·" garbage to the whole club
   (fixed in v=72 by restoring from git). Bump `?v=NN` with a proper editor/Edit tool, and after
   any scripted rewrite: `grep -c 'Â' <file>` must be 0.

---

## Fixed 2026-12-26 — Forward Planner keeps the contests after a reload (v194)

`placePlanner(m)` runs on every open as well as on a fill.

## Fixed 2026-12-26 — speech and eval buffers work on the showcase sheet (v193)

Showcase lines have no `kind`, so `updateTimes` also matches their `fill` (`scSpk`, `scEval`).

## Changed 2026-12-26 — showcase agenda: two SAAs (v192)

The standing SAA (`clubSaa`, nearest normal meeting) does the Call to Order; the drawn SAA is listed under Supporting Roles.

## Changed 2026-12-26 — no Word of the Day at a showcase (v191)

`noWod(m)` is true for contests and showcases: agenda box, card inputs and message line are all hidden.

## Changed 2026-12-26 — showcase card shows people placed by an officer (v190)

`showcasePlaced(m,kind)` = who sits in the drawn slots. The member card and the
officer box list them ("Have a place") next to the draw list, and a choice whose
places are all taken can no longer be picked.

## Changed 2026-12-24 — opens at once, and taps never disappear (v189)

- `earlyPaint` shows the device's saved copy (kept 30 days) before any network call, only for the login stored there.
- supabase-js is our own file, `vendor/supabase-2.121.0.js` (from npm, unchanged). To update it: new file name,
  `index.html`, and the CDN fallback in `SupabaseApi.init`.
- **Taps win over downloads.** `guardApi` counts every save. `doReload` and `quickVoteRefresh` throw away data fetched
  before or during a save and fetch again. **A new api method that writes must be added to `WRITE_CALLS`.**
- Unsent votes are kept on the device (`pendingVotes.v1`) and sent at the next opening, for up to 12 hours.
- `renderLive` waits for typing and fingers, and puts half-written text back. `Booking…` survives redraws.
- Officers can read the saved copy but not change it until fresh data arrives (`waitingForFresh`).

## Added 2026-12-24 — 🌱 private speaking path with points and badges (v188)

A member's own page: six steps to the Ice Breaker, a score, 10 badges, short confetti. Replaces the parked `growth-path` branch.

- **Needs `migrations/2026-12-24-speaking-path.sql`.** Until it runs, nothing shows. Tested on PGlite (27 checks).
- Private by database rule: only the member and the full admin who started the path (`coach_id`) can read it. Not other
  admins or officers. Start: Members → open the member → "Start a path" (full admins, member must have an account).
- **Speed:** the page is `path.js` (~7 KB gzipped, no library), imported only for people who have a path. Everyone else
  makes one tiny check 4 s after opening (`pathBoot`, `pathCheck`). Not in the device snapshot, not realtime.
- Score and badges are worked out from `speaking_path_log` rows (`calc` in path.js), never stored, and are separate from the
  club points. No streaks and no lost points, on purpose. Tag roles and the speech are read from the bookings.
- Merging a member away deletes their path (cascade).

---

## Fixed 2026-12-23 — the chosen view survives a reload (v187)

"View as officer" was never saved, so every reload dropped it. A lost member view was also reported but not reproduced.
`applySavedView` now runs on every entry; both buttons save through `saveView`. The buttons are now short:
👁 Member, 👁 Officer, ← Admin, ← Officer.

## Changed 2026-12-23 — Agenda tab is for full admins only (v186)

Officers no longer see the Agenda tab (`tabsFor`, owner's call). Hidden only: the database still lets officers save
agendas, so giving it back is one word in `tabsFor`.

## Changed 2026-12-23 — suggestions: private reply button (v185)

Members → 💡 Suggestions has **Send reply** (`sugSend`, private, shown to the sender on My Profile). The announcement
button is now "📣 Post to whole club" and asks first (`sugAnnounce`).

## Added 2026-12-23 — member view stays on; can be an officer's default (v184)

- "View as member" is remembered per person on that device (`viewPick:<id>` in localStorage) until they switch back.
- Members → open an officer → "Open the app in member view" (full admin only) sets `settings.memberFirst[id]`.
  Their app then opens in member view each day; "Back to officer" lasts for that day (`applySavedView`).
  It is a screen choice only: their rights do not change. No SQL needed.

## Changed 2026-12-23 — contest results on the Winners card; fewer showcase roles (v183)

- The 🏆 card shows the newest contest's 1st / 2nd / 3rd when that is newer than the last vote winners
  (`contestPlacings`, `latestContest`, `winnersBoardHtml`). It reads the "on top" special roles by name, so name
  them like "Evaluation – 1st place". Members see them from 8 pm on the day, officers at once.
- Showcase meetings have no General Evaluator, Vote Counter, Grammarian or Ah-Counter (`SHOWCASE_SKIP` in
  `slotListFor`). One that is already booked stays until released. The showcase agenda's feedback line is the TMOD's.

## Changed 2026-12-23 — a simpler screen for Officers (v182)

Officer level no longer sees the DCP Goals and 🧪 Practice tabs, nor Role history matrix / Signup drive /
اردو نام on the Members tab. Hidden only (`isFull` checks in `tabsFor` and `viewMembers`); full admins keep
everything. A co-officer runs the mentor list. A Vote Counter still gets Practice in the member view.

## Added 2026-12-23 — 🤝 mentor list (v182)

Owner's rule no. 1: very simple and foolproof. Officers: Members → 🤝 Mentors, pick a mentor next to a name
(saves by itself; changing or removing asks first). Members: "My mentor" / "My mentees" on My Profile, shown
only when there is something to show.

- `settings.mentors = {menteeId: mentorId}`, null = removed. One mentor per member; two people can mentor each
  other; nobody can mentor themselves. Each change saves only its own entry (`mentorSave`, `sub`), and a failed
  save puts the old pair back on screen.
- Merging duplicate members moves their pairs (`mentorMerge`). A deactivated or deleted mentor counts as none.
- Full admins need no SQL. For OFFICERS run `migrations/2026-12-23-mentors-officers.sql` (after the
  officer-level one); until then their save is refused with a message.
- The pairs are in the settings row, so the data reaches every signed-in member's phone, though the screens show each
  member only their own.
- A bigger feature (speaking path) is parked on local branch `growth-path`; it also uses v182, so bump it.

## Changed 2026-12-23 — showcase: Timer and SAA are drawn too; one role per person (v181)

Opt-in names "Showcase Timer" / "Showcase SAA" (`SCK` lists the four choices).
A member in the draw can't book another role and a member with a role can't
join the draw (`showcaseNoBook`); after the draw, waiting members may book, and
that takes them out of line. Officers can still assign anyone by hand. The
standing SAA would refill the slot, so a showcase reserves `saa|0` in
`blockedSlots` and frees it; "Back to normal roles" puts the standing SAA back.
A drawn SAA is never copied to later weeks (`autoFillStanding`).

## Added 2026-12-23 — 🎭 showcase meetings: opt in + lucky draw (v180)

A practice day before the contests (first one: 26 Dec 2026). Roles & Meetings →
**🎭 Make showcase meeting**. Default 2 speeches, 4 evaluators for each; both
numbers can be changed on the card.

- Members choose **Speeches or Evaluations, never both** (switching takes the
  other off first). Every other role is booked as usual. No Table Topics roles.
- `config.showcase={speeches,evals,draw}`; the deadline sits in
  `config.contest={names:[],deadline}` because the `contest_signups` database
  rule reads it there. The empty `names` keeps `contestOf()` null, so nothing
  treats it as a contest. Opt-ins are stored under the reserved names
  "Showcase Speech" / "Showcase Evaluation". No SQL needed.
- `eval|0-3` belong to speech 1, `eval|4-7` to speech 2 (`slotListFor`).
  Evaluators are dealt one speech at a time so a short list is spread evenly.
- **🎲 Run the lucky draw** (VPE level) closes sign-ups and stores the whole
  drawn order. The rest are a waiting list; "Fill N empty places" seats the
  next in line. `draw.had` = everyone already seated once, so someone who gave
  up a place is not handed it back.
- `slotBlocked` returns true for spk/eval on a showcase, so members can't book
  those slots directly.
- Agenda template **🎭 Showcase**: one session per speech with its evaluations.
  New agendas of a showcase meeting start with it; a saved sheet needs it picked.

## Changed 2026-12-22 — contest agenda: judges get 5 minutes for ballots, was 3 (v179)

## Added 2026-12-22 — "My points" bars: current and expected (v178)

- Points tab, top card (`forecastHtml`): one bar for current points, one for expected, a tip, and a
  breakdown per meeting (date, why, points, status). Next month is folded underneath. A small version
  (`forecastMini`) is on the members' booking page. No database change.
- **Expected = attends every meeting of the month and does the roles already booked.** It includes
  the newcomer boost, the streak bonus and contest sign-ups. Votes and placings are not guessed;
  a vote already won at a meeting waiting for review is counted.
- `gameScores(fc)` is the one engine. Without `fc` it is unchanged (reviewed meetings only), so the
  ranking and Toastmaster of the Month are not affected. With `fc={pid,to:'YYYY-MM'}` it also counts
  unreviewed and future meetings; read only that pid's numbers from such a run.
- `forecastTip()` names the next role the member could really book (gap rules, blocked slots,
  contest sign-ups all checked).
- Private: each person sees only their own expected points.

## Changed 2026-12-22 — contest day: the theme is the contests, no Word of the Day (v177)

`rebuild()` derives both for any `contestOf(m)` meeting: `theme` = `contestTheme(m)` ("Evaluation & International
Speech Contests"), `wod` = {}. Stored values are untouched and return if the meeting goes back to normal. Theme
boxes are read-only that day; Word rows are hidden on the cards and the sheet (`#agSheet.nowod`, any template).
The sheet's theme follows the contests unless someone typed another one (`agRender`).

## Added 2026-12-22 — contest roles and the contest agenda (v176)

- **Roles:** `config.contest.roles` (set by "Make contest meeting"; toggle on the contest card: "Use contest
  roles" / "Use normal role slots") swaps the slots through `rolesOf(m)`: `CONTEST_ROLES` (Contest Chair, Chief
  Judge, Judge x3, Ballot Counter x2, Test Speaker only while the Evaluation contest is ticked) plus SAA, PO,
  Timer x2 (`roleBase`), Tech Host, Camera and any standing role. The + on a slot adds more. `speakersFor` = 0 and
  `ttOn` = true while it is on. Contest meetings WITHOUT the flag (12 and 19 Dec) keep their old slots.
- **Points:** the roles are in `GAME_ROLES` (Chair 5, Chief Judge 5, Judge 3, Ballot Counter 2, Test Speaker 5 —
  the last is our assumption, same as a prepared speech). Contestants and placings are still special roles.
- **Agenda:** template "Contest" (`agTheme2` = `contest`, `contestBlocks`): one session per ticked contest
  (`b.ct`), minutes = entrants x (maximum + 1) until someone types their own; `syncContestBlocks` adds/removes a
  session when a contest is ticked/unticked and the sheet is filled. A NEW sheet of a contest-roles meeting starts
  with it. The `speech`/`eval` blocks stay, empty and `hide:true`, because the fill code needs them. Judges are
  not named on the sheet, on purpose.
- **Join date** means the TOASTMASTERS join date (Club Central "Member since"), not the RTC one (owner, Dec 2026).

## Changed 2026-12-21 — approving a sign-up stamps the join month (v175)

`approveMember(id,true)` sets `profiles.joined` = first of the current month when it is empty, the
`joined` column exists, and the profile is not a guest (`home_club`). Toast names the month. Still
editable on the member card ("🗓 Joined RTC"). NOT stamped: `approveMerge` (merging a sign-up into an
older roster entry — that member joined earlier) and officer-added roster entries (`addMember`).

## Changed 2026-12-21 — SAA at contests; two contests both count (v174)

- `CONTEST_SAA_PTS` = 2: in `gameScores`, a role whose key is `saa` scores 2 when `contestOf(m)`,
  else 0 as before (SAA is auto-booked weekly — owner wanted points at contest meetings only).
- A special role whose NAME contains "contestant" is also collected per member (`extraContests`): the
  highest one competes for "highest role" as usual, every further one adds on top with the newcomer
  multiplier, log line "<role> (another contest)". Owner: "contests are different" — this REPLACES the
  scheme's "higher contest score once". Name contest roles "… Contestant" or they won't stack.
- "How points work" carries one line about contest meetings.

## Added 2026-12-21 — "on top" special roles for contest placings (v173)

`specialAdd` asks a third question (appConfirm "On top" / "Normal role"); "On top" stores `bonus:true`
on the special role. `gameScores` skips bonus roles in `take` (highest-only) and adds them flat after the
vote awards: no newcomer multiplier, not a streak role, log line "🏅 <name>". Pill reads "+N pts on top".
Owner's contest scheme (Dec 2026): contestants = normal points (International/Humorous 5, Evaluation 4,
Table Topics 3) as NORMAL special roles; placings 1st +5 / 2nd +3 / 3rd +2 as ON-TOP roles; Contest Chair
5 (TMOD slot), Chief Judge 5, Judge 3 (members only), Timer 3, Ballot Counter 2. Optional, not built:
Area contest representing +5, winning at Area +5.

## Done 2026-12-21 — 12 Dec contest-practice points (live data)

12 Dec now has special roles Chief Judge 5 (Shaique), Judge 3 ×3 (Pakeeza, Saima, Raja Jehangir),
Table Topics Contestant 3 ×3 (Osama, Shahnawaz, Bilal Khan) + Speaker Syed Zameer, Evaluator Almas,
Timer Saad Umar; marked reviewed (11 present / 21 absent, frozen). Points checked on the 🏆 tab.
- At the time, Grammarian, Ah-Counter and Vote Counter on 12 Dec were already OPEN (no Aatif / Erum /
  Bilal bookings), so nothing was marked absent and Bilal has no VC booking there. Owner told.
- Syed Zameer's test speech was left UNCREDITED as a Pathways project (review asked; answered no).
  Credit it from the meeting's "🎓 credit project…" menu if the owner wants it counted.
- The Points tab still says "1 meeting waiting for review" (likely 19 Dec).
- The Forward Planner TMOD/GE fix shipped as v172 (tested in demo).

**19 Dec (contest meeting) — DONE and reviewed (25 present / 7 absent).** Shaique added as Judge 3 (special role) on 22 Dec. SAA ×3 (extra slots via
`roleExtra`: Areesha Farheen replaced the auto-filled Shahnawaz, + Muhammad Bilal Khan, + Uqba Ali),
Timer ×2 (Adeel Ahmed, Saqib Riaz), Contest Chair = TMOD slot (Ejaz ul Haq), Chief Judge 5 (Erum Rizvi).
Contestants as normal special roles: Table Topics Contestant 3 ×13, Humorous Speech Contestant 5 ×9
(owner's list: Saima + Madiha absent; Adeel, Tamseela, Shaique, Uqba did not compete; Salman Humorous
only; Laiba added to TT). Placings as ON-TOP roles: TT 1 Pakeeza / 2 Taifoor / 3 Sundas; Humorous
1 Wajahat / 2 Taifoor / 3 Laiba. Tamseela ticked present; Saima's old manual tick removed. PO still
Shaique (auto-fill, owner not asked back). SAA scores 0 in the rules (only the attendance point) —
told the owner; not changed.

Done 2026-12-15…18 (live data): 19 Dec = Table Topics (18) + Humorous (12); 26 Dec = Evaluation (7) +
International (5); old 19 Dec role bookings removed; displaced people rebooked on 2/9/16 Jan
(speakers Erum Burhan, Shahnawaz Ali, Haadiyah Haque on 9 Jan, Madiha Imtiaz on 16 Jan; TMOD Noor 2 Jan;
9 Jan TMOD Syed Zameer, TTM Tamseela, GE Noor, Ah Aatif; 16 Jan TTM Bilal, VC Erum). Weekly backup
workflow fails every run (secrets never added) — nothing is backed up.

## Start here — state as of 2026-11-24

**Live at v187, repo clean. Officer level + announce-winners shipped; both officer SQL files have been run (checked 23 Dec).** The owner is the club's VPE and one of three
admins. The club runs live voting in meetings, so `main` is production.

**Read first:** the dated "Added / Fixed / Changed" sections below, newest first — each names the
functions involved. Biggest areas since October: points/gamification (🏆 tab), DCP speech plan
(officers only, DCP tab), backup speakers, one-meeting special roles, extra slots per role (＋),
shift-bookings tool, joint-meeting agenda template, Urdu agenda, ivory + Toastmasters-blue theme
(always bright, no dark mode), members' lite load (speed), in-app dialogs (`appConfirm/appPrompt`).

**Open decisions (offered to the owner, not built yet):**
- **Move-forward safety** — ⏩ and speaker-count "−" move people at once and can push a chain of
  members silently (the toast names only the first). Offered: (1) preview every affected person
  before moving, (2) no pushing unless explicitly chosen, (3) after-move list with WhatsApp
  "copy message" per moved member, (4) restrict chain moves to the VPE. Recommended 1 + 3.
- **One-tap WhatsApp reminders** (wa.me links with a prefilled message per booked member; needs a
  phone-number column). Automatic WhatsApp needs Meta's paid Business API — advised against bots.
- **Supabase quota:** last cycle exceeded egress (6.4 GB / 5); the grace period is OVER, so going
  over again blocks the app. Fixes shipped (images out of settings, lite loads, members don't load
  agenda images). Ask the owner to check Usage → Egress each cycle.

**Shell trap (bit again in Nov 2026):** Python edits sent through a bash heredoc lose one level of
backslashes (`
` arrived as a real newline). Use the Edit tool for anything with a backslash, or
build it with `chr(92)`; always `node --check app.js` after scripted edits.

**How to work on this app (each rule exists because breaking it once hurt the club):**
- Test in a demo copy, never on live data. The scratchpad copy gets wiped between sessions —
  rebuild it by copying the repo there and replacing `config.js` with `demo/config.js`.
  `localStorage.demoLag=<ms>` fakes slow internet. Two windows on one computer share live
  events (admin in one, member in the other).
- Bump `?v=NN` in BOTH `index.html` and `demo/index.html`, plus the version line below.
  `.githooks/pre-push` runs `scripts/precheck.sh` and refuses the push if these disagree
  (enable once per clone: `git config core.hooksPath .githooks`).
- The owner reviews by screenshot and confirms on the real app. Ship, wait for Pages to serve
  the new `?v=`, then tell them what to click to check.
- Nothing may slow down a booking or voting tap. Notifications, saves and logging run in the
  background, never in the tap path. The owner cares about speed above everything.
- Keep explanations to the owner short and in plain English.

**Club rules the app enforces (all decided by the owner):**
- Members vote in the app. Guests vote on paper slips, for Best Table Topics only. Paper
  votes are entered with the Paper ＋ button.
- Fair-use gaps per role group, set in Settings (speeches 3 weeks, TTM 4 weeks at last
  look). Under "all other roles" each role only limits itself.
- One turn of a role family per meeting (no Evaluator 1 + Evaluator 2). Officers can override.
- Members can release a booking until 3 days before the meeting (Wednesday). After that the
  turn counts even if they miss the meeting. An officer unbooking them gives the turn back.
- A long-format speech holds back one SPEAKER slot only. Evaluator slots stay open.
- Officers can reserve (🚫) any empty slot for special meetings.
- Speaker count "−" removes an open slot first. Someone gives way only when every slot is full.
- Agenda defaults: a role can name a default person who shows on the agenda only while the
  slot is unbooked (planned for Camera Master → Noor ud Din). 📌 standing roles auto-book
  their last holder into every meeting (SAA, PO).

**Also delivered outside the app, in `Downloads\Toastmaster\`:** the app-voting Vote
Counter script PDF (`Scripts\Vote Counter (App Voting).pdf`), and the private setup sheet for
backups and alerts (`push-and-backup-setup.txt`). The setup sheet holds the VAPID private
key — never copy it into this repo.

## Outstanding — needs the user, not code

- **Run `migrations/2026-11-30-contest-signups-public.sql`** (owner asked: every member sees the
  contest entrants). Until then a member's phone only receives their own sign-up rows, so the
  "Entered so far" list on their contest card shows just them.

- **Run `migrations/2026-11-30-contest-signups.sql`** (table `contest_signups`). Until then the
  "🏆 Make contest meeting" button does not appear. Planned use: Dec 12 Table Topics + Evaluation,
  Dec 19 Humorous Speech, Dec 26 International Speech.

- **Run `migrations/2026-11-24-announce-winners.sql`** (adds `polls.announced`). Until then
  winners show to members the moment a poll closes, as before.

- **Run `migrations/2026-11-24-officer-level.sql`** (Supabase → SQL Editor), THEN set the
  co-officer and president to Officer (Members → open person → Rights). Until it runs, picking
  "Officer" fails with a sync error and the Officer activity card says the log is off.

- ~~**Run `migrations/2026-10-11-backup-speakers.sql`**~~ **Done** (2026-10-11).
- ~~**Run `migrations/2026-10-03-gamification.sql`**~~ **Done** (joining dates in use).
- ~~**Run `migrations/2026-10-02-voting.sql`**~~ **Done** (settings row confirmed 2 KB, images moved).
- **Backups are built but not switched on.** Add repo secrets `SUPABASE_SERVICE_KEY` and
  `BACKUP_PASSPHRASE`, then run the `backup` workflow once from the Actions tab. Steps are in
  the private setup sheet. Until then, nothing is backed up.
- **Meeting alerts (push) are built but not switched on.** Run
  `migrations/2026-09-16-push-subscriptions.sql`, set the three VAPID secrets, then deploy the
  `notify` function. Steps are in the private setup sheet. Until then the My Profile alerts card
  shows but sends nothing.
- **Camera Master default.** The role was erased by the stale-roles bug (fixed in v100). The
  owner needs to re-add it, set its agenda default to Muhammad Noor ud din, and leave
  📌 standing unticked. Not confirmed done.
- **Supabase region.** Never checked (Project Settings → General). If it is not near Pakistan
  (`ap-south-1` Mumbai is best), moving it is the biggest raw-speed gain left.
- **Offered, not built:** make the install bar fall back to "use the ⋮ menu → Add to Home
  screen" when Chrome does not offer the install itself. Waiting on the owner's yes.
- ~~**Realtime for settings and agendas.**~~ **Done** (2026-09-13): the owner ran
  `alter publication supabase_realtime add table settings, agendas;`.
- ~~**Supabase → Auth → URL Configuration.**~~ **Done** (2026-08-23). Site URL and Redirect URLs
  both carry the Pages URL with its trailing slash, matching `APP_URL` in app.js. Password reset
  was tested end to end and reaches the set-a-new-password screen.
- ~~**Booking-time migration.**~~ **Done** (confirmed 2026-08-23: the column already exists).
  The move-forward fairness rule uses real booking times.
- **Urdu wording review.** The Urdu is machine-written. Least trustworthy: ناظمِ انتظامات (SAA),
  صدرِ اجلاس (Presiding Officer), مجموعی تجزیہ کار (General Evaluator). The sheet is click-to-edit,
  and `AG_UR_RETIRED` + `healRetiredWording()` migrate saved sheets when a wording changes —
  that is how Table Topics became فی البدیہہ تقاریر.

## Answered 2026-08-23 — all three now built

- **Evaluators follow their speaker.** True in both places: the junior-first reorder on the agenda
  (`speechOrder()` sorts speaker/evaluator pairs, not speakers alone) and every move-forward
  (`moveEvaluatorWith()`), which aims the evaluator at the matching slot on the speaker's new meeting.
- **The project credit is asked for at review.** `creditPending()` runs when a meeting is marked
  reviewed and asks about every completed speech with nothing credited against it. One active
  pathway gets a yes/no; several get a numbered prompt. Already-credited speeches are never asked
  about twice — that guard is what stops a project being double counted.
- **Move-forward direction confirmed: last to book gives way.** The rule itself was right; what was
  broken was the speaker-count path (see below).

---

## Where things live in `app.js` (single file, ~3900 lines)

| Area | Notes |
|---|---|
| `AG_UR` / `AG_EN` / `AG_UR_RETIRED` | Urdu agenda phrases. Every generated phrase carries a key; `agKeyOf()` recognises legacy text without keys. |
| `applyLanguage()` | Swaps keyed phrases, re-renders booked names, strips the ٹی ایم honorific, translates the masthead labels. |
| `agDefaultBlocks()` | The standard agenda. Rows carry `k` (translation key) and `fill` (which booking populates them). |
| `AgendaApp` closure | Everything on the sheet: blocks, rows, move/delete, print fitting, language, theme. |
| `meetingBookingCard()` | Booking grid, double-booking check, leftover-booking release. |
| `deferBooking()` / `pushInto()` | Move-forward cascade. Works on meeting **ids** and rebuilds after every write. |
| `authLog()` / `checkConnection()` | Session diary and the sign-in connection probe. |

## Traps that have already bitten

- **Settings is ONE whole-blob row; a save from a stale tab erases everyone else's settings
  changes.** That is how the club's Camera Master role vanished (2026-09-06): a long-open tab
  saved its old roles list over the new one — and the v83 delta-realtime change makes tabs
  stale for LONGER. Mitigations since v85: opening the Settings tab always re-fetches the row
  first (`refreshSettings`, guarded by `settingsDirty`), and settings+agendas are wired into the
  realtime channel (the publication SQL was run 2026-09-13). Since v90 every settings save merges
  only its own fields onto the server row, and since v100 role edits are applied by role id to
  the server's current list (`mutateRoles`).

- **`state` goes stale after writing to `S`.** `bookLocal`/`unbookLocal` mutate `S`; helpers that read
  the derived `state` are stale until `rebuild()`. Moving three speakers at once silently overwrote
  two while the toast reported success. Operate on ids, re-resolve each step.
- **`saveMeetingConfig()` calls `rebuild()` + `render()`**, which remounts the agenda from its last
  *saved* state — writing meeting config from the agenda toolbar undoes the tick that triggered it.
  Use the quiet path.
- **`agRender()` hangs `_minsEl` on block objects and `updateTimes()` looks it up again.** Return
  fresh copies from `orderedBlocks()` and the per-session minute totals silently stop updating.
- **Base table CSS hard-codes `text-align:left`**, which beats `dir=rtl`. Urdu cells need explicit
  right alignment.
- **`sync()` used to fire writes in parallel.** A cascade sends a DELETE and an UPSERT for the same
  row in one tick; unordered, the DELETE could land last and wipe the booking just written — a
  member who looked moved on screen was gone after a reload. `serialiseWrites()` now queues
  book/adminAssign/unbook/setAsg. Demo mode used to answer instantly and couldn't reproduce
  races; now `localStorage.demoLag = <ms>` adds that much fake latency to every demo api call —
  set it and rehearse the messy case (slow entry included: every call in the chain waits).
- **Test the messy case, not the tidy one.** Three fixes came back because the demo sheet had keys
  and the club's did not. The club's saved agendas predate most of these features.

## Added 2026-11-30 — Level 2 rule for the prepared-speech contest (v155; v156 narrowed it)

`CONTEST_PREPARED` (v156: International Speech ONLY — owner: Humorous / Tall Tales / Video have no criteria) needs `currentLevel(mem) >= 2`
(`CONTEST_MIN_LEVEL`, completed level from records); every other contest open to all.
`contestEligible` gates the member's button (🔒 note showing their recorded level) and `contestJoin`;
VPE ticks show "(Level 2+)"; the officer list flags anyone below the level. App-only — the database
does not check levels (pathways live in jsonb). v157: entrants are PUBLIC to approved members (RLS
`signups_read` = is_approved(), public migration) and listed under "Entered so far" on the member card.

## Changed 2026-11-30 — members see 4 meetings ahead; VPE can hide a meeting (v154)

Members' horizon 3 → 4 (owner: so members can prepare for contests). v161 (final, owner
clarified): `memberHorizon()` = 4 only through `WIDE_HORIZON_UNTIL` ('2026-12-05'), then the normal 3
rolling window — after 5 Dec members see 12/19/26, after 12 Dec 19/26/2 Jan. (v159/v160 tried 26 Dec and
a hold; both wrong reads, removed.) Harmless to leave once past. Full admins get "🙈 Hide from
members" / "👁 Show to members" on each meeting card (`toggleHidden`, `config.hiddenFromMembers`,
pill on the card). Member-facing lists use `memberMeetings(n)` = the next n VISIBLE meetings (Book
tab, long-speech jump), so hiding one brings the next into view; `myBook` refuses a hidden meeting.
Screen-level only (a member's own booking on a hidden meeting still shows on My Profile).

## Changed 2026-12-09 — Fill from bookings blanks open roles; planner shows contests (v170)

`applyBookings` now OVERWRITES: a fill row / speaker / evaluator / Supporting Roles box whose slot is open
goes back to "TBD" (was: kept the last name — the owner released the Timer and the sheet kept it). Kept as
before: the edu talk row (fill `edu`) and the `eduQa` line, so hand-typed guest speakers survive. Note that
applyBookings also runs on the Junior-first toggle and practice/standard layout switches, so a name typed
over a booked-role line is replaced there too. Forward Planner: when the next meeting is a contest meeting
(`contestOf`), a non-editable `li.fpcon` lists "Contest (entrants)" and every other planner line hides (v171: TMOD and GE too — no TMOD/GE at contests; v172: switching to a sheet whose next meeting is normal shows TMOD/GE again).
The li is deliberately NOT contenteditable — staticEditables are positional.

## Added 2026-12-09 — 🎯 Contest practice agenda layout (v165)

Agenda toolbar button `agPractice` → `practiceBlocks()` (inside AgendaApp): Opening (v166: SAA `r_call` 2,
Presidential Address `r_pr_po` fill po 3 — NOT r_poAddr, placePoRows deletes those — host = TMOD fill 5) · Table Topics block (v166: "Host opens Table Topics" TMOD 1 + one manual 14-min row, "Selected Speakers") · break 10 ("evaluators complete
their ballots") · speech block (5 speakers) · eval block (v166: "Host opens the Evaluation Session" TMOD 1 + 5 evaluators + TT evaluator, 3 min each;
host row wording avoids "introduction" so placeIntroRow leaves it alone) ·
Closing (TMOD, 5; v167: + Group Picture `r_photo` 1).
v168: break 20 min; sheets made with the button carry `inputs.practice` (hidden checkbox `agPrac`, reset in
loadMeeting, cleared by "⭐ Use standard layout") → class `practice` on #agSheet (set in agRender) hides
the Word of the Day and every Supporting Roles box except the Timer (CSS `:has([data-sup=timer])`).
Hidden, never removed — staticEditables are positional.
v169: the button is gone — "🎯 Contest practice" is an option in the 🎨 template list (`agTheme2` value
`practice`). Choosing it runs `applyPracticeLayout()` ONCE (confirm; declining reverts the list); "Fill from
bookings" and edited minutes keep the layout (applyBookings only refreshes names). Leaving it (any other
option) asks, then restores the standard layout (`agTemplate()` or defaults) and clears agPrac. Sheets made
with the v165-168 button (practice tick, no theme) show the option on load. Uses the STANDARD block ids, so applyBookings/syncEvaluators/placeTTEvalRow work;
the click also quietly sets the meeting's config to speakers 5 + speechFirst (swapOrder puts the
speeches before the break, TT after; TT evaluator lands after the speech evaluators) and clears
tt:false. Buffers 1/1/0. Owner's format for the 12 Dec 2026 practice; no tag roles, no awards.
Planner/format pages for the Dec contests are Claude artifacts (not in the repo).

## Added 2026-11-30 — contest meetings: members sign up instead of booking (v153)

VPE (full admin) presses "🏆 Make contest meeting" on a meeting card → `config.contest =
{names, deadline}` (`contestStart/contestSet/contestStop`; default deadline = 3 days before, 9 pm).
Ticks pick contests from `CONTEST_TYPES`; datetime input moves the deadline; "Close now"; "Back to
normal roles". Members' Book tab shows `contestMemberHtml` INSTEAD of the role grid (and `myBook`
refuses) — "✋ Enter the X Contest" / Withdraw until the deadline. Sign-ups live in table
`contest_signups` (pk meeting+member+contest), private like speaker_backups; RLS `contest_open()`
blocks member inserts/deletes after the deadline (tested on PGlite, 10 checks). Officer card shows the
list per contest in sign-up order + "📋 Copy sign-ups" (WhatsApp). Officers still assign the other
roles from the normal slots. Open-roles message on a contest meeting says "sign up by …" instead.
Not realtime (officers see new sign-ups on refresh). v162: officers/admins (no Book tab) get the same
member card at the top of Roles & Meetings (`myContestsHtml`) to enter contests themselves.
v163: every contest list is MOST JUNIOR FIRST (`contestEntrants` → `juniorFirst`, the agenda's rule) with
a level tag; officer card shows "👥 n participants" (unique people) + per-contest counts; officers can
＋ add any member (`contestAdd`, confirm if below the Level rule) and ✕ remove (`contestRemove`) at any
time — the DB lets officers write after the deadline. Used to merge the Dec 2026 WhatsApp poll (12 entries
added 2026-12-09 via the live app). v164: members' "Entered so far" = one numbered vertical list per
contest, side by side (wraps on phones), with the participant total.

## Added 2026-11-24 — DTM title (v152)

`isDTM(mem)`: a "DTM" level completion is recorded, or the name itself says DTM ("Erum Rizvi, DTM",
"DTM X", "X (DTM)"). `plainName` strips any typed TM/DTM; `titledName` = "DTM|TM " + plain name;
`titledFirst` for first-name nudges. Used by the agenda's `tmName`/`reName` (byForm also indexes the
old "TM <typed name>" spellings so saved sheets re-title on Fill / language switch) and by the
open-roles and role-players WhatsApp messages. 🎖 DTM pill (`.pill.dtm`) on My Profile (+ a line
saying how agendas name them) and on the roster card. Members' phones only load their OWN awards,
so for members only their own profile depends on this — the agenda is admin-only.

## Changed 2026-11-24 — attendance is absent-by-default from 25 Nov 2026 (v151)

Owner's call. Meetings dated from `ATTEND_OPTIN_FROM` ('2026-11-25'): a member is present only with
evidence (`autoPresent` = a role not marked absent, an app vote, or being a vote candidate — TT
speakers) or an officer tick (`config.present`); officers can still mark a vote-only member absent
(`config.absent`). Older meetings keep the opt-out rule. Register shows "n present / m absent" and
"· auto" beside evidence-based ticks. Members' phones can't see others' votes, so `setReviewed(true)`
FREEZES the result into `config.absent` + `config.attendSnap`; after that every device uses
absentList only (points use reviewed meetings only, so all phones agree). `absentIds(m)` feeds
roleHistory's absent counts. Clubs rule: guests and members who joined after the date are left out
(`attendRoster`).

## Added 2026-11-24 — DCP goals 1–6 show who counted (v150)

Each education goal card has "👥 Who counted (n)" (`goalControls` → `goalWho` → `eduAwards`): the
same dated club-year awards `eduCounts` counts, date order. Goals 2/3 and 5/6 split one pool — the
first two Level 2s fill goal 2, later ones goal 3 (same for L4+/5/6). Open state kept across redraws
(`dcpWhoOpen`). Prints collapsed.

## Changed 2026-11-24 — a guest entry can merge into an RTC member (v149)

Guest cards (full admins) now carry "Merge this guest into RTC member…" (`memberCard` select,
`mergeProfiles(guest, member)`): the guest's bookings, wins and awards move to the member, who keeps
login, name, pathways, birthday and stays an RTC member. A member entry still never merges INTO a
guest. Made for Erum Rizvi (honorary, previously a Quantum Leap guest; signed up and was approved
before the merge).

## Added 2026-11-24 — Vote Counter announces the winners; auto at 8 pm (v148)

Members see a meeting's winners (Winners board, 🎉 congrats banner) only once
`winnersShown(mid)`: any poll of that meeting has `announced`, OR it is past 8:00 pm
(`WINNERS_AUTO_HOUR`, device time) on the meeting date. Acting admins always see them; while the
`polls.announced` column is missing (`annColumn()` false) everything shows as before. VC screen:
`announceCardHtml` (shared with Practice — PARITY: `pAnnounce`, `pAnnounced`) shows a big
"📣 Announce winners (n)" once a poll is closed → appConfirm listing winners → `announceWinners`
sets announced=true on every poll of the meeting. 8 pm redraw rides on dateRollCheck (same hour as
the booking rollover — if ROLLOVER_HOUR changes, add a separate check). Screen-only hiding: polls rows
(winner_key) stay readable to members. Points are unaffected (reviewed meetings only).

## Added 2026-11-24 — 👁 View as officer (v147)

Header button for full admins (`#viewOff`, created in render(), `toggleOfficerView`): sets
`viewAsOfficer` and `isFull=false` so every officer lock applies on screen; `realFull` keeps the
true level. Writes made in this view still go out as the full admin (not blocked, not logged).
Hidden while viewing as member; "View as member" resets it.

## Added 2026-11-24 — Officer level + officer activity log (v146)

Three levels: `admin` = full admin (VPE), `officer` (new), `member`. App: `isAdmin` = admin OR
officer (runs meetings, unchanged), `isFull` = admin; `fullOnly()` guards the locked actions.
Officers have NO Settings tab, no ⏩ move-forward, no ⏭ Shift bookings, no 📌 Book the whole DCP
plan, no points-rules edit, and speaker "−" only drops an EMPTY last speaker+evaluator pair (never
moves anyone). Members tab: no Rights picker, approve/merge, deactivate or delete (pending card says
"the full admin approves sign-ups"). Full admin sets rights from a Member / Officer / Full admin
picker on the member card.
DB (`migrations/2026-11-24-officer-level.sql`): `is_admin()` now includes officers (every old
rule keeps working), new `is_full_admin()`; `guard_profile_update` (now BEFORE INSERT OR UPDATE)
blocks officers changing role/approved/active/auth_id or creating non-members; profiles delete is
full-admin only; `settings_guard` lets officers change only cakeDone, gameWinners, agendaHeader,
urduNames, agendaChecklist, agendaAssets, agendaTemplate — ADD a key there if a new
officer-reachable settings save is ever added, or it will fail for officers. Mass moves are app-only
locks (they are ordinary booking writes; the DB can't tell them apart).
Log: `activity_log`, written ONLY by trigger `log_officer_change` (security definer; officers can't
read or forge it) on assignments, meetings, polls, votes (deletes), profiles, announcements, awards,
dcp, agendas, settings — officers only. Repeated agenda/poll/settings/profile/dcp updates fold to one
line per 10 min; rows older than 180 days pruned now and then. Shown in Settings → 🕵 Officer
activity (`activityCardHtml`, `actText`), fetched only when a full admin opens that card.
The SQL was tested on PGlite (27 checks, incl. running it twice). Demo has an "Enter as officer"
button (profile appended LAST so other demo ids stay put) and fakes log rows for common writes.
notify Edge Function accepts officers for announcements (redeploy when push is switched on).

## Changed 2026-11-20 — streak bonus every 6 role meetings (v145)

`gameScores`: +streakBonus at every multiple of `streakN` role meetings (6th, 12th, 18th…), was once
only (owner's call). Log line reads "6-meeting bonus (12 meetings with a role)"; How points work
text uses `ordN()` for 6th/12th/18th. Counted from `gameRules().start` as before.

## Fixed 2026-11-20 — "4:60" on the agenda; agenda images no longer load for members (v144)

- `fmtT` rounds to a whole minute BEFORE splitting into h:mm (0.5-min changeovers printed 4:59.5 as
  "4:60"); `ampm` rounds the same way.
- `assets.js` (built-in badge + ExCom banner, ~170 KB base64, re-downloaded after every deploy) is no
  longer in index.html / demo/index.html. `loadAgImages()` injects it (same folder and ?v= as app.js)
  only when the Agenda tab first renders; offline it renders without the pictures. Members never load it.
- Size note: app.js grew 92 KB → 125 KB gzipped between v103 and v144 (downloaded once per deploy);
  members' data loads are unchanged; booking and voting paths untouched.

## Added 2026-11-18 — fix a typed-in candidate name (v143)

Vote Counter: ✎ beside every typed-in (guest) candidate (`renameCandidate`, appPrompt prefilled; Practice
mirror `pRename`, PARITY kept). Votes and paper adjustments are keyed by candidate `key`, so they stay;
works on closed polls too (winner chip / Winners board pick up the new spelling). Member candidates
(profileId set) have no ✎ — their name comes from the roster.

## Fixed 2026-11-12 — Urdu agenda leftovers; Urdu names for new members and guests (v142)

Audit of an Urdu sheet (every visible Latin text node): the meeting-number chip, both date chips and
the time chip were code-written in English. Now `chipNo()` → "نمبر 351", `agFmtDate` uses `UR_MONTHS`,
`ampm()` says صبح / سہ پہر / شام / رات; `applyLanguage` refreshes the chip and dates. The ExCom bar and
the joint banner got `data-k` keys (`excom_bar`, `joint_banner`) so they swap language while unedited.
Names: `URDU_NAME_PARTS` extended with the newer members and guests; `suggestUrduName` joins
"ul/ud/al" to the next word (اعجاز الحق, نور الدین — was "اعجاز ال حق"); "✨ Suggest" now covers guests
and saves only the entries it adds (per-id merge). Still Latin by design: the header's area/division
codes (A9, B) and any text a member typed (e.g. the theme). Names are machine-transliterated — review.

## Changed 2026-11-03 — white + Toastmasters blue + traces of maroon; no dark mode (v140)

Owner's pick from five mocked-up options. White page and cards; header and buttons #004165 with white
text; Happy Yellow (#F2DF74) on the active tab; maroon on `h2` headings, the header's bottom stripe and
`.cand .score`, echoing the agenda. The `prefers-color-scheme: dark` block is GONE and `color-scheme:light`
is set: every member sees the same bright app. `--gold-ink` (#6B5B13) for gold pill text, since gold on
white is unreadable (2.1:1). `--good` darkened to #27704A. Pairs measured ≥ 4.5:1. Supersedes v139's palette.
v141: page is warm ivory (`--bg` #FBF8F1, `--surface2` #F9F6EE, `--line` #E6DFD1) with white cards; the header's
bottom stripe is gold, not maroon; monthly cake banners are white with a gold outline. Maroon stays on `h2`.

## Changed 2026-11-02 — calmer colours (v139)

CSS tokens only (`styles.css` :root + dark block). New `--head/--head2/--head-ink`: the header is a
Toastmasters-blue gradient with white text in BOTH modes (dark mode used to take the pale `--accent`).
New `--btn/--btn-ink`: solid blue buttons with white text (`--accent` stays the link/text colour).
Dark background softened to slate (#161E26 / cards #1F2A35), softer gold/maroon/green tints, `--shadow`
on cards, radii 12/8. Contrast pairs measured ≥ 5:1. The agenda sheet has its own palette, unchanged.

## Changed 2026-11-02 — roster separates guests (v138)

Members → Roster: "RTC members (n)" first, then a folded "Guests from other clubs (n)" section
(`guestsOpen` keeps it open across redraws), grouped by `homeClub` (case-insensitive, "other club"
last). Guests = profiles with home_club set (`external`), same cards as before.

## Added 2026-11-02 — one-meeting special roles; removed-role bookings editable (v137)

- **Special roles** (`config.special [{id,name,pts}]`, `specialAdd/specialDel/specialCtl`): "＋ Special
  role" on the officer meeting card and in the past-meeting edit panel. A real slot for that meeting
  only (`slotListFor`, key `x…|0`, members can book it), own points (0 allowed), counts as a role for
  the streak bonus, shown in the agenda's Supporting Roles as non-editable `.sup-special` (kept out of
  the positional staticEditables). `SPECIAL_ROLES` rebuilt in `rebuild()`; `roleNameById` and
  `gameScores` read it. Preferred over adding+removing a role in Settings.
- **Past-meeting edit panel lists bookings on removed roles** ("removed role" pill) with the normal
  dropdown, so a last-minute swap can be corrected; points follow the new person.

## Changed 2026-10-29 — joint meeting is a template; break wording (v132)

- "🤝 Joint Meeting" is now an option in the agenda's 🎨 template list (`agTheme2` value `joint`)
  instead of a tick box; the box `#agJoint` stays hidden as the saved state. Picking / leaving the
  template flips it and runs `applyJoint(true)`; `applyJoint` keeps list and box in agreement
  (a v131 sheet saved with the box shows the template). `applyTheme` clears `theme-joint` too.
- Break row reads "☕ Networking & Refreshments" (Urdu باہمی ملاقات و ریفریشمنٹ) with NO times on
  the sheet; the minutes stay editable on screen in a `.no-print` span and still count.
- v133: the break wording is click-to-edit per sheet (`block.label`, saved with the break block;
  cleared = the standard, language-following words). A saved standard layout carries it along.
- v134: "TMOD invites the General Evaluator" (`r_tmodGe`) now also heads the Evaluation Session
  whenever the break sits right before it in the displayed order (not only at Speakathons);
  `moveBlock` re-runs `placeSpeakathonTmodRow` so moving the break adds/removes the line at once.
- v135: `nextNo(m)` skips joint sheets (`inputs.joint` / theme `joint`) and counts only sheets of
  EARLIER meetings; a joint sheet's PDF is named `RTC_Joint_Meeting_<date>`. Sheets already saved
  keep their stored number — check the No. box on later sheets by hand.
- v136: the break line prints its times again — "☕ Networking & Refreshments (from – to)" — and,
  when it is the last block shown, "· End of meeting" (`l_end`, Urdu اجلاس کا اختتام); its end equals
  the masthead end time. Minutes box stays screen-only.

## Added 2026-10-29 — 🤝 joint-meeting agenda (v131)

Per-sheet tick `#agJoint` (saved as `inputs.joint`): `applyJoint()` toggles class `joint` on
#agSheet — an editable `.jointhead` banner ("JOINT MEETING" + the three club names, saved as its
own key `jointText`, excluded from the positional staticEditables, merged in mergeAg) replaces the
club name / number line; the meeting-No. chip, Forward Planner and Club Mission carry `.nojoint`
and are HIDDEN (mission text is positional — never remove it). Ticking swaps the Awards session's
"Feedback from Guests & Awards" for "Certificate Distribution" (`fill:'poJoined'` = every booked
Presiding Officer joined with &) + "Closing Address & Vote of Thanks" (default "TM Fazal",
editable); unticking puts the feedback line back. Urdu keys r_certs / r_closing added.

## Added 2026-10-28 — extra people for a role in one meeting (v130)

Joint meeting (31 Oct): two SAAs, three presidents. `config.extra {roleId:n}` adds real bookable
slots via `slotListFor` (`extraFor`), so "Fill from bookings" keeps them. Officer card: ＋ on a
role's last slot, − on an extra slot (`extraCtl` / `roleExtra`; − releases a booking after an
appConfirm). Not for spk/eval/edu (they have their own controls). On a locked meeting a new slot
is reserved like the role's first slot. Agenda: `roleMap.saa` joins all SAAs ("A & B") on the one
Call-to-Order line; `placePoRows` (called in applyBookings) rebuilds one "Presidential Address"
line (`r_poAddr`, Urdu صدارتی خطاب) per extra Presiding Officer right under the Welcome Note,
keeping each line's minutes; a second Fill does not duplicate them. Standing auto-fill still only
touches slot |0.

## Added 2026-10-25 — shift bookings forward when a meeting turns special (v128)

31 Oct 2026 became a joint meeting (it replaces the Dec 12 joint meeting, which turns routine).
"⏭ Shift bookings…" on each officer meeting card opens `shiftPanelHtml` at the top of Roles &
Meetings: tick the later meetings that should take bookings (leave Urdu / education / contest
days unticked), preview "A → B → C", optional lock of every slot on the start meeting.
`shiftRun` works from the END of the chain backwards: a booking keeps its slot key if free, else
any free slot of the same role, else it STAYS and is reported (never deleted); booked_at and
duration_min travel; theme follows the TMOD, WOD the Grammarian; DCP plan rows on those dates are
remapped; gap clashes listed; `snapshotBookings` → one ↩ Undo restores bookings (not themes /
lock / plan). Planned use: Oct 31 → Nov 7 → Nov 28 → Dec 5 → Dec 12, lock Oct 31.
Also: `autoFillStanding` now skips officer-reserved (🚫) slots — it would have re-filled SAA/PO
on a locked meeting. (That edit missed v128 and shipped in v129 — verified: a locked meeting
stays 0/18 after re-entry.)

## Added 2026-10-15 — link to a Table Topics practice tool (v127)

A friend's tool, https://riseaboveandbelieve.netlify.app (random topic, timing lights, feedback
on fillers/pace/structure; recordings stay on the device; ~77 MB on first use). LINKED, never
embedded: `practiceToolHtml()` card ("🎤 Practise Table Topics", `PRACTICE_TOOL_URL`) at the bottom
of the member Book tab and of My Profile (so officers have it), `target=_blank rel=noopener`,
styled with `a.btn.linkbtn`. Nothing of the tool loads with the app.

## Changed 2026-10-11 — the app's own confirm/prompt for members (v126)

The browser's confirm()/prompt() head every box with "wajahat934.github.io says" (cannot be
removed), which puzzled members. `appDialog` / `appConfirm(msg,ok,cancel)` / `appPrompt(msg,def)`
are Promise-based in-app dialogs (first paragraph of msg = bold question; Esc/tap outside =
cancel; Enter = OK; 44 px buttons, full-width on phones; `.appdlg` CSS). Converted every
MEMBER-facing question: backup opt-in, long-speech question + minutes + "book the later meeting
instead", the Vote Counter's guest name / remove candidate / delete vote, and the Practice
mirrors (pAdd/pRemove/pReset). Officer-only flows (~30 sites: cascades, merges, settings…) still
use the browser box — convert one only by making its function async and awaiting; several sit
inside multi-step cascades, so test each.

## Added 2026-10-11 — anonymous backup speakers (v123)

Member Book tab: "🙋 Be a backup speaker" per meeting with speaker slots (hidden if already
speaking there) → "✓ You're a backup speaker… only the officers can see this" + Withdraw.
Officer meeting card: "🙋 Backup speakers — officers only", first in line first (created_at),
"Make speaker" (`backupPromote`: reserved 🚫 empty speaker slot first, else first empty, via
`assign()` so the 3-week gap confirm applies; removed from the list only if the booking landed)
and ✕. Stored in its own table `speaker_backups` — NOT assignments/meetings.config, which every
member reads — RLS: a member reads/deletes only their own row, officers all. Loaded in loadRest
(`backupsQ` returns null when the table is missing → feature hidden). Not realtime (officers see
new backups on the next refresh), not on the agenda / open-roles message / grid / points / gap.
v125: the member's opt-in is a full-width 48 px `.backupbtn` with the privacy note under it.

## Added 2026-10-11 — book the whole DCP plan; meeting generation fills gaps (v122)

- **📌 Book the whole plan** (`dcpPlanBookAll`): books every remaining plan row in one go
  (speakers agreed their dates with the VPE). Creates missing meetings on the plan's date;
  `planMeeting(ds)` = exact date, else a meeting within 3 days (one rule for status, the
  already-booked check and booking). Officer-style writes, no per-row confirm; `speaksAt` makes a
  rerun book nothing twice; skips (name not found / cancelled / no free slot) and 3-week gap
  clashes with other bookings are listed in one alert.
- **`ensureMeetings` rewritten**: it used to append only after the LAST future meeting, so
  meetings pre-created into April would have stopped every week in between from being generated.
  Now it walks the regular meeting days from the booking day and creates the next ADMIN_HORIZON,
  treating any meeting within ±3 days as that week's (no duplicate beside a moved meeting);
  biweekly stays in step with the last held meeting.

## Fixed 2026-10-11 — agenda: removed roles, TT report row, long speeches (v121)

- **Supporting Roles panel** (`placeSupRoles`, `SUP_RE`): a box shows only while the club has
  that role or the meeting booked someone in it. HIDDEN not removed — those spans are positional
  `staticEditables`. 😄 Joke Master toolbar button follows the role too.
- **Table Topics "Timer's Report & Voting" row now names the TMOD** (`fill:'tmod'` in
  `agDefaultBlocks`; loadMeeting heals saved sheets / the standard layout whose TT `r_timer` row
  has no fill). With speeches-first the TT session runs second, which is when the owner noticed.
  The Evaluation-session report row stays "Timer & Vote Counter".
- **Long-format speeches reach the agenda**: `speechOrder` returns `spkDur` (assignment
  `durationMin`, kept aligned through the junior-first sort) and `applyBookings` sets the speaker
  row to custom with that length (`autoDur` marks it, so a later standard booking in the row
  reverts to 5–7; hand-set customs untouched). Applies on "Fill from bookings" / new sheets.

## Changed 2026-10-11 — speeches first by default; guest names easier (v120)

- `speechFirstOn(m)`: an explicit `config.speechFirst` still wins; when unset it is ON for
  meetings dated from `SPEECH_FIRST_FROM='2026-10-12'` (owner's call), OFF before so old saved
  agendas don't reshuffle.
- Candidate pickers (real VC, Practice mirror, past-meeting winner picker): "✍ Guest — type their
  name…" now sits right under the placeholder, members grouped in an `<optgroup label="Members">`
  (it used to be "Custom name…" at the very bottom). Prompt reads "Guest's name, as it should
  appear on the vote:".

## Changed 2026-10-11 — Vote Counter table fits a phone (v119)

Real VC card and the Practice mirror (`vcPollCard` / `pPollCard`, PARITY kept) use `table.vctbl`:
headings Name · App · Paper · Total, 4 px cell padding, names WRAP (not shrunk — older members),
−/＋ as 36 px buttons in `.pp`, total bold and larger. Measured: no horizontal scroll at 375 px
and 360 px with 5 candidates. Next ideas offered (not built): paper-ballot "tally clicker" mode,
⋯ More menu for Reopen/✕ delete, step strip, full-screen announce card.

## Fixed 2026-10-11 — removed roles keep their name in the past (v118)

The club removed Active Listener and Joke Master (2026-10-10). Their bookings stay in the
assignments table, but `roleNameById` returned "(removed role)" — the history matrix merged them
into one column and the points engine (matches roles BY NAME) scored them 0. Now `roleNameById`
falls back to `settings.retiredRoles[id]` (written by `roleDel`, field-merged per id) and then to
the club's original `rtcRoleSet()` names (covers al/jm, removed before retiredRoles existed).
Re-adding a role later with the same name scores the same. Caveat: pressing "Release" on a
meeting's leftover-bookings warning DELETES those rows — never do it for past meetings.

## Added 2026-10-08 — DCP speech plan, officers only (v114)

`dcpPlanHtml(yr)` card on the DCP tab: the agreed one-reserved-slot-per-meeting rotation to meet
every DCP education goal by April (balanced, shortest-first, 3-week gap kept; Laiba's Level 2 is
the long pole, Shahnawaz's Level 2 the backup). Stored as `dcp[yr].plan` — the dcp table is
admin-only by RLS and members' lite load skips it, so zero member cost. Until edited, the
built-in `DCP_PLAN_DEFAULT[2026]` shows. Status per row is read live from bookings (matched by
exact member name): booked / spoke / missed / didn't speak / not booked yet / not scheduled yet /
meeting cancelled. ✎ Edit: date, member, step, result, add/remove rows. Counts behind the plan came
from the owner, not the app (the app's projectsDone over-reported Laiba/Shahnawaz; a new extra
project exists at higher levels: L3 = 4 now).
v116: plan rebuilt against the club's yearly meetings sheet (Drive: RTC_Revised_Meetings_Education_Plan_2026-27) — no Pathways speeches at edu sessions / Urdu / joint meetings / Jan contests / Murree trip; speakathons carry up to 3 candidates, Nov–Dec routine meetings 2 (the 6-week January break); online Ramadan meetings count; Oct 24 = edu session per the owner (sheet still says Oct 17). `dcpPlanReset` ("↺ Use the recommended plan") drops a saved plan back to the default.
v117: "One speaker's plan" picker under the plan → `dcpPersonHtml` card (member-facing wording from `dcpPersonRows`: step code parsed to "Level N — speech a of b (note)", goal numbers dropped, finishing speech says which level it completes) with 🖨 Print (`printDcpPerson`, `personprint` class) and 📋 Copy as message (`dcpPersonMessage`, upcoming dates only, for WhatsApp).
v115: "Book" button on not-booked rows (`dcpPlanBook` → first empty officer-reserved 🚫 speaker slot, else first empty one, via `assign()` so gap/same-meeting confirms still apply) and "🖨 Print plan" (`printDcpPlan`: `dcpprint`+`planprint` classes, only `#dcpPlanCard` prints).

## Added 2026-10-03 — DCP print + member progress table (v112)

DCP tab: "🖨 Print" (`printDcp`) adds `html.dcpprint` for the print only (removed on afterprint):
light colours forced via CSS vars, inputs shown as plain values, buttons hidden, cards/rows kept
whole, member progress starts on a new page; page margin comes from padding because the
agenda's `@page{margin:0}` is global. New `memberProgressHtml(yr)` card (on screen too): every
active member × pathway — level done (`pathLevel`), projects into the next level, levels earned
this club year. `.print-only` class for print-only lines (the "Printed <date>" line).

## Added 2026-10-02 — 🏆 Points / gamification (v110)

From the club's "RTC Gamification Rules" doc (VP-Membership owns it). New tab for everyone
(`viewPoints`): monthly leaderboard, "my points" breakdown, Wall of Fame, rules table.
Engine `gameScores()` runs client-side over **reviewed** past meetings from `gameRules().start`
(default 2026-10-01): highest role only per meeting (roles matched by NAME via `GAME_ROLES`
regexes — custom roles like Camera Master have random ids), TT speakers = candidates of that
meeting's Table Topics poll (club's choice), attendance-only = 1 (opt-out register, hence the
reviewed gate), +award per closed-poll win, one-time streak bonus at the Nth role meeting,
newcomer multiplier on ROLE points only `max(1, multMax − months/multMonths)` from
`profiles.joined` (no date = 1.0). Guests and unapproved signups excluded. All numbers editable
by officers (`settings.gameRules`, whole-object save). Toastmaster of the Month: officer confirms
the leader of a finished month (ties → pick) → `settings.gameWinners[ym]` (per-month merge) =
the Wall of Fame. Roles not on the rules sheet (SAA, PO, Camera Master, anything else) score 0 and are hidden from the table (owner, v111); holding only one of them still earns the attendance point (`take` ignores 0-point roles).
Members' lite load keeps 60 days of polls — enough for the current and previous month.
"Wordsmith of the Day" in the rules sheet = the Grammarian role (owner confirmed) — no separate award.
v113: tapping a leaderboard row opens that member's per-meeting breakdown under it (`gameToggleMember`, `gameLogHtml`), for everyone. Owner confirmed the multiplier stays as is (roles only; attendance and wins flat).

## Changed 2026-10-02 — one birthday cake a month (v108)

Club rule from Oct 2026: one cake at month end for all that month's birthdays. The per-meeting
cake alert is GONE; admins now see a "🍰 <Month> birthday cake" banner listing the month's
birthdays and the month's last meeting, which stays until an officer presses "✓ Cake done"
(`cakeDone(ym)` → `settings.cakeDone['YYYY-MM']`, field-merged per month). Unticked months keep
showing (looks back 2 months, never before `CAKE_RULE_FROM='2026-09'` — September included at the club's request, v109). The 7-day "Birthdays this
coming week" banner and the on-the-day banners are unchanged.

## Changed 2026-10-02 — booking day rolls over at 8 pm (v107)

`bookingDayStr()` (ROLLOVER_HOUR=20) replaces `todayStr()` in `upcomingMeetings`, `pastMeetings`
and `ensureMeetings` only: from 8 pm on a meeting day that meeting counts as past, the next week
opens for booking and officers can review it. Voting gates, birthdays, cake alert and the release
cutoff still use the calendar date. `dateRollCheck` redraws at 8 pm as well as midnight.
Egress context: last cycle 6.4 GB (limit 5) — Sep 5–6 vote storm (pre-v83) + banner in settings
from ~Sep 13; grace period ends 2026-10-26. Check the egress chart after the Oct 3 meeting.

## Added 2026-10-02 — members' phones kept light for voting (v106)

- **Lite load for members** (`loadCore(lite)` / `loadRest(lite,myId)`, lite = `!isAdmin`): no DCP,
  agendas or birthday-change log; own goals only; polls from the last 60 days only.
- **Vote catch-up** (`quickVoteRefresh` → `api.loadVoting`: last 3 days' polls + their votes).
  Runs when a member's realtime rejoins and when the app returns from >15 s in the background
  (the "vote now" moment: the whole room unlocks at once). The full reload on rejoin is delayed
  15–45 s at random for members; the 5-minute safety reload is jittered over a minute for members.
- **Ballot first**: an open poll is the first card on the member's Book tab; candidates are big
  full-width buttons (52 px, one column on phones).

## Fixed 2026-10-02 later — voting-night load, double polls, birthdays (v105)

- **Voting hang.** Every phone subscribed to `votes` realtime. Realtime checks RLS for EVERY
  subscriber on EVERY change, so 50 voters = 2,500 permission checks for events members may not
  even receive (secret ballot) — Supabase's documented postgres_changes bottleneck. Now
  `api.subscribe(onChange,onStatus,opts)` adds `votes` only when `wantVotesLive()` (admin or
  Vote Counter of a meeting in `vcMeetings()`), `agendas` only for admins; re-subscribes (old
  channel removed) when a member gets booked as VC. Members' own votes are unaffected (optimistic
  queue). NOT load-tested against the live server — watch the next meeting.
- **Agenda images out of settings.** `agenda_assets` table (migration above), loaded only by the
  Agenda tab (`loadAgAssets`), which moves any images still in settings into the table and strips
  `agendaAssets` from the row (settings wins: only old app versions write there). Falls back to the
  settings path while the table is missing. The settings row every phone downloads was megabytes.
- **Double polls.** (1) `startPoll` had no in-flight guard: a second tap on a slow connection
  created a real second poll (`pollsStarting`); (2) the realtime echo of an insert can land before
  the insert's reply, and the reply was then pushed again — same poll twice on the VC screen, and
  deleting the "duplicate" deleted the real poll and its votes. `addOnce()` now used for every
  insert-then-push (polls, meetings, announcements). Unique index catches two devices at once.
- **"＋ Mark member" (paper voter) picker removed** from the VC card and the practice mirror — new
  Vote Counters used it to add candidates. Already-marked voters still show, to unmark.
- **Evaluator labels** number by position (names still follow the row via `n`).
- **Birthday notice 7 days ahead** (`BDAY_NOTICE_DAYS`): cake alert gate 4→7 days, plus a
  "Birthdays this coming week" admin banner counted from each birthday, not from meetings.

## Fixed 2026-10-02 — agenda reverts; standard layout; evaluator arrows; checklist (v104)

- **Agenda edits kept reverting (3:30 → 4:30).** Two causes. (1) `agRender()` queues a save, and
  `loadMeeting()` calls it — so merely OPENING a sheet wrote it back 500 ms later; the meeting
  dropdown also saved the sheet being left, unasked. A device with an old copy on screen (a phone
  left on the agenda tab) re-saved it over newer edits. (2) agenda realtime events updated `S.agendas`
  but never redrew an open sheet, so that screen stayed stale indefinitely. Fixes: opening a SAVED
  sheet no longer saves; the dropdown only flushes a pending edit; every save is a three-way merge
  (`saveAgNow` / `mergeAg`) — `agBase` is the sheet as loaded, anything this screen did not change
  is taken from the server copy fetched at save time (`api.loadAgenda`), per toolbar input, per
  static text, blocks as one unit; an open sheet redraws on remote changes when idle
  (`AgendaApp.remoteChanged`, skipped while typing or saving). Tested with two windows, one stale.
- **Banner reverting.** `agendaAssets` was saved as a whole map, so any image save from a device
  holding an old map put the old banner back. `saveSettingsFields(keys, sub, done)` now merges only
  the touched entries (`{agendaAssets:['excom']}`) and reports success ("Image saved for all admins
  ✓"). Uploads over ~1 MB are redrawn ≤2400 px wide (`shrinkImage`; banner→JPEG, badge stays PNG).
  A settings realtime event missing `agendaAssets` (size cap) no longer blanks it. The first-run
  "no settings row → write defaults" path now re-checks the row first (it would have wiped roles,
  header and banner on an empty read). Root cause on the live data NOT confirmed — if it recurs,
  check whether the owner saw a "Sync failed" toast at upload time.
- **⭐ Standard layout** (`settings.agendaTemplate`): "Save as standard layout" stores timings, line
  order, start time and buffers; every NEW sheet starts from it (`useTemplate` in loadMeeting).
  Names blanked, speakers reset to standard, 🎓 block and Speakathon row left out. "Use standard
  layout" applies it to an existing sheet. Sheets already saved are untouched.
- **Speech evaluator ↑↓** (inside the Evaluation Session only). The first move stamps `row.n` on
  every evaluator row so label + booked name follow the row (applyBookings uses `r.n`); a speaker
  count change clears the stamps.
- **✅ Before-issuing checklist** beside the sheet (≥1440 px wide, sticky) or above it (narrower).
  List club-wide in `settings.agendaChecklist` (editable, resettable); ticks per meeting in the
  agenda's `checks` (merged like everything else). The TBD line shows a live count. no-print.

## Fixed 2026-09-25 — speaker "−" compacts open slots; Speakathon TMOD row (v103)

- **Speaker count "−" no longer bumps anyone when a slot is open.** `spkDelta` always cut the
  LAST slot and pushed its give-way speaker forward, even with an open slot higher up.
  `compactSpeakerSlot()` now runs first: it picks an open speaker slot (preferring one whose
  evaluator slot is also open), moves every speaker/evaluator PAIR below it up one (booked_at and
  a long speech's duration_min carried), reseats an evaluator who sat opposite the empty speaker
  slot in the freed evaluator seat (moving them forward only if no seat is left, with a confirm),
  and remaps position-keyed `config.blockedSlots`. The old give-way flow runs only when every
  speaker slot is full.
- **Speakathon agendas get "TMOD invites the General Evaluator"** (`r_tmodGe`, fill tmod, 1 min)
  at the head of the Evaluation Session via `placeSpeakathonTmodRow()` — added while Table Topics
  is off, removed when it is back on, never duplicated. Called alongside placeIntroRow/
  placeTTEvalRow and from applyBookings.
- **The meeting decides the format on saved sheets**: loadMeeting now sets the hidden agTT and
  agSwap ticks from the meeting (`ttOn`, `speechFirstOn`) after restoring a saved sheet — with
  those ticks off the toolbar, a sheet saved under the old format kept it forever.

## Fixed 2026-09-17 — blank screen on a half-updated cache (v96)

A member's phone fetched a new index.html, lost the connection before the matching `?v=` app.js
arrived, and the cache only held OLD versions under old URLs → silent blank page (incognito
worked, which is the tell). Three defences now: (1) index.html (both copies) carries an inline
BOOT WATCHDOG — 7 s with no screen visible shows a plain "could not load, try again" message
with a retry button, no dependence on app.js; (2) sw.js falls back to `caches.match(req,
{ignoreSearch:true})` — the same file from ANY cached version beats a blank screen, and the next
healthy load replaces it; (3) `pruneSwCache()` keeps the newest TWO versions in the runtime
cache (current + the fallback) and deletes older ones, 15 s after entry. Member-side cure for an
already-poisoned phone: Chrome → Settings → Site settings → the app's site → Delete data, then
reopen on good internet (they sign in again).

## Added 2026-09-16 — backups, alerts, retention list, pre-push check (v95)

- **Pre-push check**: `scripts/precheck.sh`, run automatically by `.githooks/pre-push`
  (enable once per clone: `git config core.hooksPath .githooks`). Verifies app.js parses, no
  mojibake/control bytes, both index files carry the SAME `?v=` and HANDOFF's version line
  matches. Every check is an accident that actually shipped once.
- **Weekly encrypted backup**: `.github/workflows/backup.yml` dumps all tables Mondays 02:00 UTC,
  encrypts (repo is public; data has emails/birthdays), stores as 90-day artifacts. Needs repo
  secrets `SUPABASE_SERVICE_KEY` + `BACKUP_PASSPHRASE` — restore command in the workflow header.
- **🌱 Not-seen-lately list** (`notSeenLatelyHtml`, `NOT_SEEN_WEEKS=6`): top of the admin
  Members→Roster view; members with no non-absent role on a past meeting for 6+ weeks (or ever),
  worst first. Admin-only by construction (the whole tab is admin-only).
- **Meeting alerts (web push)**: per-device opt-in card on My Profile (`pushCardHtml`,
  `pushEnable/pushDisable`, `VAPID_PUBLIC` constant); subscriptions in `push_subscriptions`
  (migration in `migrations/`); sw.js gained push+notificationclick handlers (fetch path
  untouched); sends happen in the `notify` Edge Function (`supabase/functions/notify/`),
  triggered FIRE-AND-FORGET from annAdd (announcement, admin-verified server-side) and
  startPoll (voting open). NEVER await a notify call in a tap path. Inactive until the user
  runs the migration + deploys the function + sets VAPID secrets (their setup sheet:
  Downloads\Toastmaster\push-and-backup-setup.txt — contains the PRIVATE key, never commit it).

## Fixed 2026-09-16 — agenda tab gated on agendasLoaded; edu speaker slot (v93)

- **SERIOUS v88 regression, fixed**: agendas are the LAST data to load and are never in the
  instant-open snapshot. Opening straight onto the Agenda tab during that window regenerated
  the sheet from defaults — the meeting number fell back to `nextNo()`'s floor (the club saw
  358 become 351) and one edit saved the empty sheet over the real one. Now: `agendasLoaded`
  flag; the agenda tab shows a loading note until the saved sheets have arrived once this
  session; `queueAgSave` refuses to save before that; the tab re-renders itself when they land.
  Also `applyDelta('agendas')` no longer stores an event whose `data` body is missing (a big
  sheet can exceed the realtime payload cap and arrive stripped) — it falls back to a reload.
- **Educational Session Speaker is a bookable slot**: a 🎓-flagged meeting's `slotListFor`
  carries a virtual `edu|0` slot (`EDU_ROLE`; `roleNameById` knows it; in `prefillCandidates`'
  CORE list so guests don't become Best Facilitator candidates; `roleMap().edu`). The agenda's
  edu talk row carries `fill:'edu'` and the Q&A line `fill:'eduQa'` (composite: booked speaker &amp; TMOD, rewritten only once a speaker is booked; older saved sheets healed on load), so the booked name
  fills like any role player and survives refills. Unflagging the meeting orphans any booking
  (the usual orphan release flow surfaces it).

## Fixed 2026-09-13 — settings saves are field-merges; the revert class is dead (v90)

Every settings edit now saves ONLY its own field(s), merged onto the server's row fetched at
save time (`saveSettingsFields(keys)` — queued, values captured at call time; replaces
`saveSettingsRemote` everywhere). A stale device can no longer revert fields it didn't touch —
that whole-blob overwrite is what kept winding back the agenda header (district/division/time),
the banner images and, before that, the Camera Master role. Also: the agenda tab now refreshes
settings on open like the Settings tab (skipped while a contenteditable is focused), and the
first-seconds save-from-snapshot hole (v88 snapshot strips agendaAssets) is closed by the same
merge — a save can no longer strip fields it doesn't carry. Cosmetic leftover: at instant-open
the banner shows the default image until the fresh load lands (agendaAssets stays out of the
snapshot for quota reasons).

## Fixed 2026-09-10 — one turn of a role family per meeting (v89)

The weekly gap rule excludes the meeting being booked (so a booking can be moved between its
slots), which left a hole: one member could take Evaluator 1 AND Evaluator 2 on the same night.
`sameMeetingConflict()` now blocks a member from self-booking a second slot of the same role
FAMILY in one meeting (eval family includes the TT Evaluator; tag roles match only themselves;
SAA/PO exempt) — always on, independent of the gap dials. The grid greys the slot with the
reason; officers get a confirm in `assign()` and can still double someone up on purpose.

## Added 2026-09-10 — perceived-speed batch (v88)

- **Instant open**: `saveSnapshot()` after every full load keeps the last data in localStorage
  (`tmSnap.v1` — per-member, 7-day cap, DEMO-gated because the sandbox shares this origin's
  storage; `localStorage.demoSnap='1'` enables it in demo for testing; agendaAssets and agendas
  excluded or the base64 images blow the quota). `paintSnapshot()` in enterApp paints it before
  the fresh load; if the fresh load then FAILS the app stays usable on the snapshot with an
  honest toast. Snapshot cleared on the sign-out button.
- **Split load**: `loadCore()` (settings/profiles/meetings/assignments/polls/votes/announcements)
  and `loadRest()` (awards/goals/dcp/agendas/birthday_changes/suggestions) fetch in PARALLEL but
  core is applied+painted the moment it lands. `loadAll` is gone from both apis.
- **In-place tally**: a votes delta calls `tallyPatch(pollId)` which patches the `data-app`/
  `data-total` cells on the VC card — no rebuild, no redraw, focus survives while a room votes.
  Falls back to the debounced redraw when the card isn't on screen.
- **Pressed booking buttons**: Book/Release flip to "Booking…"/"Releasing…" + disabled on tap
  (myBook/myUnbook take the button as 3rd arg); error paths re-render so the button comes back.

## Added 2026-09-06 late — release cutoff, absent counts, two-window sandbox (v86)

- **Release cutoff**: members can self-release a booking only until
  `settings.releaseCutoffDays` before the meeting (default 3 = Wednesday for a Saturday club;
  0 = any time; dial in the Fair-use Settings card). Inside the window the slot shows
  "🔒 yours now" and `myUnbook` refuses; officers can still unbook from the schedule.
- **A held booking counts toward the gap even when the outcome is absent** — the club's rule:
  the turn is spent once the slot is held past the cutoff, speech given or not. The absent-skip
  in `gapConflict` was REMOVED deliberately; an officer unbooking someone entirely is the
  hand-the-turn-back path.
- **Sandbox windows on one computer share their fake backend** over
  `BroadcastChannel('rtc-sandbox')`: DemoApi `emit()` broadcasts, a listener patches the local
  tables and feeds the app's realtime path. Demo profile ids are now deterministic (`dp0…`) so
  rows agree across windows — uid() ids would not. Only emitting tables sync (assignments,
  meetings, polls, votes, announcements, settings); profiles/awards/goals stay per-window.
  Different DEVICES still don't sync in demo — there is no server.
- `settingsDirty` now clears when the last outstanding settings save lands (was sticky until
  the Settings tab was reopened, which would have blocked incoming settings realtime on the
  device that last edited).
- **Officer-reserved slots** (special meetings): 🚫 toggle on any EMPTY slot of the admin
  meeting card reserves it — members see "reserved, officers will assign", `myBook` refuses,
  the open-roles message stops offering it, and `freeSlotFor`/`openSpkKey` skip it so
  move-forward cascades and long-speech rebooking never land on one. Officers assign into it
  from the same dropdown as always. Lives in `meetings.config.blockedSlots` (no migration);
  blocking only matters while the slot is empty.

## Fixed 2026-09-06 — voting resilience (v83)

The club voted manually one week because the app choked under lag. Two causes, both in the build
(Supabase also had a platform incident Aug 27–31, which amplified them):

- **Every realtime event ran a full `loadAll()` on every connected phone.** On voting night each
  cast vote made the whole room re-download the whole database — a self-made traffic storm. Now a
  recognised event applies just its own ~1 KB row (`applyDelta` + `DELTA_KEYS`, all six subscribed
  tables) and redraws on a 250 ms debounce; sized for 25+ simultaneous voters on weak internet.
  Full reloads still exist but only as: fallback for an unrecognised payload, catch-up when the
  realtime channel REJOINS after a drop (events were missed — `subscribe`'s status callback), and
  a 5-minute safety net for the unsubscribed tables (settings, agendas — an agenda edit by a
  second device shows within 5 min, it used to piggyback on other events). Reloads are debounced
  (400 ms), single-flight, and `reloadSeq` drops any response superseded while in flight.
  DemoApi now EMITS these events from its own writes, so the delta path runs in demo too.
- **`castMyVote` waited on the server before showing anything.** Under lag the tap looked dead,
  the member tapped again, and a stale reload made the vote appear and then vanish. Votes are now
  optimistic: `pendingVotes` queue + `flushVotes()` retries with backoff (and on `online`),
  `overlayPendingVotes()` re-asserts unconfirmed votes after every reload, a definitive server
  refusal (RLS / voting closed) drops the vote with an honest toast instead of retrying forever,
  and `beforeunload` warns if a vote is still unsent. RULE: a tap the member saw acknowledged
  must never silently reverse — anything new in this area keeps that property.

Also added (same day): **fair-use booking gaps** — at most one booking of a role per member per
N weeks, counted both ways from the meeting date, skipping cancelled meetings and 'absent'
outcomes. Every role maps to a gap GROUP (`GAP_GROUPS`/`gapGroupOf`): spk 3wk and ttm 6wk by
default; eval (speaker evaluators AND the TT Evaluator count as one evaluator turn), tmod, ge
each have their own dial defaulting to 0; every other role (Timer, Camera Master, whatever gets
added) shares the single 'tag' dial (default 0) — one number, but a tag role only limits itself
(Timer doesn't block Grammarian). SAA/PO exempt (standing auto-fill). Stored in
`settings.roleGaps` keyed by GROUP (jsonb — no migration). Members get a greyed slot + reason
and a hard stop in `myBook`; officers get a confirm in `assign()` and can override.
`consecutiveSpeech()` still exists and only matters if the speech gap is set to 0. The
open-roles WhatsApp message (`openRolesMessage`) now also lists who has booked what
("Already booked — your reminder").

## Fixed 2026-08-23

- **Reducing the speaker count deleted the evaluator.** `spkDelta` moved the dropped speaker forward
  but called `unbookSlots` on `eval|N` — while the confirm dialog promised both would be moved. The
  club silently lost an evaluator booking every time the speaker count came down. Now both move, and
  the whole thing rolls back (`applySnapshot`) if either has nowhere to go.
- **A meeting with no slots for a role broke the chain.** `pushInto` treated it as a dead end rather
  than skipping it, so one Urdu night with zero speeches stranded everyone behind it.
- **The session diary threw away its own detail.** `authLogText` printed only the event and the
  online flag, and `api.refresh()` discarded the error entirely — so a member could send in a log
  saying `refresh-failed` and nothing more. Both now carry the reason, and a token the server has
  retired is cleared instead of being retried on every load.
- **The agenda now says the changeover time is there** (`#agBufNote`, under the table, prints on the
  PDF, both languages). Without it the To of one row and the From of the next differed by a minute
  nobody could account for.

## Recently added, worth knowing

Urdu agenda (per-meeting toggle, RTL, name inventory under Members → اردو نام) · Independence Day
green theme + one-click layout · movable/removable sessions, rows and the break; rows cross session
boundaries · Joke Master one-minute line · speakers can go to 0 · practice tab · password reset ·
move-forward with undo · attendance register · speech→project credit · Practice tab now mirrors
the live Vote Counter (candidates prefill from a fake meeting's bookings through the real
`prefillCandidates`, a "what members see" ballot card the trainee can vote on as `P_ME`, custom
categories start empty, 5 am rule explained). PARITY RULE: any change to the real Vote Counter
tab must be mirrored in the practice functions (`p*`) — it has drifted before.

