#!/usr/bin/env bash
set -euo pipefail

# Idempotent fetcher & SHA256 verifier for JarvisAI iOS Native Sandbox Phase 2.
# Downloads only permissive / GPLv2-with-linking-exception XCFrameworks with dual
# architecture slices (ios-arm64 + ios-arm64_x86_64-simulator):
#   - Python.xcframework + python-stdlib (beeware/Python-Apple-support 3.12-b15, PSF-2.0)
#   - Clibgit2.xcframework (shervinazadi/Clibgit2 v1.9.7-1, GPL-2.0 with linking exception)
#   - ios_system.xcframework (holzschu/ios_system v3.0.6, BSD-3-Clause)
#
# Output directory (gitignored): native/ios/vendor/

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
VENDOR_DIR="$PROJECT_ROOT/native/ios/vendor"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/jarvis-ios-sandbox.XXXXXX")"

cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

if ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 is required." >&2
  exit 1
fi

mkdir -p "$VENDOR_DIR"

VENDOR_DIR="$VENDOR_DIR" WORK_DIR="$WORK_DIR" python3 - <<'PY'
import hashlib
import json
import os
import pathlib
import plistlib
import shutil
import tarfile
import urllib.request
import zipfile

vendor_dir = pathlib.Path(os.environ["VENDOR_DIR"])
work_dir = pathlib.Path(os.environ["WORK_DIR"])
manifest_path = vendor_dir / ".verified-manifest.json"

ARTIFACTS = [
    {
        "id": "python-3.12-b15",
        "kind": "targz_python",
        "url": "https://github.com/beeware/Python-Apple-support/releases/download/3.12-b15/Python-3.12-iOS-support.b15.tar.gz",
        "sha256": "d501a2c298ad6b9f03b7352a98571b0cb3a54945f89cb49a3be00d1b891c36a8",
        "outputs": ["Python.xcframework", "python-stdlib"],
    },
    {
        "id": "clibgit2-v1.9.7-1",
        "kind": "zip_xcframework",
        "url": "https://github.com/shervinazadi/Clibgit2/releases/download/v1.9.7-1/Clibgit2.xcframework.zip",
        "sha256": "f9ad363936259c8025e6f81dfa13f220f18e6f66d0e8e93145a653dfc7ac1e57",
        "xcframework": "Clibgit2.xcframework",
        "outputs": ["Clibgit2.xcframework"],
    },
    {
        "id": "ios_system-v3.0.6",
        "kind": "zip_xcframework",
        "url": "https://github.com/holzschu/ios_system/releases/download/v3.0.6/ios_system.xcframework.zip",
        "sha256": "c9c6dc4cde45cc271ccc8bd0553ce4d3149eced1f0ee3d9e0ce01885d93526e6",
        "xcframework": "ios_system.xcframework",
        "outputs": ["ios_system.xcframework"],
    },
]

def sha256_file(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def verify_dual_arch_slices(xcfw_dir: pathlib.Path):
    info_plist = xcfw_dir / "Info.plist"
    if not info_plist.is_file():
        raise RuntimeError(f"Missing Info.plist in {xcfw_dir}")
    pl = plistlib.loads(info_plist.read_bytes())
    libs = pl.get("AvailableLibraries", [])
    has_device = any(
        l.get("SupportedPlatform") == "ios"
        and l.get("SupportedPlatformVariant") is None
        and "arm64" in (l.get("SupportedArchitectures") or [])
        for l in libs
    )
    has_sim = any(
        l.get("SupportedPlatform") == "ios"
        and l.get("SupportedPlatformVariant") == "simulator"
        and "arm64" in (l.get("SupportedArchitectures") or [])
        for l in libs
    )
    if not (has_device and has_sim):
        raise RuntimeError(f"{xcfw_dir.name} is missing ios-arm64 or ios-arm64 simulator slice: {libs}")
    print(f"  Verified slices for {xcfw_dir.name}: ios-arm64 + ios-arm64-simulator")

def download_and_verify(item: dict) -> pathlib.Path:
    dest = work_dir / f"{item['id']}.archive"
    print(f"Downloading {item['url']} ...")
    req = urllib.request.Request(item["url"], headers={"User-Agent": "JarvisAI-Fetch/3.2"})
    with urllib.request.urlopen(req, timeout=180) as resp, dest.open("wb") as out:
        shutil.copyfileobj(resp, out)
    actual = sha256_file(dest)
    if actual.lower() != item["sha256"].lower():
        raise RuntimeError(f"SHA256 mismatch for {item['id']}: expected {item['sha256']}, got {actual}")
    print(f"  Verified SHA256: {actual} ({dest.stat().st_size} bytes)")
    return dest

def safe_extract_zip(zip_path: pathlib.Path, out_dir: pathlib.Path):
    with zipfile.ZipFile(zip_path) as zf:
        for info in zf.infolist():
            name = info.filename
            if name.startswith("__MACOSX/") or name == "__MACOSX":
                continue
            target = (out_dir / name).resolve()
            if not str(target).startswith(str(out_dir.resolve())):
                raise RuntimeError(f"Unsafe zip member path: {name}")
            if info.is_dir():
                target.mkdir(parents=True, exist_ok=True)
                continue
            # Preserve symlinks stored in zip
            unix_mode = (info.external_attr >> 16) & 0o170000
            if unix_mode == 0o120000:
                link_target = zf.read(info).decode("utf-8")
                target.parent.mkdir(parents=True, exist_ok=True)
                if target.exists() or target.is_symlink():
                    target.unlink()
                os.symlink(link_target, target)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with zf.open(info) as src, target.open("wb") as dst:
                    shutil.copyfileobj(src, dst)
                mode = (info.external_attr >> 16) & 0o777
                if mode:
                    target.chmod(mode)

existing_manifest = {}
if manifest_path.is_file():
    try:
        existing_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception:
        existing_manifest = {}

updated_manifest = dict(existing_manifest)

for item in ARTIFACTS:
    item_id = item["id"]
    outputs_ok = all((vendor_dir / out).exists() for out in item["outputs"])
    if outputs_ok and existing_manifest.get(item_id) == item["sha256"]:
        print(f"[skip] {item_id} already verified in {vendor_dir}")
        for out in item["outputs"]:
            if out.endswith(".xcframework"):
                verify_dual_arch_slices(vendor_dir / out)
        continue

    archive = download_and_verify(item)
    ext_dir = work_dir / f"extract_{item_id}"
    ext_dir.mkdir(parents=True, exist_ok=True)

    if item["kind"] == "targz_python":
        print("  Extracting Python.xcframework and python-stdlib ...")
        with tarfile.open(archive, mode="r:gz") as tf:
            tf.extractall(ext_dir)
        py_xcfw = ext_dir / "Python.xcframework"
        if not py_xcfw.is_dir():
            raise RuntimeError("Python.xcframework not found in BeeWare archive")
        verify_dual_arch_slices(py_xcfw)

        target_xcfw = vendor_dir / "Python.xcframework"
        if target_xcfw.exists():
            shutil.rmtree(target_xcfw)
        shutil.copytree(py_xcfw, target_xcfw, symlinks=True)

        # Build clean standalone python-stdlib bundle directory containing lib/python3.12
        stdlib_src = py_xcfw / "lib" / "python3.12"
        if not stdlib_src.is_dir():
            raise RuntimeError("Python.xcframework/lib/python3.12 not found")
        target_stdlib = vendor_dir / "python-stdlib"
        if target_stdlib.exists():
            shutil.rmtree(target_stdlib)
        dest_py_lib = target_stdlib / "lib" / "python3.12"
        dest_py_lib.parent.mkdir(parents=True, exist_ok=True)
        shutil.copytree(stdlib_src, dest_py_lib, symlinks=True)

        # Strip unused large test suites / __pycache__ from bundled stdlib to keep app slim
        for sub in ("test", "idlelib", "tkinter", "turtledemo", "ensurepip"):
            p = dest_py_lib / sub
            if p.exists():
                shutil.rmtree(p)
        for cache_dir in list(dest_py_lib.rglob("__pycache__")):
            if cache_dir.is_dir():
                shutil.rmtree(cache_dir)

        print(f"  Staged Python.xcframework & slim python-stdlib ({sum(1 for _ in dest_py_lib.rglob('*.py'))} .py files)")
    elif item["kind"] == "zip_xcframework":
        print(f"  Extracting {item['xcframework']} ...")
        safe_extract_zip(archive, ext_dir)
        matches = list(ext_dir.rglob(item["xcframework"]))
        if not matches:
            raise RuntimeError(f"{item['xcframework']} not found inside zip")
        src_xcfw = matches[0]
        verify_dual_arch_slices(src_xcfw)
        target_xcfw = vendor_dir / item["xcframework"]
        if target_xcfw.exists():
            shutil.rmtree(target_xcfw)
        shutil.copytree(src_xcfw, target_xcfw, symlinks=True)
    else:
        raise RuntimeError(f"Unknown artifact kind: {item['kind']}")

    updated_manifest[item_id] = item["sha256"]

manifest_path.write_text(json.dumps(updated_manifest, indent=2) + "\n", encoding="utf-8")
print("Done: All iOS Phase 2 sandbox XCFrameworks & python-stdlib are ready.")
PY
