import fs from "fs";
import path from "path";

// Register tsx so require() can load .ts growth modules in dev/test environments
try { require("tsx/cjs"); } catch { /* in compiled production .js files are used */ }

export interface CompanionDefinition {
  id: string;
  name: string;
  voiceId: string;
  voiceModelId?: string;
  /** A native voice for another language (language code to voice id), for a child who speaks it. */
  languageVoices?: Record<string, string>;
  /** She can stand in a face-off behind the big door: her body, voice and moves are ready for it. */
  faceOff?: boolean;
  ttsName: string;
  unlockCost: number;
  vrmPath: string;
  showInShowroom?: boolean;
  /** She can be met and called, but never becomes a child's own companion. */
  introOnly?: boolean;
  defaultFor?: string | string[];
  personalityMarkdown: string;
  getGrowthModifier: (level: number) => string;
}

const COMPANIONS_DIR = __dirname;

function discover(): CompanionDefinition[] {
  return fs
    .readdirSync(COMPANIONS_DIR, { withFileTypes: true })
    .filter(e => e.isDirectory())
    .flatMap(dir => {
      const base = path.join(COMPANIONS_DIR, dir.name);
      const configPath = path.join(base, "companion.json");
      const personalityPath = path.join(base, "personality.md");
      const growthJsPath = path.join(base, "growth.js");
      const growthTsPath = path.join(base, "growth.ts");
      if (!fs.existsSync(configPath) || !fs.existsSync(personalityPath)) return [];
      const config = JSON.parse(fs.readFileSync(configPath, "utf-8")) as Partial<CompanionDefinition>;
      const personalityMarkdown = fs.readFileSync(personalityPath, "utf-8");
      const resolvedGrowth = fs.existsSync(growthJsPath) ? growthJsPath : growthTsPath;
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const growth = require(resolvedGrowth) as {
        getGrowthModifier: (n: number) => string;
      };
      return [{
        ...config,
        id: dir.name,
        personalityMarkdown,
        getGrowthModifier: growth.getGrowthModifier,
      } as CompanionDefinition];
    });
}

/** The one list of who exists. Who a child may have as her own is a part of it, never a second list. */
const _everyone = discover();
const _choosable = _everyone.filter(c => c.introOnly !== true);

export const CompanionRegistry = {
  /** Who can be a child's own companion, by choice, swap or face-off. */
  getAll: (): CompanionDefinition[] => _choosable,
  /** Anyone she can call. The call, her voice and every game look her up here (contract 92). */
  findCallable: (id: string): CompanionDefinition | undefined => _everyone.find(c => c.id === id),
  getById: (id: string): CompanionDefinition => {
    const found = _choosable.find(c => c.id === id);
    if (!found) throw new Error(`CompanionRegistry: unknown companion "${id}"`);
    return found;
  },
};
