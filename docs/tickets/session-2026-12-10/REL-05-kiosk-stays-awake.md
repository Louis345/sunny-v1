# REL-05: The kiosk Mac stays awake while Sunny runs

**Type:** Bug · **Priority:** Highest (trigger of the test-day failure) · **Size:** S

## Summary
The kiosk Mac slept during a board build (lid closed, on battery, sleep after 1 minute). Both AI calls were cut off.
Nothing in Sunny asks macOS to stay awake.

## Steps to reproduce
1. Run Sunny on the kiosk on battery with the default sleep setting.
2. Start a board build and leave the machine idle.

## Expected
The machine does not idle-sleep while Sunny's server is running. The log says so at startup.

## Actual
The machine slept after about 1 minute idle; the build died.

## Industry practice
Apps doing long work hold a power assertion for as long as the work runs (on macOS: `caffeinate`, used by backup and
video tools). It ends automatically when the process exits.

## Fix
- When the server starts on macOS, spawn `caffeinate -i -s -w <server pid>` (prevents idle sleep; prevents system
  sleep on AC power; exits with the server). Log ` 🎮 [kiosk] [keep-awake] [on] pid=<pid>`.
- If `caffeinate` is missing or fails: log ` 🎮 [kiosk] [keep-awake] [failed]` with the reason; never block startup.
- Not on macOS (CI, tests): skip, log `[skipped]`.
- Owner action, not code: keep the kiosk plugged in; a closed lid on battery forces sleep on most Macs regardless.

## Acceptance criteria
| # | Criterion | Test |
|---|---|---|
| 1 | On macOS startup, `caffeinate` is spawned with `-i -s -w <pid>` exactly once | Unit with a fake spawner |
| 2 | Spawn failure is logged and startup continues | Unit: spawner throws, server starts |
| 3 | Not macOS: no spawn, `[skipped]` logged | Unit with platform stubbed |
| 4 | On Saori: `pmset -g assertions` shows Sunny's assertion while running | Owner/operator check after deploy |

## Done when
All 4 pass, tests first, second-agent review, owner ships.
