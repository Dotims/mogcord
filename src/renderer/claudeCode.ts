/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2026 Dotims (Mogcord)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { onceReady } from "@vencord/types/webpack";
import { ApplicationAssetUtils, FluxDispatcher, UserStore } from "@vencord/types/webpack/common";
import { IpcCommands } from "shared/IpcEvents";

import { onIpcCommand } from "./ipcCommands";

interface ClaudeCodeActivity {
    since: number;
    details: string;
    state: string;
    // Third line of the activity card, Discord shows the logo's hover text there
    lines: string;
}

const SOCKET_ID = "MogcordClaudeCode";
// Discord's "Competing in"
const TYPE_COMPETING = 5;
const GITHUB_URL = "https://github.com/Dotims";
// Vencord's Last.fm application: Discord turns an image URL into a media proxy asset for any app id
const ASSET_APP_ID = "1108588077900898414";
const LOGO_URL =
    "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b0/Claude_AI_symbol.svg/1280px-Claude_AI_symbol.svg.png";
const BUTTONS = [
    { label: "Claude Code", url: "https://claude.com/product/claude-code" },
    { label: "Mój GitHub", url: GITHUB_URL }
];

let shownKey = "null";
const assets = new Map<string, Promise<string | undefined>>();

function asset(url: string) {
    const cached: Promise<string | undefined> =
        assets.get(url) ??
        ApplicationAssetUtils.fetchAssetIds(ASSET_APP_ID, [url]).then(
            ([id]: string[]) => id,
            () => void assets.delete(url)
        );
    assets.set(url, cached);
    return cached;
}

// Same local activity Vencord's CustomRPC sets: no registered application needed, Discord shows the name
onIpcCommand(IpcCommands.CLAUDE_CODE_ACTIVITY, async (data: ClaudeCodeActivity | null) => {
    await onceReady;

    // The small image is the current Discord avatar, which may only be known once the user has loaded
    const user = UserStore.getCurrentUser();
    const avatarUrl = user?.getAvatarURL(undefined, 512, false, "png");

    const key = JSON.stringify([data, avatarUrl]);
    if (key === shownKey) return;
    shownKey = key;

    const [logo, avatar] = data ? await Promise.all([asset(LOGO_URL), avatarUrl && asset(avatarUrl)]) : [];

    FluxDispatcher.dispatch({
        type: "LOCAL_ACTIVITY_UPDATE",
        socketId: SOCKET_ID,
        activity: data && {
            application_id: "0",
            name: "Claude Code",
            type: TYPE_COMPETING,
            flags: 1,
            details: data.details,
            state: data.state,
            timestamps: { start: data.since },
            party: { size: [1, 3] },
            assets: logo
                ? {
                      large_image: logo,
                      large_text: data.lines,
                      large_url: GITHUB_URL,
                      small_image: avatar,
                      small_text: user?.globalName ?? user?.username,
                      small_url: GITHUB_URL
                  }
                : undefined,
            buttons: BUTTONS.map(button => button.label),
            metadata: { button_urls: BUTTONS.map(button => button.url) }
        }
    });
});
