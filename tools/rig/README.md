# Laptop rigs

Two laptops take Corso's visual checks so they do not wait in line for the desktop's one browser. A rig runs the
same jobs file as `tools/perf/live-bench.mjs`, on this worktree's production build, in the laptop's own Chromium,
and brings the frames, the captures, the console and the results back into the worktree.

**For:** frames, clips, page captures, "does it load, does it look right, what does the console say".
**Not for:** frame rates, frame times, load times, GPU timings. The laptops are much slower than the desktop and run
headless. Every result carries `"laptop": "visual only, not a performance number"`. Performance stays on the desktop
(`live-bench`).

## Sending a job

```
node tools/rig/rig-bench.mjs <dell|xps|any> "<query>" <jobs.json> <out.json>
```

The arguments are the same as live-bench's, with the laptop's name in front. `any` takes whichever laptop is free
first, the XPS before the Dell.

- **Run it from the worktree whose code you want to see.** The script builds the checkout you are standing in, not
  the one the script lives in. Until your branch has `tools/rig`, call main's copy from your worktree:
  `node ../milano-drive/tools/rig/rig-bench.mjs xps "" tools/perf/jobs-opening.json review/rig.json`.
- **query:** as for live-bench, without the `?`. `""` is the plain address. Unless the query names `lite`, `lite=0` is
  added (see "The desktop look").
- **jobs.json:** live-bench's format, unchanged:
  - `name`
  - `expr`, with `timeoutS`
  - `file` (`.jpg` or `.png`: the window as shown)
  - `shotAtS` (a picture that many seconds after ready)
  - `clip: { seconds, dir }` (screencast frames plus `frames.json`)
  - `heap` with `top`

  Paths are relative to the worktree and may not contain `..`. `tools/rig/jobs-proof.json` is a small example: the
  overview camera and two frames.
- **What comes back:**
  - Frames and clips land at the paths the jobs name.
  - Page captures (`__milano.capture` / `shot`, which post to `/__capture/`) land in `review/`, or in
    `CORSO_CAPTURE_DIR`.
  - `out.json` has live-bench's shape (`query`, `jobs`, `loadS`, `page`, `marks`, ...) plus the laptop's own account:
    - `console` (every message, with its time and place), `consoleCounts`, `pageErrors` (uncaught), `httpErrors`,
      `requestsFailed`
    - `gpu`, `rafHz`, `browser`
    - `proof` (the token and the hash of the served `index.html`)
    - `pinned`, `desktopLook`, and per job its `tier`
    - `timing` (build, lock wait, ship, sitting, pull)
- **How long:**
  - The first sitting of a laptop sends the whole build, about 240 MB.
  - After that, only files whose content changed go. A code change is a few MB.
  - A sitting with no wait takes a few minutes, mostly page load.
  - A sitting may wait a long time for its turn: start it in the background and read `out.json` when it ends.

`node tools/rig/rig-bench.mjs status` shows, for each laptop: whether it answers, who holds its lock, its free memory,
mains or battery, and whether Corso is stopped there.

## What a sitting does

1. **Build.** It builds the worktree with its own `vite.config.ts` into `review/.rig-build-<pid>` (on the worktree's
   drive, never C:). `public/` is not copied; it is sent from the worktree as it is.
2. **Hash.** It hashes every file (SHA-256). Public files' hashes are kept in `review/.rig-hash-cache.json` while
   their size and time stay the same.
3. **Lock.** It takes the laptop's lock, waiting its turn.
4. **Ship.** It sends, as one tar stream, the runner (`rig-run.mjs`), the sitting's settings and the files the laptop
   does not hold yet.
5. **Run.** It makes one SSH call, in which `rig-run.mjs`:
   - checks each new file against its hash, moves it into the store, and lays the build out as hard links in
     `corso-rig\<worktree>-<build hash>\`;
   - serves it on 127.0.0.1, with the dev server's `/__capture/` endpoint and a token only this sitting knows;
   - opens Chromium at 1891x884, 1x, headless;
   - loads the page, waits for `body.ready`, and proves it is this build: the page fetches the token, and its
     `index.html` hashes to the one built;
   - runs the jobs exactly as live-bench does, through the DevTools protocol.
6. **Pull.** It brings the results back and gives the lock back.

On the laptop, everything Corso writes is under `%USERPROFILE%\corso-rig`:

- `.store`: files by hash
- one folder per build; the six newest are kept, and the store keeps only what they use
- `.runs`, `.incoming`, `.bin`

## The desktop look

The Dell's Iris Xe would pick the lite tier by itself, and on any laptop the frame governor would lower the
resolution and the reach. The frames should show what the owner sees on his desktop, so:

- the address gets `lite=0` (the desktop tier);
- once the page is ready, the stage is pinned at full detail and full resolution the way the app's own stills pin it
  (`capture()`), which also holds the governor;
- every job records the tier it ended on. A job that ends on the lite tier is flagged as not the desktop look.

`CORSO_RIG_PIN=0` leaves the stage to adapt (still visual only; the frame cap stays).

The GPUs:

- The Dell draws on its Iris Xe.
- The XPS draws on its GTX 1050 Ti, through Chromium's `--force_high_performance_gpu`. `CORSO_RIG_GPU=default`
  gives the UHD 630 Windows picks.
- A sitting stops if WebGL2 is software-rendered.

## Locks

- **The laptop's lock** is the one the other project's rig jobs take (`rig.lock` in its rig folder: a `mkdir`, an
  `owner.txt`, an `rmdir`). A busy lock is waited for, tried every 15 to 20 s with one plain `mkdir`, for as long as it
  takes. A sitting is never cancelled, skipped or swapped for a smaller one because a laptop is busy.
- **Corso's own waiters** on this PC queue first come, first served for each laptop: each holds a ticket in
  `.rig-queue/<laptop>` of the main checkout (kept out of git), and only the oldest one tries the lock. A ticket
  untouched for 3 minutes belongs to a waiter that is gone and is dropped. An `any` sitting holds a ticket for both.
  For 3 minutes after a Corso sitting gives a laptop back, no Corso sitting tries it, so the other project's jobs get
  their turn.
- **A Corso lock left behind** by a sitting that died is given back by the next Corso waiter on this PC, once that
  sitting's process is gone and no runner is alive on the laptop. To do it by hand:
  `node tools/rig/rig-bench.mjs unlock <dell|xps>`. A lock that is not Corso's is never touched.
- **The desktop:** a rig sitting takes no desktop browser lock, because the desktop only builds. The build is refused
  while `bf6.exe` runs and waits for 3 GB of commit headroom. The run itself is set below normal priority.

## Rules

- **Nothing on the laptops changes** except Corso's own folder: no settings, GPU preferences, power plans or services.
- **Frames are capped.**
  - At the start, the browser's frame rate is measured in a blank page. Over 66 Hz, the sitting stops.
  - Every frame the app draws waits until 15 ms after the last one, so stepped helpers (`bench` without `live`,
    `trial`, `ab`, `abDrive`) cannot drive the GPU past 60 frames a second.
- **GPU timeouts.**
  - Before and after every job, the sitting reads the watchdog's report folders (LiveKernelEvent 141) and the System
    log (events 141 and 4101). At the start and the end it also reads the dump names in those reports.
  - Windows files old reports again every few hours, so only a report, dump or record not seen at the start counts as
    new.
  - A new one stops the sitting and leaves `corso-rig\.stopped` on that laptop. No Corso sitting starts there again
    until someone has looked and run `node tools/rig/rig-bench.mjs clear-stop <dell|xps>`.
- **No incomplete textures.** No job may leave textures incomplete on the Intel GPUs (no arms with mipmaps off).
- **If a laptop does not answer**, the sitting stops and says so. The XPS sometimes sleeps: tell the owner, and never
  touch its power settings. Its network name is tried with the same pinned key before giving up. With `any`, the
  other laptop is used.
- **Memory floor** (free commit): the Dell 3 GB, the XPS 4 GB. Below it, the sitting waits.

## Settings

The laptops' addresses, user names and keys are not in this repository. `.rig.json` in the main checkout is kept out
of git through `.git/info/exclude`. It names the rig helper script that knows them (`rig_host` and `rig_opts` for
`RIG=dell|xps`, the pinned host keys with them), and per laptop its network name, expected GPU and memory floor:

```json
{
  "rigSh": "<path to the rig helper script>",
  "rigs": {
    "dell": { "name": "<network name>", "minFreeGB": 3, "gpu": "Iris" },
    "xps": { "name": "<network name>", "minFreeGB": 4, "gpu": "NVIDIA" }
  }
}
```

`CORSO_RIG_CONFIG` names another file. Other environment variables:

- `CORSO_RIG_READY_S`: how long to wait for ready; the default is 300.
- `CORSO_RIG_BUILD_DIR`: where to build; the default is the worktree's `review/`.
