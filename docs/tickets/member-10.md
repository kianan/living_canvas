# member-10 — Switch the limits on, and try it   🧑

Read `docs/membership.md` first: design, safety rules and rules for every ticket.

Everything before this is live, but nobody notices any limits.

1. Run `supabase/membership-2-protect.sql` **again**: it protects tanks that were made since. Run `check-tank.sql` for your child's aquarium: `protected` = `true`.
2. Take a screenshot of the aquarium.
3. Supabase → Table Editor → `lc_config` → `limits_on` → `true`.
4. Refresh your child's aquarium: **everything must still be there.** If not, set `limits_on` back to `false` and refresh: nothing has been deleted.
5. In a private window: a new aquarium. Six animals from the iPad → five stay. The iPad shows 10 types.
6. Sign in there → ten fit, 15 types after a refresh of the iPad.
7. `lc_members` → your row → `plan` → `premium` → choose a number in the settings.
8. Google Auth Platform → *Audience* → **Publish app** (needs the privacy page from member-09).

## Questions while trying
- Is 5 too few for two children and a visitor?
- Do the children miss an animal they colored before?
- Does a grown-up find "Sign in" without help?

## Way back at any time
`limits_on` → `false`. Every aquarium is as it is today.
