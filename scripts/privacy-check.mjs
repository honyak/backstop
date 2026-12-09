#!/usr/bin/env node
// Fails if the working tree or git history contains personal or machine-specific
// information. Two sources of rules:
//   1. Built-in patterns (home-directory paths, real-looking email addresses).
//   2. An optional, git-ignored `.privacy-denylist` file: one string per line.
// Commit author and committer identities are checked separately: a GitHub noreply
// address is public by design, so only the name part of such an identity is scanned.
// Matched text from the denylist is never printed, only its line number in the list.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const ALLOWED_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "example.net",
]);

// GitHub's per-account noreply form: <id>+<username>@users.noreply.github.com.
const GITHUB_NOREPLY_RE = /^\d+\+[A-Za-z0-9-]+@users\.noreply\.github\.com$/i;

const BUILT_IN = [
  { name: "home directory path", re: /\/(?:Users|home)\/[A-Za-z0-9._-]+/g },
  { name: "private temp path", re: /\/private\/tmp\/[A-Za-z0-9._-]+/g },
];

const EMAIL_RE = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)/g;

function git(args) {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

function loadDenylist() {
  if (!existsSync(".privacy-denylist")) return [];
  return readFileSync(".privacy-denylist", "utf8")
    .split("\n")
    .map((line, i) => ({ text: line.trim().toLowerCase(), line: i + 1 }))
    .filter((e) => e.text && !e.text.startsWith("#"));
}

const denylist = loadDenylist();
const findings = [];

function scan(label, text) {
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const where = `${label}:${i + 1}`;
    for (const { name, re } of BUILT_IN) {
      re.lastIndex = 0;
      if (re.test(line)) findings.push(`${where}  ${name}`);
    }
    EMAIL_RE.lastIndex = 0;
    for (const m of line.matchAll(EMAIL_RE)) {
      if (!ALLOWED_EMAIL_DOMAINS.has(m[1].toLowerCase())) {
        findings.push(`${where}  email address outside the allowed test domains`);
      }
    }
    const lower = line.toLowerCase();
    for (const entry of denylist) {
      if (lower.includes(entry.text)) {
        findings.push(`${where}  denylist entry on line ${entry.line}`);
      }
    }
  }
}

// 1. Working tree: tracked files plus untracked files that are not ignored.
const files = git(["ls-files", "-co", "--exclude-standard", "-z"]).split("\0").filter(Boolean);
for (const file of files) {
  // Every text file is read whatever its size: the saved runs are large, and a check
  // that skips large files would skip exactly the files most likely to hold a leak.
  if (!existsSync(file)) continue;
  const buf = readFileSync(file);
  if (buf.includes(0)) continue; // binary
  scan(file, buf.toString("utf8"));
  scan(`${file} (file name)`, file);
}

// 2. History: every patch and message on every ref, then every author and committer.
let hasCommits = true;
try {
  git(["rev-parse", "--verify", "-q", "HEAD"]);
} catch {
  hasCommits = false;
}
if (hasCommits) {
  scan("git history", git(["log", "--all", "-p", "--format=commit %H%n%B"]));
  const identities = new Set(
    git(["log", "--all", "--format=%an%x09%ae%n%cn%x09%ce"]).split("\n").filter(Boolean),
  );
  for (const identity of identities) {
    const [name, email = ""] = identity.split("\t");
    scan("git identity (name)", name);
    if (!GITHUB_NOREPLY_RE.test(email)) scan("git identity (email)", email);
  }
}

if (denylist.length === 0) {
  console.warn("privacy-check: no .privacy-denylist found; only built-in patterns were checked.");
}

if (findings.length > 0) {
  console.error(`privacy-check: ${findings.length} problem(s) found`);
  for (const f of [...new Set(findings)].slice(0, 200)) console.error(`  ${f}`);
  process.exit(1);
}
console.log(
  `privacy-check: clean (${files.length} files${hasCommits ? ", full git history" : ""}, ${denylist.length} denylist entries)`,
);
