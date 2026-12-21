# Project brief: My learning roadmap

## Problem and user

One person (you) wants to track beginner learning in two subjects without any extra features. The problem: it is easy to lose track of what you already learned, especially when switching between phone and computer.

## Domain and use case

Learning / personal progress tracking. Open the site, see where you left off, check off the topic you finished, and undo a check if you clicked too early. Progress is saved automatically and appears on your other device.

## Platform

A website that works on a computer and can be added to an Android phone's home screen like an app. No app store and no publishing.

## Tech stack and why

- **HTML, CSS and plain JavaScript** — no framework or build step to learn; the files are readable and easy to change.
- **Cloudflare Worker** — serves the website and the small save API from one place, on the free plan.
- **Workers KV** — one small JSON object holds all checked topics, so phone and computer read the same progress.
- **PWA manifest + icons + service worker** — lets the phone install the site to the home screen.
- **Flat CSS only** — solid colours, no gradients.

## Features

**Build first**

1. Two roadmaps: Python, and Networking + security basics, with topics grouped into stages.
2. Check and uncheck a topic with one tap.
3. Solid-colour progress bar per roadmap, with a "7 of 24 done" count.
4. Progress saved on a small backend and shared between devices.
5. "Up next" line showing the first unchecked topic.
6. One shared passcode, entered once per device. Not an account: no sign-up, no email, no user list.
7. Home-screen install support (manifest, icons, service worker).

**Later**

- Real offline reading and editing with conflict handling. First version shows a clear "not saved, retry" message.
- Editing the topic lists from inside the site. First version: edit `public/roadmaps.js` and redeploy.
- Exporting progress to a file as a backup.

**Dropped**

- Accounts, multiple users, sharing, streaks, reminders, notes, badges, themes, animations, publishing to any store.

## Design rules

- No gradients anywhere. Solid fills only.
- One clean layout, large tap targets (at least 44px), readable text.
- Nothing on screen that is not one of the Build first features.

## Risks and feasibility

**Verdict: Buildable.** The hardest part is sync: a failed save must not silently lose progress, and two devices saving at the same time can overwrite each other. First version handles this with a clear retry message; simultaneous edits are rare for one user and accepted for now.

- Cloudflare's free plan still includes Workers KV and D1 as of December 2026; this app uses a tiny fraction of the free limits. Verified from Cloudflare pricing and limits pages.
- The site is on the public internet. The passcode is the only protection, so do not reuse a password you use elsewhere.
- While the backend is open (before task 2), do not deploy it. Local dev is fine.
- Assumption: single shared passcode. If you want no passcode at all, remove the check in task 2 and keep the URL private.
