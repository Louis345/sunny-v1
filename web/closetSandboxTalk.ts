/**
 * SANDBOX ONLY (wardrobe revamp demo). Dev-server endpoints so the owner can talk to the companion from the closet
 * sandbox without the kiosk server: the real showroom talk route writes child memory and traces, which a demo
 * must never touch. Her context is facts only (what she wears, each item, her taste, her wish, the child's coins);
 * no scripted lines and no content rules. Talk is OFF until the owner turns it on in the page, so nothing paid
 * runs by accident.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

const log = (action: string, result: string, detail = "") => console.log(` 🎮 [closet-sandbox-talk] [${action}] [${result}]${detail ? ` ${detail}` : ""}`);

/** Keys come from SUNNY_SANDBOX_ENV_FILE, this checkout's .env, or the main checkout's .env (a worktree has none). */
function loadKeys(webDir: string): string | null {
  const candidates = [process.env.SUNNY_SANDBOX_ENV_FILE, path.resolve(webDir, "../.env")];
  try {
    const common = execFileSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: webDir, encoding: "utf8" }).trim();
    candidates.push(path.resolve(common, "../.env"));
  } catch (error: unknown) {
    log("env", "git-lookup-failed", String(error));
  }
  for (const file of candidates) {
    if (!file || !existsSync(file)) continue;
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!match) continue;
      const [, key, raw] = match;
      if (process.env[key] === undefined) process.env[key] = raw.replace(/^["']|["']$/g, "");
    }
    return file;
  }
  return null;
}

type Turn = { role: "user" | "assistant"; content: string };
type TalkBody = {
  companionName: string;
  persona: string;
  facts: unknown;
  event: string;
  history?: Turn[];
  emotes: string[];
  live: boolean;
};

export function buildClosetSystemPrompt(body: Pick<TalkBody, "companionName" | "persona" | "facts" | "emotes">): string {
  return [
    `You are ${body.companionName}, the child's companion in Sunny, a learning app. ${body.persona}`.trim(),
    "You and the child are in your closet. You are standing there in 3D, wearing what the child picked for you, and you can hear the child.",
    `Facts right now (JSON):\n${JSON.stringify(body.facts, null, 2)}`,
    `Your face and body are visible to the child. Start every reply with exactly one tag that shows your reaction: ${body.emotes.map((emote) => `[${emote}]`).join(" ")}. The tag is silent; everything after it is spoken aloud in your voice.`,
  ].join("\n\n");
}

function readJson(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk: Buffer) => { raw += chunk.toString("utf8"); });
    req.on("end", () => {
      try {
        resolve(JSON.parse(raw || "{}"));
      } catch (error: unknown) {
        reject(error);
      }
    });
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

async function talk(body: TalkBody, res: ServerResponse): Promise<void> {
  const system = buildClosetSystemPrompt(body);
  const messages: Turn[] = [...(body.history ?? []).slice(-8), { role: "user", content: body.event }];
  if (!body.live) {
    log("talk", "dry", `event=${JSON.stringify(body.event).slice(0, 120)}`);
    send(res, 200, { mode: "dry", system, messages });
    return;
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    log("talk", "no-key");
    send(res, 503, { error: "ANTHROPIC_API_KEY not found (set SUNNY_SANDBOX_ENV_FILE)" });
    return;
  }
  const model = process.env.SUNNY_CLOSET_SANDBOX_MODEL ?? process.env.SUNNY_COMPANION_TALK_MODEL ?? "claude-sonnet-5";
  const started = Date.now();
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    body: JSON.stringify({ model, max_tokens: 160, system, messages }),
  });
  const json = (await response.json()) as { content?: { type: string; text?: string }[]; error?: { message?: string }; usage?: unknown };
  if (!response.ok) {
    log("talk", "failed", `status=${response.status} ${json.error?.message ?? ""}`);
    send(res, 502, { error: json.error?.message ?? `Anthropic ${response.status}` });
    return;
  }
  const raw = (json.content ?? []).filter((block) => block.type === "text").map((block) => block.text ?? "").join("").trim();
  const tag = /^\s*\[([a-z_]+)\]\s*/i.exec(raw);
  const emote = tag && body.emotes.includes(tag[1].toLowerCase()) ? tag[1].toLowerCase() : null;
  const text = raw.replace(/\[[a-z_]+\]\s*/gi, "").trim();
  log("talk", "replied", `model=${model} ms=${Date.now() - started} emote=${emote ?? "none"} usage=${JSON.stringify(json.usage ?? {})}`);
  send(res, 200, { mode: "live", text, emote, model, ms: Date.now() - started, system, messages });
}

async function speak(body: { text: string; voiceId?: string }, res: ServerResponse): Promise<void> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key || !body.voiceId) {
    log("speak", "no-voice", `key=${Boolean(key)} voice=${body.voiceId ?? "none"}`);
    send(res, 503, { error: "no ElevenLabs key or voice; the page falls back to the browser voice" });
    return;
  }
  const started = Date.now();
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(body.voiceId)}?output_format=mp3_44100_128`, {
    method: "POST",
    headers: { "content-type": "application/json", "xi-api-key": key, accept: "audio/mpeg" },
    body: JSON.stringify({ text: body.text, model_id: "eleven_flash_v2_5" }),
  });
  if (!response.ok) {
    log("speak", "failed", `status=${response.status}`);
    send(res, 502, { error: `ElevenLabs ${response.status}` });
    return;
  }
  const audio = Buffer.from(await response.arrayBuffer());
  log("speak", "ok", `ms=${Date.now() - started} bytes=${audio.length}`);
  res.statusCode = 200;
  res.setHeader("Content-Type", "audio/mpeg");
  res.end(audio);
}

export function closetSandboxTalk(webDir: string): Plugin {
  return {
    name: "closet-sandbox-talk",
    configureServer(server) {
      const envFile = loadKeys(webDir);
      log("env", envFile ? "loaded" : "none", `anthropic=${Boolean(process.env.ANTHROPIC_API_KEY)} elevenlabs=${Boolean(process.env.ELEVENLABS_API_KEY)}`);
      server.middlewares.use((req, res, next) => {
        if (req.method !== "POST" || !req.url?.startsWith("/__closet-sandbox/")) return next();
        const route = req.url.slice("/__closet-sandbox/".length);
        readJson(req)
          .then((body) => {
            if (route === "talk") return talk(body as TalkBody, res);
            if (route === "speak") return speak(body as { text: string; voiceId?: string }, res);
            send(res, 404, { error: "unknown sandbox route" });
            return undefined;
          })
          .catch((error: unknown) => {
            log(route, "error", String(error));
            send(res, 500, { error: String(error) });
          });
      });
    },
  };
}
