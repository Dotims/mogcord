# Mogcord

Our own copy of Vesktop (Discord desktop app, Electron + Vencord) with our fixes. Read `README.md` first: what we changed and why.

## Commands

- `pnpm install --frozen-lockfile`, then `pnpm build` (esbuild to `dist/js`)
- `pnpm exec electron-builder --linux dir --publish never` builds `dist/linux-unpacked/vesktop`
- `pnpm test` = `oxlint` + `oxfmt --check` + `tsc --noEmit`; `pnpm fmt` formats
- On Radek's PC run heavy commands through `/home/radek/Desktop/projects/jobradar-agents/_tools/heavy` (memory and CPU cap), he may be gaming

## Rules

- `main` mirrors upstream Vesktop (`upstream` remote, push disabled). Our changes go on branches; `feature/our-fixes` holds them.
- Keep the runtime identity `vesktop` (executable name, `~/.config/vesktop`, PipeWire `application.name`) unless Radek decides to rename: his autostart, dock, `vesktop --run-shortcut` keybinds and WirePlumber routing depend on it.
- Keep `LICENSE` and the GPL headers in source files.
- The updater stays a no-op: an upstream release would overwrite our build.
- Never start a test instance against his real profile: his Vesktop is running. Test on a hidden Xvfb display with `XDG_CONFIG_HOME`, `XDG_CACHE_HOME` and `XDG_RUNTIME_DIR` pointing at a scratch folder, set before `dbus-run-session`.

## State (14.12.2026)

- Based on upstream `main` 5a88ee7 (v1.7.2 + 2 fixes). Public repo github.com/Dotims/mogcord, default branch `feature/our-fixes`; `main` is the upstream mirror.
- Installed on Radek's PC since 14.12 as the pacman package `mogcord` (1.7.2-11 since 13:37) (`packaging/arch`), which replaced `vesktop-bin` 1.7.0 and `vesktop-bin-debug`. The old binary patch hook (`/etc/pacman.d/hooks/vesktop-picker-defaults.hook`) stays: it only fires for `vesktop-bin`, so it matters only after a rollback.
- Starting it from a non-session shell needs the desktop session's environment, e.g. from `/proc/$(pgrep -x xfce4-panel)/environ` loaded with `mapfile -d ''` into `env -i`, then `systemd-run --user --scope -- /usr/bin/vesktop --start-minimized`.
- Screen share with our defaults not tested yet in a real call.
- `feature/claude-code-activity` (on top of `feature/our-fixes`, pushed 14.12, not merged into it yet): permanent "Competing in Claude Code" activity (README has the details). His wishes: never disappears, timer resumes where it stopped instead of resetting, set to 47 hours on 14.12 01:46, logo click opens his GitHub, party 1 of 3, no streaming status. His profile shows the timer in hours (49:07:21 on 14.12). Discord is not logged in in claude-browser, so no own Discord application was created.
- Not yet: in-app name (windows still say Vesktop, about 44 strings).
