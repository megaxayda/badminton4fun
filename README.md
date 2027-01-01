# Badminton4Fun

A small web app for running a singles badminton session: it tracks who plays whom on each court, suggests the next pair so everyone meets everyone, and gives players a rest between games.

It runs entirely in the browser. Data stays on the device (`localStorage`) and can be exported to and imported from JSON. It installs to a phone's home screen and works offline.

## How it works

1. Start a session: name, number of courts, and the count to play to (11, 15, 21, 30 or custom).
2. Add players by typing a name and pressing Enter.
3. Each free court shows a suggested pair. Tap **Start**, or tap bench players to choose your own.
4. When a match ends, tap the winner. The court is filled with the next pair straight away.
5. **Undo** reverses the last change. The History tab lets you swap a winner or delete a match.
6. **End session** in the Menu tab closes the session and returns to the home screen, where you can continue any past session or start a new one with the same players.

Each player gets an avatar when added. Tap it on the bench or in the Table tab to switch to another one; the choice is remembered for that name in later sessions. Each court shows a small animation for its state: a rally while playing, a bouncing shuttle while waiting to start, a sleeping shuttle when it has no players.

### Pairing rules

- An immediate rematch of the same two players is the last resort.
- Rested players go first, and pairs that have met least are preferred. A back-to-back game counts like two extra meetings, so a pairing that keeps being skipped still happens eventually.
- If the bench has fewer than two rested players, the one who has played least stays on court.
- With an empty bench and other courts still playing, one player waits for the next free opponent so courts get mixed.

The rules live in [`src/scheduler.ts`](src/scheduler.ts) and are covered by [`src/scheduler.test.ts`](src/scheduler.test.ts).

## Develop

Requires Node.js 22 or later.

```sh
npm install
npm run dev      # local dev server
npm test         # unit tests
npm run build    # type-check and build to dist/
npm run icons    # regenerate the PNG icons
```

## Deploy

Pushes to `main` are tested, built and published to GitHub Pages at https://megaxayda.github.io/badminton4fun/ by [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

`npm run build` produces a static site in `dist/` that works from any HTTPS host, at a domain root or in a sub-folder. HTTPS is needed for installing to the home screen and for offline use.

## Install on a phone

- **iPhone**: open the site in Safari, tap Share, then "Add to Home Screen".
- **Android**: open the browser menu, then "Install app" or "Add to Home screen".

## Credits

Avatars are the [Fun Emoji](https://www.figma.com/community/file/968125295144990435) set by Davis Uche, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), generated on the device with [DiceBear](https://www.dicebear.com/). No player names are sent anywhere.
