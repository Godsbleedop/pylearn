# Roadmap: build it yourself

Do these in order. Each task is small and has a way to tell it worked. Ask for hints before asking for code.

## 0. Run the skeleton

- Run `npm install`, then `npm run dev`, and open the local URL printed in the terminal.
- **It works if:** you see two cards (Python, Networking + security) with flat, empty progress bars and placeholder topic lists.

## 1. Learn the three pieces

- `src/worker.js` serves files and saves progress.
- `public/index.html`, `styles.css`, `app.js`, `roadmaps.js` are the website.
- `wrangler.jsonc` configures the Worker, the KV store and the passcode.
- **It works if:** you can explain what each file does in one sentence.

## 2. Lock the API with one passcode

- In `src/worker.js`, reject `GET` and `PUT` on `/api/state` unless the request carries the passcode. Keep the passcode in `vars.ACCESS_CODE` in `wrangler.jsonc` and change it from `CHANGE_ME`.
- In `public/app.js`, ask for it once, remember it in `localStorage`, and send it with each API call.
- **It works if:** a direct request without the passcode gets `401`, and the page loads with the correct passcode.

## 3. Fill in the topic lists

- Expand `public/roadmaps.js` to the full beginner paths you want. Keep ids stable and unique; saved progress uses them.
- **It works if:** both subjects have several ordered stages with short, clear topic labels.

## 4. Render topics and make the bar move

- Build the lists from `roadmaps.js`, with a checkbox or toggle per topic. Checking one updates the count and the bar width; unchecking it reverses both. Do not change the stored data yet.
- **It works if:** checking half the Python topics shows about 50% in the bar and the right count, and unchecking brings it back down.

## 5. Save and sync

- After each change, `PUT` the whole `checked` object to `/api/state`. Load it with `GET` at startup. If a save fails, show a "Not saved — retry" message.
- **It works if:** you check a topic in one browser window, open another private window (a stand-in for your phone), enter the passcode, and see the same topic checked.

## 6. Show "Up next"

- In each card, show the label of the first unchecked topic. When all are done, say "All done".
- **It works if:** checking the current first topic moves the text to the next one.

## 7. Make it feel like an app on your phone

- Add real caching to `public/sw.js` so the shell opens when the connection is weak. Keep icons flat (no gradients).
- **It works if:** Chrome's install option appears and the installed icon opens fullscreen with your check-mark icon.

## 8. Deploy

- Create a Cloudflare account, create a KV namespace, put its id in `wrangler.jsonc`, set a real `ACCESS_CODE`, then run `npm run deploy`.
- **It works if:** opening the public URL on your phone shows the site and accepts the passcode.

## 9. Final check

- Check one topic on the computer, wait a moment, and refresh on the phone. Undo it on the phone and refresh on the computer.
- **It works if:** both devices show the same state in both directions, and there is no gradient anywhere in the UI.
