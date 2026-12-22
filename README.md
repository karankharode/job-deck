# Job Deck

**Stop applying manually.** Job Deck is a free Chrome extension. Each morning it deals you a few fresh job cards. It fills the application form from your details. You read every answer and press Submit yourself.

Start here: **https://karankharode.com/job-deck/**

## What it does

| Part | What happens |
|---|---|
| Fresh cards | Once a day it reads the public job feeds of the companies on your list (Greenhouse, Lever and Ashby boards). Listings whose title matches your roles and places become cards. You get a few each day, best fit first. |
| Still open? | A listing that leaves the company's feed is marked closed, so you do not spend time on it. |
| Fits and Gap | Each card compares the posting with your CV text: the skills both name, and the ones only the posting names. Plain word matching, nothing guessed. |
| Fill the form | On the apply page, press **Fill from my profile**. It types your details, picks simple dropdowns, attaches your CV, and lists what it left for you. |
| Hand to Claude | For open questions, a card can copy a full brief (your facts, the job link, hard rules) to paste into Claude in Chrome. |
| Find people | Opens a LinkedIn people search for the company and copies a short note. You choose who to write to and you send it. |
| Track | Saved, form opened, applied, closed. A nudge to follow up after a week. |

## What it will not do

- It never presses Submit, Apply or Send.
- It never ticks consent boxes and never touches a captcha.
- It never invents an answer. It types only what you saved.
- It never sends your details anywhere. There is no server and no account. Everything is stored in your browser (`chrome.storage.local`).
- It leaves questions about gender, race, disability and the like for you.
- It does not read or scrape LinkedIn, Naukri or any site you did not open a form on.

## Set it up (five minutes)

1. Download [job-deck.zip](https://github.com/karankharode/job-deck/releases/latest/download/job-deck.zip) and unzip it. Or clone this repository and use the `extension` folder.
2. Open `chrome://extensions`, turn on **Developer mode**, press **Load unpacked**, and choose the folder.
3. The setup page opens. Fill in the three parts, or press **Copy the prompt**, paste it into Claude, answer its questions and paste Claude's answer back into the Import box.
4. Press **Save and scan**. The first cards arrive in about half a minute.
5. Open the practice form from the deck and press **Fill from my profile** to see it work. Nothing on that form is sent anywhere.

Using Claude Code? Tell it: `Set up Job Deck for me. Follow CLAUDE-SETUP.md in https://github.com/karankharode/job-deck`

## How it is built

- `extension/` is the whole product: plain HTML, CSS and JavaScript. No build step, no packages, no tracking.
  - `background.js` scans the feeds and deals the cards. `lib/ats.js` reads the three feed types. `lib/match.js` filters and compares.
  - `deck.html` is the board, `setup.html` the setup page, `practice.html` a form that sends nothing.
  - `fill.js` fills forms. It runs on Greenhouse, Lever and Ashby pages, and on any other page only when you press **Fill this page** in the toolbar.
  - `data/boards.json` is the starter list of companies. `data/skills.txt` is the word list behind Fits and Gap. Edit either.
- `docs/` is the start page.
- `tools/verify-boards.mjs` pings every company in `tools/candidates.txt` and rebuilds the starter list. `tools/build.mjs` makes the zip.
- `test/e2e.mjs` loads the extension in Chromium, runs a real scan and fills real forms without submitting. It needs `playwright-core` and a Chromium build (set `JD_NODE_MODULES` and `JD_CHROMIUM`).

Permissions it asks for: `storage` and `unlimitedStorage` (your details and cards), `alarms` (the daily scan), `activeTab` and `scripting` (the toolbar buttons), and network access to the three feed hosts only.

## Honest limits

- Cards come only from companies whose boards are on Greenhouse, Lever or Ashby. Others can be added by pasting a job link, as a plain card.
- Form filling was checked on 22 Dec 2026 on live Greenhouse, Lever and Ashby forms. Forms change, and unusual fields are left for you. Always read the form.
- It is not in the Chrome Web Store yet, so Chrome shows a Developer mode notice.
- Fits and Gap is word matching against a list of about 150 skills. It is a hint, not a score of you.

## Releasing a new version

1. Bump `version` in `extension/manifest.json`.
2. `node tools/build.mjs` rebuilds `docs/job-deck.zip`.
3. Commit and push. The start page updates by itself (GitHub Pages, also served at karankharode.com/job-deck/).
4. `gh release create v<version> docs/job-deck.zip`. The download buttons point at the latest release, so GitHub counts the downloads.

## Thanks

The idea of a search you run on your own machine, where the person presses Submit, comes from [career-ops](https://github.com/career-ops-hq/career-ops) by Santiago Fernández (MIT). If you are comfortable in a terminal, it goes much further: scoring, tailored CVs, interview prep.

MIT licence. Made by Karan ([@kk4.de.ai](https://www.instagram.com/kk4.de.ai/)).
