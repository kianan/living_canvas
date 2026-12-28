# member-16 — A protected aquarium never loses a drawing   🤖

**Goal:** a full aquarium (100 drawings) deletes its oldest drawing for good whenever a new one is sent. For a protected aquarium (`lc_tanks.protected`) that must never happen. A real child's aquarium is protected and full right now.

Read `docs/code-map.md` and `docs/membership.md` first.

## Scope
**1. Server, `POST /api/drawings`, when the tank already has 100 drawings or more:**

| The tank | What happens |
|---|---|
| row exists, `protected` = false | as today: the oldest is deleted, the new one is stored |
| protected | **nothing is deleted**; the new one is stored, up to 500 drawings |
| no row in `lc_tanks` (an aquarium from before) | like protected |
| the database doesn't answer, or the answer can't be read | nothing is deleted, nothing is stored: 503 `storage_error`; the child can send again |

- With 500 drawings a protected tank answers 409 `tank_full`; nothing is deleted.
- **In doubt, never delete.** Don't use `plan()` for this question: it answers "no limits" when the database fails, and that hides the doubt. It needs its own small function that tells the three cases apart (may delete / may not / unknown).
- The database is asked only when the tank has 100 or more. Below that nothing changes and nothing gets slower.
- Counting has to work up to 500 (today it may stop at 101), also when there are other files in the folder. A drawing sent twice (same id) still gets 200 and is stored once, also at 100, above 100 and at 500.
- `GET /api/drawings` still lists the newest 60, also with more than 100 stored. Check that the storage listing gets the **newest** ones then.
- The same for the pretend server.

**2. iPad:** the answer `tank_full` shows **"This aquarium is full. Your picture is still here."** instead of "Oops, try again". The paint stays. Other errors as today.

**3. `docs/membership.md`:** safety rule 1 and the text about 100 drawings say the new rule. `CLAUDE.md` is not touched.

## Acceptance criteria
1. Unit tests for each row of the table, with 99, 100, 101, 499 and 500 drawings; in every case except the first row nothing is ever removed (spy on `removeOldest` and on the storage's `remove`).
2. Unit test: the database throws, times out, or returns something unexpected → 503, nothing removed, nothing saved.
3. Unit tests of the Supabase store: counting beyond 100, and the newest 60 of 250.
4. Unit test: the same id twice at 100, 250 and 500 → 200, stored once.
5. e2e (cloud): a protected tank with 100 drawings gets one more → 101 are stored, the first one is still there, the new one swims on the display.
6. e2e (cloud): `tank_full` → the iPad shows the sentence and the paint is still there.
7. Existing tests pass; a test may change only where it has to say that the tank is not protected.

## Out of scope
Closing an aquarium to new drawings, showing more than 60, deleting single drawings, cleanup.
