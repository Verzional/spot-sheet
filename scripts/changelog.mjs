import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHANGELOG_PATH = path.resolve("CHANGELOG.md");

const HEADER = `# Changelog

All notable changes to **SpotSheet** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
`;

const SECTION_MAP = new Map([
  ["feat", "Added"],
  ["refactor", "Changed"],
  ["perf", "Changed"],
  ["fix", "Fixed"],
  ["sec", "Security"],
  ["security", "Security"],
  ["revert", "Removed"],
]);

const SECTION_ORDER = ["Added", "Changed", "Fixed", "Removed", "Security"];
const EXCLUDED_TYPES = new Set(["docs", "ci", "test", "chore", "style", "build"]);
const COMMIT_RE = /^([a-z]+)(?:\(([^)]+)\))?(!)?:\s+(.+)$/;

function getLatestTag() {
  try {
    return execFileSync("git", ["describe", "--tags", "--abbrev=0"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function getCommits(sinceTag) {
  const range = sinceTag ? `${sinceTag}..HEAD` : "HEAD";
  try {
    const out = execFileSync(
      "git",
      ["log", range, "--no-merges", "--pretty=format:%s"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    return out
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function parseExistingReleasedSections(content) {
  const match = content.match(/^## \[(?!Unreleased\b).+/m);
  if (!match || match.index === undefined) {
    return "";
  }
  return content.slice(match.index).trimEnd();
}

function buildUnreleasedSection(commits) {
  const buckets = new Map(SECTION_ORDER.map((name) => [name, []]));

  for (const subject of commits) {
    if (/\bchangelog\b/i.test(subject)) {
      continue;
    }
    const match = subject.match(COMMIT_RE);
    if (!match) {
      continue;
    }

    const [, type, scope, breaking, description] = match;
    if (EXCLUDED_TYPES.has(type)) {
      continue;
    }

    const section = SECTION_MAP.get(type);
    if (!section) {
      continue;
    }

    const prefix = scope ? `**${scope}**: ` : "";
    const breakingTag = breaking ? "**BREAKING**: " : "";
    buckets.get(section).push(`- ${breakingTag}${prefix}${description}`);
  }

  const lines = ["## [Unreleased]"];
  for (const section of SECTION_ORDER) {
    const entries = buckets.get(section);
    if (entries.length === 0) {
      continue;
    }
    lines.push("", `### ${section}`, ...entries);
  }

  return lines.join("\n");
}

function main() {
  const existing = fs.existsSync(CHANGELOG_PATH)
    ? fs.readFileSync(CHANGELOG_PATH, "utf8")
    : "";
  const released = parseExistingReleasedSections(existing);
  const latestTag = getLatestTag();
  const commits = getCommits(latestTag);
  const unreleased = buildUnreleasedSection(commits);

  const output = released
    ? `${HEADER}\n${unreleased}\n\n${released}\n`
    : `${HEADER}\n${unreleased}\n`;

  fs.writeFileSync(CHANGELOG_PATH, output, "utf8");
  console.log(`Updated CHANGELOG.md (${commits.length} commit(s) scanned).`);
}

main();
