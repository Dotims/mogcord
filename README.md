# Mogcord

Our own copy of [Vesktop](https://github.com/Vencord/Vesktop), a Discord desktop app for Linux (Electron + Vencord), with our fixes on top.

This is a separate repository, not a GitHub fork. Vesktop is GPL-3.0-or-later, so this copy is too: keep `LICENSE` and the copyright headers in the source files.

## What we changed

- **Screen share picker defaults.** Vesktop resets the picker on every open to "Prefer Smoothness" and no audio. Ours opens with "Prefer Clarity" and "Entire System" audio (`src/renderer/components/ScreenSharePicker.tsx`).
- **Virtual audio outputs stay out of the stream.** "Ignore virtual devices" is on by default, so the virtual call and notification outputs from our PipeWire setup are not pulled into a screen share with system audio (`src/main/venmic.ts`, same default shown in the picker's audio settings).
- **No upstream updates.** The built-in updater would offer Vesktop releases, and installing one would replace this build and drop our fixes. It is a no-op here (`src/main/updater.ts`). Updates come by merging upstream, see below.
- **Upstream publishing workflows removed** (AUR, winget, vencord.dev, metainfo) together with upstream's issue and PR templates.

The app still calls itself `vesktop` at runtime (executable, `~/.config/vesktop`, PipeWire `application.name`), so it reuses the existing login, settings, autostart entry, shortcuts and audio routing.

## Build

Node 22+, pnpm 11+.

```sh
pnpm install --frozen-lockfile
pnpm build                                              # dist/js
pnpm exec electron-builder --linux dir --publish never  # dist/linux-unpacked/vesktop
pnpm test                                               # lint, format check, types
```

`--linux AppImage` or `tar.gz` instead of `dir` gives a single file.

## Install on Arch

`packaging/arch` builds a pacman package from `dist/linux-unpacked`. It installs to the same paths as `vesktop-bin` (`/opt/vesktop`, `/usr/bin/vesktop`, `vesktop.desktop`), so it replaces it in place.

```sh
cd packaging/arch && makepkg -f
sudo pacman -R vesktop-bin            # if installed
sudo pacman -U mogcord-*.pkg.tar.zst
```

Back to upstream: `sudo pacman -R mogcord`, then install `vesktop-bin` from the AUR.

## Updating from upstream

`main` mirrors upstream Vesktop; our work lives on branches, `feature/our-fixes` is the default branch on GitHub.

```sh
git fetch upstream
git switch main && git merge --ff-only upstream/main
git switch feature/our-fixes && git merge main
```

The `upstream` remote has push disabled, so nothing can be sent to Vesktop by accident. On conflicts keep our side in the files listed above.
