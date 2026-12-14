/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2026 Dotims (Mogcord)
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { open, readdir, stat } from "fs/promises";
import { homedir } from "os";
import { join } from "path";

import { app } from "electron";
import { IpcCommands } from "shared/IpcEvents";

import { sendRendererCommand } from "./ipcCommands";
import { mainWin } from "./mainWindow";
import { Settings, State } from "./settings";

const PUSH_INTERVAL = 30_000;
// The timer starts with this much on it
const HEAD_START = 47 * 60 * 60_000;
// Every Claude Code config dir on this machine links its projects folder here
const PROJECTS_DIR = join(homedir(), ".claude", "projects");
const CHUNK = 4 * 1024 * 1024;
// API list prices in USD per million tokens (14.12.2026): input, output, 5-minute cache write, 1-hour cache write, cache read
const PRICES: Record<string, [number, number, number, number, number]> = {
    fable: [8, 40, 10, 16, 0.2],
    opus: [4, 20, 5, 8, 0.2],
    sonnet: [2, 10, 2.5, 4, 0.1],
    haiku: [0.1, 0.5, 0.125, 0.2, 0.01]
};

// An agent counts as working while its transcript changed this recently
const SESSION_ACTIVE = 5 * 60_000;
const SUBAGENT_ACTIVE = 2 * 60_000;

let since: number | null = null;
let lastPush = Date.now();
let busy = false;

// Today's usage across all transcripts, read incrementally
let dayStart = startOfToday();
const offsets = new Map<string, number>();
const seenMessages = new Set<string>();
const tokensByModel = new Map<string, number>();
let costToday = 0;
let linesAdded = 0;
let linesRemoved = 0;
let agentsNow = 0;
let agentsToday = 0;

function startOfToday() {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    return day.getTime();
}

// Sessions are the main agents, subagents are the ones they start
async function listTranscripts() {
    const files: { file: string; subagent: boolean }[] = [];

    for (const project of await readdir(PROJECTS_DIR).catch(() => [] as string[])) {
        const dir = join(PROJECTS_DIR, project);

        for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
            if (entry.isFile() && entry.name.endsWith(".jsonl")) {
                files.push({ file: join(dir, entry.name), subagent: false });
            } else if (entry.isDirectory()) {
                const subagents = join(dir, entry.name, "subagents");
                for (const name of await readdir(subagents).catch(() => [] as string[])) {
                    if (name.endsWith(".jsonl")) files.push({ file: join(subagents, name), subagent: true });
                }
            }
        }
    }

    return files;
}

function countLine(line: string) {
    if (!line.includes('"usage"') && !line.includes('"structuredPatch"')) return;

    let entry: any;
    try {
        entry = JSON.parse(line);
    } catch {
        return;
    }

    if (!(Date.parse(entry.timestamp) >= dayStart)) return;
    if (entry.type === "assistant") countUsage(entry);
    else if (entry.type === "user") countEdit(entry);
}

function countUsage(entry: any) {
    const { message } = entry;
    const usage = message?.usage;
    if (!usage) return;

    // One API response is written as several lines with the same message id and usage
    const id = message.id ?? entry.uuid;
    if (seenMessages.has(id)) return;
    seenMessages.add(id);

    const tokens =
        (usage.input_tokens ?? 0) +
        (usage.output_tokens ?? 0) +
        (usage.cache_creation_input_tokens ?? 0) +
        (usage.cache_read_input_tokens ?? 0);
    const model = typeof message.model === "string" && !message.model.startsWith("<") ? message.model : "claude";
    tokensByModel.set(model, (tokensByModel.get(model) ?? 0) + tokens);
    costToday += cost(model, usage);
}

// Edit and Write results carry the diff they applied
function countEdit(entry: any) {
    const result = entry.toolUseResult;
    const patch = result?.structuredPatch;
    if (!Array.isArray(patch)) return;

    const id = entry.message?.content?.find?.((block: any) => block?.tool_use_id)?.tool_use_id ?? entry.uuid;
    if (seenMessages.has(id)) return;
    seenMessages.add(id);

    // A new file comes with its content instead of a diff
    if (result.type === "create" && !patch.length) {
        if (typeof result.content === "string" && result.content) {
            linesAdded += result.content.replace(/\n$/, "").split("\n").length;
        }
        return;
    }

    for (const hunk of patch) {
        for (const text of hunk?.lines ?? []) {
            if (text.startsWith("+")) linesAdded++;
            else if (text.startsWith("-")) linesRemoved++;
        }
    }
}

// What the same usage would cost at API prices
function cost(model: string, usage: any) {
    const family = model.match(/opus|sonnet|haiku|fable/)?.[0] ?? "opus";
    const [input, output, write5m, write1h, read] = PRICES[family];

    const writes = usage.cache_creation_input_tokens ?? 0;
    const writes1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    const dollars =
        (usage.input_tokens ?? 0) * input +
        (usage.output_tokens ?? 0) * output +
        (writes - writes1h) * write5m +
        writes1h * write1h +
        (usage.cache_read_input_tokens ?? 0) * read;

    // Fast mode bills twice the standard rate
    return (dollars / 1e6) * (usage.speed === "fast" ? 2 : 1);
}

async function readNewLines(file: string, size: number) {
    let offset = offsets.get(file) ?? 0;
    if (size < offset) offset = 0;
    if (size === offset) return;

    const handle = await open(file, "r");
    try {
        let pending = Buffer.alloc(0);
        let position = offset;

        while (position < size) {
            const length = Math.min(CHUNK, size - position);
            const { buffer, bytesRead } = await handle.read(Buffer.alloc(length), 0, length, position);
            if (!bytesRead) break;
            position += bytesRead;

            const data = Buffer.concat([pending, buffer.subarray(0, bytesRead)]);
            const end = data.lastIndexOf(10);
            if (end === -1) {
                pending = data;
                continue;
            }

            for (const line of data.toString("utf8", 0, end).split("\n")) countLine(line);
            pending = data.subarray(end + 1);
            offset = position - pending.length;
        }
    } finally {
        await handle.close();
    }

    offsets.set(file, offset);
}

async function updateUsage() {
    if (startOfToday() !== dayStart) {
        dayStart = startOfToday();
        offsets.clear();
        seenMessages.clear();
        tokensByModel.clear();
        costToday = 0;
        linesAdded = 0;
        linesRemoved = 0;
    }

    const now = Date.now();
    let working = 0;
    let started = 0;

    for (const { file, subagent } of await listTranscripts()) {
        const info = await stat(file).catch(() => null);
        if (!info || info.mtimeMs < dayStart) continue;

        if (now - info.mtimeMs < (subagent ? SUBAGENT_ACTIVE : SESSION_ACTIVE)) working++;
        if (info.birthtimeMs >= dayStart) started++;

        await readNewLines(file, info.size).catch(() => {});
    }

    agentsNow = working;
    agentsToday = started;
}

function formatAgents(count: number) {
    const last = count % 10;
    const lastTwo = count % 100;
    const word =
        count === 1 ? "agent" : last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? "agenty" : "agentów";
    return `${count} ${word}`;
}

// claude-opus-5-5 -> Opus 5.5
function modelName(id: string) {
    const match = id.match(/(opus|sonnet|haiku|fable)-(\d+)(?:-(\d{1,2}))?(?!\d)/);
    if (!match) return "Claude";

    const [, family, major, minor] = match;
    return `${family[0].toUpperCase()}${family.slice(1)} ${major}${minor ? "." + minor : ""}`;
}

function formatTokens(count: number) {
    const format = (value: number, unit: string) =>
        `${value.toLocaleString("pl-PL", { maximumFractionDigits: 1 })} ${unit}`;

    if (count >= 1e9) return format(count / 1e9, "mld");
    if (count >= 1e6) return format(count / 1e6, "mln");
    if (count >= 1e3) return format(Math.round(count / 1e3), "tys.");
    return String(count);
}

function formatDollars(amount: number) {
    const digits = amount < 10 ? 2 : 0;
    return `$${amount.toLocaleString("pl-PL", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function formatLines() {
    return `+${linesAdded.toLocaleString("pl-PL")} / −${linesRemoved.toLocaleString("pl-PL")} linii kodu dziś`;
}

function saveElapsed() {
    if (since != null) State.store.claudeCodeElapsed = Date.now() - since;
}

async function push() {
    const now = Date.now();

    if (!Settings.store.claudeCodeActivity) {
        since = null;
    } else {
        since ??= now - (State.store.claudeCodeElapsed ?? HEAD_START);
        // Time the computer slept does not count either
        const gap = now - lastPush;
        if (gap > PUSH_INTERVAL * 3) since += gap - PUSH_INTERVAL;
        saveElapsed();
    }
    lastPush = now;

    let activity: { since: number; details: string; state: string; lines: string } | null = null;
    if (since != null) {
        await updateUsage().catch(e => console.error("[Claude Code activity] usage", e));

        const total = [...tokensByModel.values()].reduce((sum, tokens) => sum + tokens, 0);
        const topModel = [...tokensByModel].sort((a, b) => b[1] - a[1])[0]?.[0];

        activity = {
            since,
            details: `Model: ${topModel ? modelName(topModel) : "Claude"} – ${formatAgents(agentsNow)} teraz`,
            state: `${formatTokens(total)} tokenów (${formatDollars(costToday)}) – ${formatAgents(agentsToday)} dziś`,
            lines: formatLines()
        };
    }

    // Sent on every push: the renderer skips repeats and catches up after a reload
    if (!mainWin || mainWin.isDestroyed()) return;
    sendRendererCommand(IpcCommands.CLAUDE_CODE_ACTIVITY, activity).catch(() => {});
}

setInterval(() => {
    if (busy) return;
    busy = true;
    push()
        .catch(e => console.error("[Claude Code activity]", e))
        .finally(() => (busy = false));
}, PUSH_INTERVAL);

app.on("before-quit", saveElapsed);
