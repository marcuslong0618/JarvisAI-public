#!/usr/bin/env bash
set -euo pipefail

# Cross-platform fetcher & patcher for Android built-in Mini-Linux assets.
# Works on both macOS and Ubuntu Linux without requiring dpkg-deb or GNU ar.
# Outputs:
#   - android/app/src/main/assets/alpine-minirootfs-aarch64.tgz.bin
#   - android/app/src/main/jniLibs/arm64-v8a/libproot.so
#   - android/app/src/main/jniLibs/arm64-v8a/libtalloc.so
#   - android/app/src/main/jniLibs/arm64-v8a/libandroid-shmem.so
#   - android/app/src/main/jniLibs/arm64-v8a/libproot-loader.so

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
ASSETS_DIR="$PROJECT_ROOT/android/app/src/main/assets"
JNI_DIR="$PROJECT_ROOT/android/app/src/main/jniLibs/arm64-v8a"
WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/jarvis-minilinux-assets.XXXXXX")"

cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

if ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 is required." >&2
  exit 1
fi
if ! command -v patchelf >/dev/null 2>&1; then
  echo "Error: patchelf is required. Install via 'brew install patchelf' (macOS) or 'sudo apt-get install -y patchelf' (Ubuntu)." >&2
  exit 1
fi

mkdir -p "$ASSETS_DIR" "$JNI_DIR"

echo "=== [1/4] Fetching & verifying Alpine 3.21 aarch64 minirootfs ==="
ASSETS_DIR="$ASSETS_DIR" WORK_DIR="$WORK_DIR" python3 - <<'PY'
import hashlib
import os
import pathlib
import re
import urllib.request

assets_dir = pathlib.Path(os.environ["ASSETS_DIR"])
work_dir = pathlib.Path(os.environ["WORK_DIR"])
base_url = "https://dl-cdn.alpinelinux.org/alpine/v3.21/releases/aarch64"

yaml_url = f"{base_url}/latest-releases.yaml"
print(f"Fetching {yaml_url}")
with urllib.request.urlopen(yaml_url, timeout=30) as resp:
    yaml_text = resp.read().decode("utf-8", errors="replace")

matches = re.findall(
    r"file:\s*(alpine-minirootfs-3\.21\.\d+-aarch64\.tar\.gz).*?sha256:\s*([0-9a-fA-F]{64})",
    yaml_text,
    flags=re.DOTALL,
)
if not matches:
    raise RuntimeError("Could not locate alpine-minirootfs-3.21.*-aarch64.tar.gz in latest-releases.yaml")

filename, expected_sha = matches[-1]
url = f"{base_url}/{filename}"
tmp_dest = work_dir / filename
final_dest = assets_dir / "alpine-minirootfs-aarch64.tgz.bin"
print(f"Downloading {url}")
urllib.request.urlretrieve(url, tmp_dest)

actual_sha = hashlib.sha256(tmp_dest.read_bytes()).hexdigest()
if actual_sha.lower() != expected_sha.lower():
    raise RuntimeError(f"Alpine SHA256 mismatch: expected {expected_sha}, got {actual_sha}")

final_dest.write_bytes(tmp_dest.read_bytes())
print(f"Verified Alpine minirootfs SHA256: {actual_sha} ({final_dest.stat().st_size} bytes)")
PY

echo "=== [2/4] Fetching, verifying & extracting Termux arm64-v8a .deb packages via Python ar+tar ==="
JNI_DIR="$JNI_DIR" WORK_DIR="$WORK_DIR" python3 - <<'PY'
import hashlib
import io
import os
import pathlib
import re
import shutil
import tarfile
import urllib.request

MIRRORS = [
    "https://packages-cf.termux.dev/apt/termux-main",
    "https://packages.termux.dev/apt/termux-main",
]

jni_dir = pathlib.Path(os.environ["JNI_DIR"])
work_dir = pathlib.Path(os.environ["WORK_DIR"])

index_text = None
active_mirror = None
for mirror in MIRRORS:
    idx_url = f"{mirror}/dists/stable/main/binary-aarch64/Packages"
    try:
        print(f"Fetching Termux Packages index from {idx_url}")
        with urllib.request.urlopen(idx_url, timeout=30) as resp:
            index_text = resp.read().decode("utf-8", errors="replace")
        active_mirror = mirror
        break
    except Exception as exc:
        print(f"Mirror failed ({mirror}): {exc}")

if not index_text or not active_mirror:
    raise RuntimeError("Failed to fetch Termux aarch64 Packages index from all mirrors")

def find_pkg(name: str):
    for block in index_text.split("\n\n"):
        if re.search(rf"^Package:\s*{re.escape(name)}\s*$", block, re.MULTILINE):
            fn = re.search(r"^Filename:\s*(.+)$", block, re.MULTILINE)
            sha = re.search(r"^SHA256:\s*([0-9a-fA-F]{64})$", block, re.MULTILINE)
            if fn and sha:
                return fn.group(1).strip(), sha.group(1).strip()
    raise RuntimeError(f"Package {name} not found in Termux Packages index")

def extract_deb_data_tar(deb_path: pathlib.Path, out_dir: pathlib.Path):
    raw = deb_path.read_bytes()
    if raw[:8] != b"!<arch>\n":
        raise RuntimeError(f"{deb_path} is not a valid Debian ar archive")
    pos = 8
    found_data = False
    while pos + 60 <= len(raw):
        header = raw[pos : pos + 60]
        pos += 60
        name = header[0:16].decode("ascii", errors="replace").strip().rstrip("/")
        size_str = header[48:58].decode("ascii", errors="replace").strip()
        size = int(size_str)
        payload = raw[pos : pos + size]
        pos += size
        if pos % 2 == 1:
            pos += 1
        if name.startswith("data.tar"):
            found_data = True
            mode = "r:*"
            if name.endswith(".xz"):
                mode = "r:xz"
            elif name.endswith(".gz"):
                mode = "r:gz"
            elif name.endswith(".bz2"):
                mode = "r:bz2"
            elif name.endswith(".tar"):
                mode = "r:"
            elif name.endswith(".zst"):
                raise RuntimeError(f"Unsupported .zst compression in {name}; install python zstandard or use xz/gz deb")
            with tarfile.open(fileobj=io.BytesIO(payload), mode=mode) as tf:
                for member in tf.getmembers():
                    if member.isfile():
                        rel = member.name.lstrip("./")
                        target = out_dir / rel
                        if ".." in pathlib.PurePosixPath(rel).parts:
                            continue
                        target.parent.mkdir(parents=True, exist_ok=True)
                        extracted = tf.extractfile(member)
                        if extracted is not None:
                            target.write_bytes(extracted.read())
            break
    if not found_data:
        raise RuntimeError(f"No data.tar.* member found in {deb_path}")

extract_root = work_dir / "extract"
for pkg_name in ("proot", "libtalloc", "libandroid-shmem"):
    rel_path, expected_sha = find_pkg(pkg_name)
    deb_url = f"{active_mirror}/{rel_path}"
    deb_file = work_dir / f"{pkg_name}.deb"
    print(f"Downloading {deb_url}")
    urllib.request.urlretrieve(deb_url, deb_file)
    actual_sha = hashlib.sha256(deb_file.read_bytes()).hexdigest()
    if actual_sha.lower() != expected_sha.lower():
        raise RuntimeError(f"{pkg_name} SHA256 mismatch: {actual_sha} != {expected_sha}")
    out_dir = extract_root / pkg_name
    out_dir.mkdir(parents=True, exist_ok=True)
    extract_deb_data_tar(deb_file, out_dir)
    print(f"Verified & extracted {pkg_name} (SHA256={actual_sha})")

def pick_file(base: pathlib.Path, pattern: str) -> pathlib.Path:
    matches = sorted(p for p in base.rglob(pattern) if p.is_file())
    if not matches:
        raise RuntimeError(f"Could not find {pattern} under {base}")
    return matches[0]

proot_bin = pick_file(extract_root / "proot", "proot")
loader_candidates = [p for p in (extract_root / "proot").rglob("loader") if p.is_file()]
if not loader_candidates:
    raise RuntimeError("Could not find proot loader binary")
loader_bin = loader_candidates[0]
talloc_so = pick_file(extract_root / "libtalloc", "libtalloc.so*")
shmem_so = pick_file(extract_root / "libandroid-shmem", "libandroid-shmem.so*")

shutil.copy2(proot_bin, jni_dir / "libproot.so")
shutil.copy2(talloc_so, jni_dir / "libtalloc.so")
shutil.copy2(shmem_so, jni_dir / "libandroid-shmem.so")
shutil.copy2(loader_bin, jni_dir / "libproot-loader.so")
PY

chmod 0755 "$JNI_DIR"/*.so

echo "=== [3/4] Patching SONAME, DT_NEEDED, and RPATH with patchelf ==="
patchelf --set-soname libtalloc.so "$JNI_DIR/libtalloc.so"
patchelf --set-soname libandroid-shmem.so "$JNI_DIR/libandroid-shmem.so"
patchelf --set-rpath '$ORIGIN' "$JNI_DIR/libandroid-shmem.so"
patchelf --replace-needed libtalloc.so.2 libtalloc.so "$JNI_DIR/libproot.so"
patchelf --set-rpath '$ORIGIN' "$JNI_DIR/libproot.so"

echo "=== [4/4] Verifying ELF aarch64 binaries ==="
for f in libproot.so libtalloc.so libandroid-shmem.so libproot-loader.so; do
  INFO=$(file "$JNI_DIR/$f")
  echo "$INFO"
  echo "$INFO" | grep -q "ELF 64-bit LSB"
  echo "$INFO" | grep -q "ARM aarch64"
done

if command -v readelf >/dev/null 2>&1; then
  readelf -d "$JNI_DIR/libproot.so" | grep -E "NEEDED|RUNPATH|RPATH" || true
fi

echo "Done: Mini-Linux assets ready in $ASSETS_DIR and $JNI_DIR"
