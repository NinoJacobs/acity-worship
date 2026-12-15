# Acity Worship

A Planning Center-inspired worship and creative team planning demo, exclusively for Acity Church. Built as a dependency-free static app with responsive desktop and mobile layouts.

## Run

```sh
npm run dev
# http://127.0.0.1:5180
npm test
npm run check
```

## Explore the demo

Use the avatar at the top right to **Switch demo user**.

- **Maya Jacobs — administrator:** create services, choose required roles, approve membership requests, manually assign people, auto-plan a draft and publish the roster.
- **Sarah Williams — member:** choose musical and production roles in My profile, set availability, then accept or decline published scheduling requests on the overview.
- **Jordan Taylor — new member:** request to join Acity, choose roles and availability, then switch to Maya to approve the request in People & teams.
- **Nathan Dube:** starts with a membership request waiting for review.

The planner uses approved members with explicitly available dates and the required skills. Each person can fill at most one role across a whole day. It maximizes the number of filled roles, then favours lower workloads and preferred roles. Kept assignments remain fixed; invalid kept assignments must be corrected before generation. Unfilled roles remain open, and publication requires a complete, conflict-free roster.

Changing availability away from Available after a roster is published declines that member’s assignment. The administrator can reopen the roster and plan a replacement. Membership requests cannot be scheduled until approved.

## Demo boundaries

**No real login is enabled.** Email and Google sign-in are visibly disabled previews, not working account flows. There is no auth backend, user database, email delivery, or synchronization across devices. Example people and addresses are fictitious. All changes live in this browser’s local storage. **Reset demo** restores the sample data. Never use this prototype for private or real church records: demo role switching is not a security boundary.

The public preview is hosted on GitHub Pages at https://ninojacobs.github.io/acity-worship/ and opens without any login. The original private Sites preview is a separate deployment. A church-wide launch needs real authentication, server-side membership/administrator authorization, shared persistence, an explicitly designated administrator, and production Google OAuth/email configuration.

No Neon project or other backend infrastructure was provisioned for this demo.

## Files and verification

- `dist/app.js`: interface and demo workflows.
- `dist/model.js`: seed data, matching algorithm, eligibility and publication rules.
- `dist/style.css`: responsive layout and visual system.
- `tests/planner.test.js`: planner and transition invariants, including maximum matching, approval, availability, conflicts, fairness, publication and persistence.
- `tests/browser-check.cjs`: full browser journey and responsive checks. Uses a separately installed Playwright module: `PLAYWRIGHT_MODULE=/absolute/path/to/playwright node tests/browser-check.cjs`.

GitHub Actions tests and publishes the tracked `dist/` directory to GitHub Pages on pushes to `main`. `.openai/hosting.json` retains the original private Site identity. No build or runtime dependencies are needed.

Inspiration: [Planning Center’s auto-scheduling workflow](https://help.planningcenter.com/en/142881-auto-schedule-your-team.html), adapted into a small Acity-only demo.
