#!/usr/bin/env node
/**
 * Download the official Apache-2.0 prebuilt `openai/codex` CLI binary into
 * `~/.jarvis-desktop/bin/codex` (or `codex.exe` on Windows) with SHA-256 verification.
 *
 * Avoids compiling the large Rust workspace locally (friendly to Intel Macs).
 * Usage:
 *   node desktop/scripts/fetch-codex-bin.mjs          # download latest release
 *   node desktop/scripts/fetch-codex-bin.mjs --check  # inspect target & existing binary only
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const TARGET_MAP = {
  "darwin:arm64": "aarch64-apple-darwin",
  "darwin:x64": "x86_64-apple-darwin",
  "linux:x64": "x86_64-unknown-linux-musl",
  "linux:arm64": "aarch64-unknown-linux-musl",
  "win32:x64": "x86_64-pc-windows-msvc",
};

const REPO = "openai/codex";
const homeDir = process.env.JARVIS_DESKTOP_HOME || path.join(os.homedir(), ".jarvis-desktop");
const binDir = path.join(homeDir, "bin");
const exeName = process.platform === "win32" ? "codex.exe" : "codex";
const destPath = path.join(binDir, exeName);
const key = `${process.platform}:${process.arch}`;
const targetTriple = TARGET_MAP[key];

if (!targetTriple) {
  console.error(`[fetch-codex] Unsupported platform/arch: ${key}`);
  process.exit(1);
}

if (process.argv.includes("--check")) {
  console.log(
    JSON.stringify(
      {
        platform: key,
        targetTriple,
        destPath,
        exists: fs.existsSync(destPath),
      },
      null,
      2,
    ),
  );
  process.exit(0);
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "JarvisDesktop-SidecarFetcher/3.2.2",
      Accept: "application/vnd.github+json",
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub API failed (${res.status}): ${url}`);
  }
  return res.json();
}

async function downloadFile(url, outPath) {
  if (process.platform !== "win32") {
    try {
      execFileSync("curl", ["-fSL", "--retry", "3", "--retry-delay", "2", "-o", outPath, url], {
        stdio: "inherit",
      });
      return;
    } catch {
      console.warn("[fetch-codex] curl download failed, falling back to fetch...");
    }
  }
  const res = await fetch(url, {
    headers: { "User-Agent": "JarvisDesktop-SidecarFetcher/3.2.2" },
    redirect: "follow",
  });
  if (!res.ok) {
    throw new Error(`Download failed (${res.status}): ${url}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(outPath, buf);
}

async function main() {
  const release = await fetchJson(`https://api.github.com/repos/${REPO}/releases/latest`);
  const assets = Array.isArray(release.assets) ? release.assets : [];
  const exactNames = [
    `codex-${targetTriple}.tar.gz`,
    `codex-${targetTriple}.zip`,
  ];
  const match =
    assets.find((a) => exactNames.includes(String(a.name || ""))) ||
    assets.find((a) => {
      const n = String(a.name || "");
      return (
        n.startsWith("codex-") &&
        !n.includes("app-server") &&
        !n.includes("symbols") &&
        !n.includes("package") &&
        !n.includes("responses-api-proxy") &&
        !n.includes("code-mode") &&
        !n.includes("exec-server") &&
        n.includes(targetTriple) &&
        (n.endsWith(".tar.gz") || n.endsWith(".zip"))
      );
    });
  if (!match) {
    throw new Error(`No prebuilt asset found for target ${targetTriple} in ${release.tag_name}`);
  }

  fs.mkdirSync(binDir, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-codex-"));
  const archivePath = path.join(tmpDir, match.name);

  try {
    console.log(`[fetch-codex] Downloading ${release.tag_name} -> ${match.name} ...`);
    await downloadFile(match.browser_download_url, archivePath);

    const actualSha = sha256File(archivePath);
    if (typeof match.digest === "string" && match.digest.startsWith("sha256:")) {
      const expectedSha = match.digest.slice("sha256:".length).toLowerCase();
      if (actualSha !== expectedSha) {
        throw new Error(`SHA-256 mismatch: expected ${expectedSha}, got ${actualSha}`);
      }
      console.log(`[fetch-codex] SHA-256 verified: ${actualSha}`);
    } else {
      console.log(`[fetch-codex] SHA-256 (archive): ${actualSha}`);
    }

    if (match.name.endsWith(".tar.gz")) {
      execFileSync("tar", ["-xzf", archivePath, "-C", tmpDir], { stdio: "inherit" });
    } else if (match.name.endsWith(".zip")) {
      execFileSync(
        process.platform === "win32" ? "powershell.exe" : "unzip",
        process.platform === "win32"
          ? ["-NoProfile", "-Command", `Expand-Archive -Force '${archivePath}' '${tmpDir}'`]
          : ["-o", archivePath, "-d", tmpDir],
        { stdio: "inherit" },
      );
    }

    // Locate extracted codex executable.
    const candidates = fs.readdirSync(tmpDir);
    const extracted = candidates.find(
      (f) => f === exeName || f.startsWith(`codex-${targetTriple}`),
    );
    if (!extracted) {
      throw new Error(`Extracted archive did not contain ${exeName} (found: ${candidates.join(", ")})`);
    }
    fs.copyFileSync(path.join(tmpDir, extracted), destPath);
    if (process.platform !== "win32") {
      fs.chmodSync(destPath, 0o755);
    }
    console.log(`[fetch-codex] Installed to ${destPath}`);
    console.log(`[fetch-codex] Binary SHA-256: ${sha256File(destPath)}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(`[fetch-codex] ERROR: ${err.message}`);
  process.exit(1);
});
