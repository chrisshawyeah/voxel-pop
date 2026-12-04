# Blockers, levels only

Called Crumble Crew until 2dec. The names the browser saves progress under (`crumble-crew.level`
and the rest) and the error tracker's project (`crumble-crew`) keep the old name, so nothing saved
is lost.

A cube-popping puzzle. A sculpture made of coloured cubes turns in the middle. Tap the front
crew member of a line to send it up to a launch pad, where it pops cubes of its colour until
its number runs out. A crew member hits only cubes you can see: a cube with a face on the open
air around the sculpture, turned to the camera, with no other cube
between some part of that face and the camera, whether straight on, at a slant into a notch, under
a part that sticks out, or from below. Any cube that shows at least a quarter of a face's worth on
the screen can be hit, and a crew member never waits while one of its colour shows that much (the
tests check it against a picture of a phone's screen). The cubes stand flush, so nothing behind
them shows through. The sculpture floats in the air, with nothing under it, and turns, so its sides come
round in turn and its underside can be hit when you look from below; drag it to turn it
yourself, and drag up or down to tilt the camera, from below it to almost straight
down. Each crew member hits the cube of its colour nearest the front, the one nearest the camera,
so turning the sculpture aims them; a finger on the sculpture only turns and tilts it, with no
lens over it. Crew who have waited a while with nothing of theirs in
view make the camera look higher, then lower (into a pit, under a part that sticks out); only
after about 17 seconds of that may a shot take a cube out of sight. So the sculpture is eaten
from the outside in, and the puzzle is in its layers: a colour hidden inside comes out only as
the cubes covering it go, and a crew member whose colour is still hidden waits on its pad,
taking room, until then. Clear every cube to win. If every pad is full and
none of them can hit anything, you are out of room: a tap takes back your last send, and another
tap the one before, back to the start of the level if need be.

Undo is unlimited, but a level won with no undo at all is a *clean clear*: the win says
"Doughnut popped! Clean clear", and the level keeps one small star beside its name in the top
bar. Undos are counted for the attempt (a restart of the level starts the count again); taking
back a send never lowers the count, and it survives a reload.

The crew show what they can reach. The front of a line is *ready* (a white rim and a glow, eyes
up) when its colour has a cube on the outside that no shot has taken yet, so it pops the
moment it is up; otherwise it is *covered* and looks plain. On a pad, a crew member with nothing
to hit is *asleep* (dim, eyes shut, a "zz") and its pad turns dashed: it is waiting, not broken.
All of it comes from the same test the rules use (`st.exposed` in `js/logic.js`) and switches
the moment it changes; only the glow fades.

What sending a front now would do is the rules run on a copy of the board (`forecast()` in
`js/logic.js`), with the crew already on the pads and the shots in the air, if no more crew are
sent after it: it *finishes* (fires its whole number and frees its pad) or *parks* with some still
to fire, and it may *strand* crew already on a pad: ones that would have finished without this
send and now park ("finishes; strands red 12": the red crew member on a pad would be left with 12).
Under every front it shows as a tick (finishes and strands nobody), "parks 23", or "strands" (it
finishes, but leaves someone parked), the last two in a dashed box like a waiting pad. In words,
"finishes; strands red 12" over "with no more sends", it appears above a front while the
front is pressed and held (300 ms; that press sends nobody, a quick tap still sends at once),
while a mouse is over it, or while it has keyboard focus; screen readers hear it in the front's
name. It wraps to stay on the screen however many crew a send strands. It is worked out again
whenever the board changes and, while shots are in the air, on every
tick, so it is right the moment it shows. It is hidden while every pad is taken ("no free pad"
when asked). Levels 1 to 3 always show the marks under the fronts. From level 4 they show too, with
the line "Hold a front crew to preview. Tap to send.", until the player has held a front (or kept
a mouse or the keyboard on one) for 300 ms while it showed a real forecast (the page in view and a
pad free, not "no free pad"); from then on, from level 4, a front shows only ready or
covered and the words come when asked. The browser remembers it (`crumble-crew.taught`), so a
player who starts on a late level is taught the same way. A crew member already on a pad shows
"parks 23" as soon as a later send has made it certain to park (`fates()` in `js/logic.js`).

Tapping a crew member behind the front opens that whole line, front to back (a line with a "?"
lists which crew the "?"s are among); any tap closes it and sends nobody. Once the crew still
hidden are all the same crew, there is nothing left to guess and they are shown as themselves
(`revealLone()` in `js/logic.js`), so a level dealt with one hidden crew member shows no "?".
"+4" under a line's third crew member means four more behind it.

The lessons, one line at a time: "Tap the front crew" on levels 1 to 3 until the first send; on
level 1, just after it, what the tick means, for 2.5 seconds; on any level, the first time a crew
member sleeps on a pad, "Sleeping crew keep a pad. Clear the cubes covering their colour." until that
crew member wakes (and at least 2.5 seconds); and from level 4 the line about holding a front,
until the first hold. Only time on screen counts toward the 2.5 seconds: not while the line is
hidden (out of room, a win, a message over it, the page in the background). The browser
remembers each once it has been seen (`crumble-crew.taught`).

Normal speed is 45 ticks of the rules a second (`TICK_RATE` in `js/logic.js`), half again the 30
it was until 2dec: the sculpture's own turn, the shots, the landings and the camera's swing all run
that much faster. How fast a finger turns or tilts the sculpture before the crew hold their shots is
a speed of the hand, so it stayed the same in radians a second (`WHIRL` in `js/logic.js`).

The rules and the shots run four times as fast only while there is nothing to send (every pad
taken, or every line empty); with a pad free and crew in a line they run at normal speed however
long the player takes to choose. They drop back to normal the moment a finger goes down (and stay
there while it is down, even with every pad taken), and never run faster than normal while a crew
member is still landing on its pad, so its flight up always ends before its first shot (`pace()`
in `js/logic.js`).

Every level gives one power-up, free, to use once at any moment, out of room too (the button top
right of the stage). The level decides which:

- **Extra pad**: one more launch pad for the rest of the level (six fit on a phone).
- **Swap**: tap it, then a line: its front crew member trades places with the one behind it (a "?"
  there shows as it comes forward).
- **Lift**: tap it, then a pad: that crew member goes back to the front of its line with the shots
  it has left, and the pad is free.

It is one per level and set by the level, not picked, and an unused one does not carry over: each
level stays one puzzle with one known tool, and nothing piles up to make a later level easy. Out of
room with an extra pad or a lift left, the button glows and the message offers it next to undo.
Using it is a move like a send: undo takes it back (the power-up comes back too), and a saved attempt
plays it again (`usePower()` and `Attempt.power()` in `js/logic.js`). One level is built around
its own (`needs` in `js/levels.js`: 20, the atom; the pagoda keeps
its first size and tuning until its bigger sculpture reaches its bands; the jellyfish and
hourglass are grown, each on one pad fewer, two, and the submarine at 1.21): a player
who reads the forecast but never uses the power-up wins at most 15% of plays, one who uses it well
wins inside the level's band on the curve, and the planning player still finds a win without it, so
no level is ever impossible without its power-up.

There are no coins, menus or ads. Just 20 levels.

Play: https://chrisshawyeah.github.io/voxel-pop/

- The undo button at the top left takes back the last send at any time: the cubes come back, the
  crew member goes back to the front of its line, the pads and the shots in the air are as they
  were. It is dim when there is nothing to take back.
- The arrows at the top go to the previous and next level. A level left half-played is kept, as
  it was, and comes back when you return to it.
- Tapping the level's name opens every level on one page: a tile for each, with its number, name
  and best stars, "Playing" on the level being played and "Half-played" on any other left
  half-played. A tile starts its level the way the arrows do, so a half-played one comes back as it
  was; the tile of the level being played just closes the page, as do the X and Escape. Under the
  tiles, "More games" has a card for each of Chris's other games ("Tiddier — tidy the room"), a
  plain link on the same site, so it opens in place, the iPhone app too, with the level being played
  saved as the page goes; a game is one line in `MORE_GAMES` in `js/main.js`. Restart, at the foot,
  starts the level being played again from scratch and forgets what was kept. The rules wait while
  the page is open. Four tiles a row on a phone, five from 600 px wide; the tiles and games scroll in
  a short window, and a level added to `LEVELS` gets its tile.
- The bar under the level's name shows how much of the sculpture is gone; it flashes and chimes
  when a colour is cleared, bumps as each crew member finishes, and has marks at half and three
  quarters: passing one says "Halfway!" or "Nearly there!" with a chime.
- Crew finishing within 1.2 seconds of each other make a combo: "Nice x2", "Great x3", up to
  "Amazing x5" and on, over the top of the stage, with a note a step higher each time. It is only
  feedback (`Juice` in `js/juice.js`): no points, nothing the rules see. The win shows the level's
  best combo in a tile beside the cubes popped and the undos taken.
- Everything moves as a cartoon does: a level's card drops in over the stage and flies off as the
  sculpture lands; crew crouch, hop and land squashed on their pads, their bodies drain as they
  fire, and finishing they hop and pop into sparkles with "+120" while a sparkle carries their cubes
  to the progress bar; shots fly as small white balls, edged in the crew member's colour, with a
  short tail, sized to the cubes (most of a cube across, 4 to 12 px, narrowing to 0.7 of that by
  the time it lands), and at most one ball leaves a
  pad every 40 ms, so a big sculpture's volleys stay a few balls in the air (the shots between still
  land, glow and pop their cubes, just without a ball drawn); cubes swell a fifth, pop past their
  size, and where a ball lands, burst into a few chips about a third of a cube across that are gone
  within half a second and a cube and a half; a win flashes and shakes the stage, and its card
  sits in slow rays of light; out of room the message bounces in red and the crew on the pads
  wobble dizzily and sweat; a power-up's sparkle flies to what it changes, and a swap's two crew
  trade places in arcs. With reduced motion set on the phone, the words and sounds stay and the
  moves go.
- The speaker at the top right turns sound and the buzz on or off; the choice is remembered.
- Every attempt at a level is kept on the device (`crumble-crew.tries`, `js/tries.js`): its sends in
  order, its undos, the power-up, each time out of room, a win or not, and the time played (only
  with the level on the screen). A win records the tries it took: the times out of room (not counting
  one the power-up got it out of, as the person counts), and each attempt started again with none,
  since the level's last win, plus one. `summary()` gives each
  level's "your tries" in a few words ("Won on try 2 in 3:10; before: 1"), for the level page.
  Once an attempt ends it is sent, with nothing about the player (no name, address or time of
  day), to GlitchTip's plays-only project `blockers-plays` through the same door as the error
  reports; the job that turns the game's errors into Work items reads only the error project. A
  play that cannot be sent waits on the device. `node tools/tries.mjs fetch > plays.json` reads
  them back (`PLAYS_SSH` says how to reach the monitoring server) and `node tools/tries.mjs compare
  plays.json` sets each level's tries, time, sends and first send beside the person's forecast.
- "All 20 cleared" shows the moment every level has been won since the last time it said so,
  whichever level was the last one missing (`crumble-crew.cleared-levels` keeps one bit per
  level, and the game keeps it in memory too, so it works for a visit with storage blocked).
  Winning level 20 before that shows "Level 20 cleared". Under either, how many levels have their
  clean-clear star ("7 of 20 clean clears"), or "All 20 clean" once every one has. Either stays
  until a tap starts level 1.
  How many times every level has been cleared is `crumble-crew.all-cleared`; the clean clears,
  one bit per level, `crumble-crew.clean-levels`.
- Each level being played is kept in the browser's storage (`crumble-crew.attempt.7` for level 7),
  and in memory for the visit, so the arrows bring it back even when storage is blocked or full:
  the sends and their ticks with a check of the board after each, the undos, and the moment it was
  left with a check of the board then. It is saved after every send and undo, when the page is
  hidden or closed, and when you move to another level, so a page the phone stopped in the
  background comes back exactly as it was, undo and all. A save from an older version of the level
  (its sculpture, its crew, its pads or the rules changed, not just its name, test bands or the
  shades of its colours: `levelPrint()` in `js/levels.js`, `RULES` in `js/logic.js`) is turned
  down with "Level changed. Restarted.", and a broken one can never stop the game: every field and
  tick is checked and bounded (`Attempt.restore()` in `js/logic.js`). This version works the
  fingerprint out differently, so a level left half-played in an earlier version starts again
  once, with the same message. The single attempt very old versions kept
  carries no fingerprint, so its level starts again with the same message.
- Unless the game was just reopened (next point), a new version loads only at a level boundary: a
  level with nothing sent or undone, the start of another level, or the ending, and only once every
  one of its files has been fetched whole; otherwise the old version plays on and it tries again
  later. The page checks as
  it loads, when it comes back into view, and when the iPhone app comes back to the front
  (`checkForUpdate()` in `js/main.js`). A reload that comes back as the old version (a stale
  cache) is tried again after a minute, never in a loop. Restarting a level just as a new version
  loads restarts it in the new version too.
- Reopened, it loads at once, even in the middle of a level: when the page has just loaded, or
  comes back after a minute or more away (hidden that long, or its frames stopped that long while
  iOS held the app), the new version loads before the first touch. The level is saved as it is
  first and comes back as it was left, or starts again when the new version changed it. While a
  level left half-played this visit lives only in memory (storage blocked or full), no reload
  happens, at a level boundary or otherwise, until that level is won or restarted (`reloadAt()`
  in `js/main.js`). A touch
  before the new version is ready means it waits for a level boundary as above
  (`reopened()` and `loadNewBuildWhenFree()` in `js/main.js`; `tools/reopen-check.mjs` proves it
  in a browser).
- `?level=7` at the end of the address opens level 7 once; the address then forgets it, so a
  reload comes back to the level being played. A number that is not a whole level from 1 to 20 is
  rounded and kept inside that range; when the browser blocks storage the game plays on and the
  address follows the level being played instead.
- Drag the sculpture sideways to turn it all the way round, up or down to tilt the camera from below
  it to almost straight above. A flick keeps turning a
  little; the sculpture stays still for a moment after you let go, then takes up its own turn
  again. While you hold it the crew aim at what you see, and a saved attempt keeps every turn, so
  it comes back to the same cubes. While you turn it fast, by a swipe or the flick after it (more
  than twice as fast as it turns on its own, `WHIRL` in `js/logic.js`), or tilt it about as fast, the crew hold their shots,
  so a cube they aim at does not spin out of sight before it pops; they fire again once it slows. A shot
  already in the air when the swipe starts still lands. The screen always shows the sculpture where the rules look
  from: turning on its own (at 3x too) it never trails the turn, and when the camera swings round
  for crew who waited (as soon as it turns again after you let go, if they waited while you held
  it) the screen glides there first and the shot leaves once it has arrived, so every cube hit
  shows on the screen as it is hit (`js/view.js`; `test/view.test.mjs`, and
  `node tools/screen-check.mjs` in a browser). The one gap left is the rules' own: while it turns
  they look from the middle of each 64th of a turn (`VIEW_STEP` in `js/logic.js`), up to 2.8
  degrees from the screen; on a sculpture built bigger, reaching more than `VIEW_REACH` (24) cells
  from its middle, half that step for each doubling of its reach (`viewStep`), so the gap spans no
  more of its smaller cubes. About one shot in 100 to 500 takes a cube that showed them only a
  sliver and the screen not at all.
- Pinch with two fingers to zoom in on the sculpture and move it about: the picture follows the
  fingers, from the whole sculpture up to where a cube shows about 45 px (1.5 to 6.5 times, by the
  sculpture), and never past the sculpture's edges. Zoomed in, a one-finger drag turns it by as much
  less, so the cubes under the finger keep up. While a pinch's fingers are down the sculpture holds
  still, and a finger left after it turns nothing; its own turn comes back the usual 0.9 s after the
  last one lifts. A round button at the bottom right of the stage ("Show the whole sculpture") eases
  back out, standing just above a hint or a message when one would sit under it; every level starts
  with the whole sculpture, and a win eases back to it before the card.
  On a computer, ctrl and the mouse wheel, or a trackpad pinch in Chrome, Edge or Firefox (Safari on a
  Mac does not pass its trackpad pinch on), zoom about the pointer, and the + and - keys zoom in and
  out, and 0 shows the whole sculpture. The zoom is the screen's alone: the crew
  aim at the whole sculpture as before (`js/view.js`, the lens; `test/view.test.mjs`).
- Errors and slow play are reported to GlitchTip, Chris's error tracker (project `crumble-crew`):
  a script error or a promise nobody caught, and "slow" when the frames stay under 20 a second for
  6 seconds, each with the build, the level and what the game held, nothing about the player, at
  most 8 a visit (`js/report.js`, loaded after the page so the first screen never waits for it;
  `node tools/report-check.mjs` checks it in a browser). It sends to GlitchTip's ingest address on
  the monitoring server, which takes events and nothing else. Every 15 minutes a Helm job there
  (`glitchtip-work`) files each new issue as a Work item in this space.
- The crew buttons work with a tap, a click, or Tab then Enter or Space.
- In a short window (a phone held sideways, a short laptop window) the sculpture sits beside the
  pads and lines.

## Change it

No build step and nothing to install. Every file is plain JavaScript the browser loads as is.

| To change | Edit |
|---|---|
| The levels: order, crew sizes, lines, pads, hidden crew, how hard | `js/levels.js`, the `LEVELS` list at the top. Every setting is explained there. After a change, pick a new deal (below). |
| The sculptures, or add your own | `js/models.js`. Each one is a short function; the top of the file says how. Each is drawn in design units and built at any size (`scale` in `js/levels.js`): round parts come out smooth, plates and stripes one unit thick are `scale` cubes thick. |
| The power-ups: which level gives which, and what each does | `power` (and `needs`, `bare`) in `js/levels.js`; `usePower()`, `canPower()` and `POWERS` in `js/logic.js`; the button is `showPower()` in `js/main.js` and `.power` in `css/game.css` |
| How fast a big sculpture is eaten | `VOLLEY_CUBES` in `js/logic.js`: a crew member fires one more shot a tick for every 1,300 cubes, so a sculpture ten times the size plays in about the same time |
| The colours | `COLORS` at the top of `js/models.js`. No two colours in one sculpture should be easy to mix up, since crew are told apart by colour alone. |
| The rules: what can be hit, what the camera sees, which cube a shot takes, when you are out of room | `js/logic.js` |
| What a win, a clean clear, a loss and the ending do, shot speed | `js/main.js` (`FIRE_GAP`, from `TICK_RATE` in `js/logic.js`, `LAND`, `NEXT_AFTER`, `win()`, `ending()`, `jam()`, `tick()`); how long a shot flies is `FLIGHT` in `js/logic.js` |
| The 4x speed-up: when, and how fast | `pace()` and `FAST` in `js/logic.js` (the game and the timed test players both ask it before every tick) |
| Your tries: what each attempt keeps, the "your tries" words, where plays are sent | `js/tries.js` (`Tries`, `summary()`, `postPlay()`); its hooks in `js/main.js` (`tries.`); `tools/tries.mjs` reads them back and compares them with the person's forecast |
| Undo, the undo count, and the attempt kept in storage | `Attempt` in `js/logic.js` (a copy of the board before each send; `save()` and `restore()`); `undo()`, `saveAttempt()`, `savedAttempt()` in `js/main.js`. Change `RULES` in `js/logic.js` when a rules change makes old saves wrong |
| Ready and covered fronts, asleep crew, the forecast marks and words, press and hold, the progress bar | `showReach()`, `forecastFor()`, `frontEvents()`, `inspect()` and `progress()` in `js/main.js` (`HOLD_MS`; `marksShown()`: levels up to `TEACH_UNTIL` always, the rest until the first hold); the forecast itself, strands and all, is `forecast()` and `fates()` in `js/logic.js`; their look in `css/game.css` |
| The line preview, the lessons, the star | `preview()`, `teach()` and `showStar()` in `js/main.js` |
| The page of every level: its tiles, their tags, More games, Restart | `renderLevels()`, `openLevels()`, `pickLevel()` and `MORE_GAMES` in `js/main.js`, the `#levels` dialog in `index.html`, `.levels` in `css/game.css` |
| When a new version loads | `checkForUpdate()`, `loadNewBuildWhenFree()` and `reloadAt()` in `js/main.js` (`FRESH` lists every file that must come through first) |
| The look of the crew, pads, top bar and short-window layout | `css/game.css` |
| Sounds | `js/audio.js` (every sound is made in code). Ordinary pops are soft and at most about 9 a second (`POP_GAP`); the bright rising notes are for a crew member finishing, a combo, a colour cleared and a win. |
| The 3D look: cubes, lights, camera framing, how a cube swells and pops, chips, puffs, the drop at a level's start | `js/render.js` (`POP`, `SWELL`, `CHIPS_A_FRAME`, `DROP`, `LANDING`) |
| The pinch's zoom: how far it goes, the pan's bounds, the fit button's ease | `js/view.js` (the lens: `ZOOM_CUBE`, `ZOOM_MOST`, `ZOOM_LEAST`, `FIT_SHOWN`, `FIT_MS`); the fingers, wheel and keys in `js/main.js`; drawn by `frame()` in `js/render.js` |
| The flat effects over everything: shots in flight, the two sparks where a ball lands, "+120", confetti, and how many of each may be alive | `js/fx.js` (`BALL`, `BALL_GAP`, `WHOLE`, `MAX_SPARKS` and the other caps at its top) |
| The cartoon moments made of page elements: the level's card, the combo and its words, the shake, numbers counting up | `js/juice.js` (`COMBO_MS`); their look is `.intro`, `.combo`, `.banner.win`, `.tile` in `css/game.css`; when each is called, `js/main.js` |
| What is reported to GlitchTip, and when play counts as slow | `js/report.js` (`SLOW_MS`, `SLOW_FOR`, `MAX_EVENTS`); the early catch in `index.html` |
| A long session: what the page holds and how long a frame takes | `node tools/soak.mjs [rounds] [level]` (`PROFILE=1` names the heaviest functions); `window.crumble.held` |
| Where crew aim (the cube of their colour nearest the front) | `aim()` and `aimDistance()` in `js/logic.js` (`setAim()` stays only so an attempt saved while a lens aimed the crew, 27nov to 1dec, plays back the same) |
| What shows first: on a slow connection the pads and crew are drawn before the 3D library (three.js, most of the download) arrives, with an outline where the sculpture will stand; a tap sends nobody and the rules wait until it is drawn | `loadStage()` and the stand-in `stage` in `js/main.js`, `.loading` in `css/game.css`, the `modulepreload` list in `index.html` |
| Turning and tilting by hand, and the screen following the rules' view | `js/view.js` (`TURN_PX`, `TILT_PX`, `FLING`, `REST`, `SWING_GLIDE`), wired in the view section of `js/main.js`; the sculpture's own turn, the camera's range and how long crew wait before the camera looks around are `TURN`, `PITCH_MIN`/`PITCH_MAX`, `SEEK`, `LOOK` and `STALL` in `js/logic.js`, and how fast a turn by hand holds the crew's shots is `WHIRL` there |

To try a change on your own computer, serve the folder and open it (the page loads modules,
so opening `index.html` straight from the disk does not work):

    npx serve .

To see the animations frame by frame at a phone's size, and how long a frame takes on the atom
(both in headless Chromium, with Playwright from the repo or from `~/code`): `node tools/film.mjs
/tmp/film` films each animation as PNGs, an MP4 and a strip of eight frames (`node tools/film.mjs
/tmp/film win jam` just those), and `node tools/frames.mjs 20` times a frame on the atom with
every pad firing, by file.

The sculptures grow with the levels: the teaching levels keep their size (364 to 959 cubes), then
from about 1,100 cubes on level 4 to 7,500 on the atom, level 20 (`scale` from 1 to 2.04), with
the crew's numbers grown to match. The cubes draw about a fifth bigger than they did at first (Chris,
December 2nd: "scale the blocks 2.5 instead of 3"): every grown sculpture's `scale` was multiplied by
5/6, never below 1. The jellyfish and hourglass grew on December 3rd (to 1.45 and 1.55, 4,506 and
4,703 cubes, reaching their bands at that size only with one pad fewer, two each) and were then
multiplied by 5/6 too (1.21 and 1.29, 2,597 and 2,833 cubes); the submarine, level 12, was grown on
December 3rd to 1.21 (2,420 cubes, five sixths of its planned 1.45), on its three pads, with its crew
mended by hand where the greedy plays stranded an orange; the pagoda, level 17, keeps its first size. The birdcage, level 11, keeps its size
but has two pads since December 3rd: on three, the player who reads the forecast won every play (its band is
44 to 60%); on two it wins 49%. At the earlier atom (2.45, 12,700 cubes) a rules tick takes 0.3 to 0.7 ms on average on a
desktop, under 3 ms for 95 ticks in 100; the slowest, up to about 6 ms on a busy machine, are the
ticks where the turning sculpture reaches a new view (one in seven). The sight checks keep each
cube's answer for the view and the cubes that hid it, and each colour's cubes in aim order for the
view, so a shot costs only the cubes it looks past (`aimList()`, `sightCaches()` in `js/logic.js`). On a big sculpture the forecasts under the
fronts are worked out every 15 changes while shots fly (`BIG_FC` in `js/main.js`), and at most one
a frame (`forecastFor()`): the other fronts keep the forecast they had for a frame or two. On the
atom one forecast takes about 15 ms on a fast computer; worked out for every front at once it made a
frame of 50 to 180 ms every few hundred milliseconds while shots flew. Measured at an iPhone's size in
Chrome on an M5 Mac (`tools/phone-speed.mjs`, 40 s of the atom with 14 sends): at full speed, frames
over 33 ms went from 7 to none; with the processor slowed four times, about a phone's speed, frames
over 50 ms went from 26 to 9. `tools/phone-profile.mjs` shows where a slow frame's time goes.

Each level is dealt from its line in `js/levels.js`; the game never searches. Test players in
`tools/players.mjs` measure a level: a *planning* player that searches for a winning order
knowing only what the screen shows (every line, through the preview, and a "?" as unknown until
it reaches the front), and a *greedy* player that sends any crew member that can shoot right
now. A level is right when the planning player wins it with a line that also wins when the
sends overlap in time (played 0, 150, 300 and 600 ms apart with the game's landing pause and the
game's own clock, the 4x speed-up included, shots still in the air, each tap at its real time,
between two ticks when that is when it falls: `playLine()` on `onClock()`),
and the greedy player wins about as often as the level's `greedy` band says. The players never use
the level's power-up, except the *power* follower (`forecastFirst` with `power`: an extra pad or a
lift when out of room, a swap when it turns a front into a tick) and, on a level built around its
power-up, the follower with undo, which uses it the same way before taking a send back (`backtrack`
with `power`); the planning player can use it too when asked (`plan` with `power`), but the level
tests ask it to win without. On those levels (`needs`) the curve is measured on the players who use
it, and the follower who never does must win inside the level's `bare` band (`curveChecks()`).
Beside it: a *hasty
greedy* player, tapping whatever is ready every 150 ms (it may win at most 10 points more than
the greedy one, and from level 2 on it must lose sometimes); a *forecast follower* that sends
whatever the forecast says finishes and strands nobody, waiting for the pads to stop
(`forecastFirst`) or tapping every 150 ms (`hastyForecast`, printed only, and measured only with
`HASTY_FOLLOWER=1 npm test`: on the big boards it takes most of an hour); and the same follower with undo,
taking back its last send when out of room and never trying a lost board twice, at most 50 undos
(`backtrack`). A level with `opening: 'park'` (level 2, the snail) must have most greedy plays park
someone in their first three sends. And a winning line, sent the moment a pad frees, must take at
most 30 seconds to fire (`firingTime()`, on the game's clock).

The curve is the forecast follower's win rate, level by level: each level's `follow` band in
`js/levels.js`, and `undos`, the most undos the follower with undo may need in its median won play.
Levels 1 to 3 teach (95 to 100%); 4 to 8 bring the first planned traps, which a player who reads
the forecast always sees coming (92 to 100%), though one who sends whatever can shoot loses from
about one play in ten on the beehive up to about one in two on the treasure chest and the globe;
9 to 13 are the middle
(the follower wins from three plays in four down to one in two, with no undo needed), 14 to 20 are
hard (from one play in two down to about one in four, three to five undos), each band a little
lower than the one before, and level 19, the lantern, is the one breather (95 to 100%) before the
atom ends the game. No level may be more than 20 points easier for the follower than the level
before it, except a level whose band sits wholly above the one before (the breather); the median
undos stay at most 3 up to level 12 and at most 6 after, and from one level to the next rise by at
most 4 and fall by at most 1 (the breather left out). The median jumps from 0 to a level's full
depth once the follower wins less than half the time, which is why one level may rise by 3 at once
(the space station, level 15, at 3; then 3, 4, 4 and 6). The hourglass, which needed about 2 undos at
its bigger size, comes before it, as level 14; with its crew written out again (December 3rd) the
follower with undo and the pad wins it without undoing.
`curveMisses()` in `tools/players.mjs` checks it all; the tests and the deal picker both use it.

Beside the curve, a *person* (`human` in `tools/players.mjs`), the test player most like someone
playing on a phone. It sees only what the screen shows: the fronts and their numbers, the crew on the
pads, and the cubes of each colour on the outside of the turning sculpture, never what is inside and
never the forecast. It guesses how many of a colour show about 15% off (a log-normal guess), so 70
against a crew member of 100 it judges right nearly always and 70 against 80 wrong about one time
in five. It sends the front whose colour looks most likely to cover what it carries; out of room it
uses the level's power-up (an extra pad, or a lift of the crew member with most left; a swap when no
front looks ready and the one behind would); out of room again, that try has failed, and it undoes
back to the send it blames, the earliest-sent of the crew stuck on the pads, and learns that send
loses from there. It remembers like a person: it gets the order of its sends right with chance 0.9
for each send since, and recalls each lesson with chance 0.8 when it is back at that board. It gives
up after ten failed tries. Each level's `tries` is the median tries it may need using the power-up
(1 up to level 8 and on the lantern, 1 to 2 for 9 to 13, 1 to 3 for 14 to 20), and on a
hard level (14 to 18 and 20) it may win at most `unaided` (0 to 15%) of its plays within the ten
tries without it, while the planning player still wins without it. `humanMisses()` checks both.

No level strands a crew member on a few hidden cubes (Work item 14nov). When a crew member is sent,
what shows of its colour is the cubes of that colour on the outside that no shot has taken, less
what the crew of that colour already on the pads hold. If that is more than three quarters of what
it carries, it must finish: once the pads stop it is not waiting on its pad. So a crew member that
is left waiting showed at most three quarters of its count, a shortfall a person counting about 15%
off sees coming; one that showed more is never stranded on the last few cubes hidden behind others.
`strandOf()` in `tools/players.mjs` judges a send, and the level tests want no strand in any
greedy play, any of a person's plays (with and without the power-up), along the planning player's
line or along the solution. `tools/traps.mjs design --tune` puts the strand count first, ahead of
every band, and mends a strand it met by moving shots between two crew members of that colour.

Since a crew member can hit its colour from any side, a colour all on the outside never makes
anyone wait; the waiting comes from colours hidden inside. So every sculpture past level 1 has
inner layers (`bands()` in `js/models.js`): under its skin, more colours by depth, a new colour
for each layer, which look the same from outside. Levels 1 to 3 are small floating sculptures that
teach: the doughnut, the snail and the cocoa mug. The snail opens on purpose with parking and
unlocking: its shell is packed with more green (the body's colour) and charcoal (the eyes'), so a
crew member of those colours pops what shows and then waits on its pad for the rest, on one of only
two pads. No deal of the snail's crew kept the no-stranding rule for a person using the swap, so its
crew are written out by hand too (`lines`, four lines of eight crew, with a `solution` and one trap),
found by a search that moves one crew member or a few cubes at a time. The mug has two pads as well; its cocoa shows only from above, three cubes deep, and seals in caramel as yellow as
its stripe.

Levels 4 to 20 are seventeen floating sculptures with cages, windows and overhangs (the beehive,
Ferris wheel, carousel, treasure chest, globe, treehouse, teapot, birdcage, submarine, jellyfish,
space station, windmill, hourglass, pagoda, airship, lantern and atom), and each is built around
planned hard moments. Its crew are written out by
hand (`lines` in `js/levels.js`), with a winning order of sends (`solution`) and its `traps`: one
to three moments along that order where sending another line, whose front crew member looks ready
because cubes of its colour show, loses, though the level is still won by the right send. The
sculptures make those moments: a colour that shows outside only on a thin part (the bird's tail,
the windmill's sails, the pagoda's bells, the submarine's portholes) fills a thick layer sealed deep
inside, so its crew pop what shows and then wait on a pad. `node tools/traps.mjs check` proves
every planned trap still loses (the tests run the same check), `node tools/traps.mjs find 14`
lists the traps along level 14's solution, and `node tools/traps.mjs search <sculpture> --measure`
deals a sculpture over and over and prints, as lines to copy in, each deal with one to three trap
moments whose winning line holds and fires within 30 seconds, with its measures. When no deal has
a trap, `node tools/traps.mjs design <sculpture> --deal=N` starts from one and moves crew between
and along the lines, keeping each change that leaves the level won and closer to a trap (the
beehive's, Ferris wheel's and carousel's lines were made this way; the carousel's were then moved
one crew member or a few cubes at a time until no send strands anyone).

After changing a dealt level's settings (levels 1 and 3), pick a deal for them, then check every level:

    node tools/pick-deals.mjs 12            # level 12: prints its new line to copy in
    node tools/pick-deals.mjs 12 --write    # ... and writes it into js/levels.js
    node tools/pick-deals.mjs --write       # every level, written into js/levels.js
    npm test

The level tests measure the levels side by side, a worker thread each, as many at once as the
machine has cores less one (`LEVEL_WORKERS=4 npm test` sets it; `test/level-measures.mjs`): the big
sculptures take many minutes each, the atom most of an hour on a busy machine.

The picker keeps a deal that passes everything above, the curve included, against the levels
next to it as they are stored; when none does, the one that misses least, and it says what it
misses. A level's neighbours can change what fits it, so after picking a level pick the ones
beside it again if `npm test` says the curve breaks there.
`node tools/pick-deals.mjs 12 --set='{"crew":[40,70],"cols":4}'` tries other settings without
editing the file, and `node tools/pick-deals.mjs 12 --list` prints every deal it finds with its
measures instead of stopping at the first, then how many it listed (it picks none). Deals with
more than 30 crew are skipped. `node tools/difficulty.mjs` prints every
level's size, crew, pads, "?" on screen, how many colours are wholly and partly hidden inside at
the start (`hid`, as wholly+partly), whether the planning player wins with a line that holds,
the greedy rate against its band, the hasty greedy, forecast follower (waiting, against `follow`,
and hasty) and undoing forecast follower rates, the follower's median undos (against `undos`) and
sends, how long the winning line fires, and at the end every place the curve breaks
(`node tools/difficulty.mjs 17` for one level).

A push to `main` runs the checks and puts the game live at the link above.

## Ideas to try

- Colours inside make crew wait; colours on the outside do not, since a crew member hits its
  colour from any side. A colour that shows a little outside and hides most of itself inside is
  the trap: it looks ready, and its crew member parks.
- Crew that are linked and must go up together, or three of a colour that merge into one big one.
- Big cubes that need several hits.
