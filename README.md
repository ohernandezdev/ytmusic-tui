# qa-assets

ytm's images and QA artifacts, kept off `main` so `npx skills add ohernandezdev/ytmusic-tui`
(a shallow clone of the default branch) downloads only the code, the skill and the tests.

Same paths as they had on `main`:

- `docs/media/`: the README's GIFs and screenshots, and the launch article's images.
- `docs/screens/`: the demo-library screenshots (`npm run shots`, `npm run shots:ghostty`).
- `docs/fidelity/`: the reference | ytm sheets behind `docs/FIDELITY.md` (`scripts/fidelity-doc.ts`).
- `docs/qa-round/<round>/`: the screenshots behind the QA round reports in `docs/qa-round/*.md`.

`main` links here with `https://raw.githubusercontent.com/ohernandezdev/ytmusic-tui/qa-assets/<path>`
(absolute, so the README's images also render on npmjs.com). To add or replace one: check out
this branch, put the file at its path, commit, push (no force).
