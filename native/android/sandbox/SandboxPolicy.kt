package com.jarvisai.app.sandbox

import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Pure validation and clamping rules for sandboxed PRoot command execution.
 */
object SandboxPolicy {

    const val DEFAULT_TIMEOUT_MS = 60_000
    const val MAX_TIMEOUT_MS = 300_000
    const val MAX_OUTPUT_BYTES = 256 * 1024
    const val MAX_COMMAND_LENGTH = 65_536
    const val MAX_REQUEST_ID_LENGTH = 128
    const val AIDL_VERSION = 2

    val CAPABILITIES: List<String> = listOf(
        "workspaces",
        "file_ops",
        "streaming_v2",
        "process_group_cancel",
        "health_lkg",
        "git_env"
    )

    val DEFAULT_PACKAGES: List<String> = listOf(
        "python3",
        "nodejs",
        "npm",
        "git",
        "curl",
        "bash"
    )

    val TUNA_REPOSITORIES: List<String> = listOf(
        "https://mirrors.tuna.tsinghua.edu.cn/alpine/v3.21/main",
        "https://mirrors.tuna.tsinghua.edu.cn/alpine/v3.21/community"
    )

    val HTTP_MIRROR_CANDIDATES: List<Pair<String, List<String>>> = listOf(
        "mirrors.aliyun.com (HTTP)" to listOf(
            "http://mirrors.aliyun.com/alpine/v3.21/main",
            "http://mirrors.aliyun.com/alpine/v3.21/community"
        ),
        "dl-cdn.alpinelinux.org (HTTP)" to listOf(
            "http://dl-cdn.alpinelinux.org/alpine/v3.21/main",
            "http://dl-cdn.alpinelinux.org/alpine/v3.21/community"
        )
    )

    private val REQUEST_ID_REGEX = Regex("^[a-zA-Z0-9._-]+$")
    private val ENV_KEY_REGEX = Regex("^[A-Za-z_][A-Za-z0-9_]*$")
    private val PACKAGE_NAME_REGEX = Regex("^[a-zA-Z0-9._+-]+$")

    private val BLOCKED_ENV_KEYS = setOf(
        "LD_PRELOAD",
        "LD_LIBRARY_PATH",
        "PROOT_LOADER",
        "PROOT_LOADER_32",
        "PROOT_TMP_DIR"
    )

    private val FORBIDDEN_HOST_PREFIXES = listOf(
        "/sdcard",
        "/storage",
        "/mnt",
        "/data/local",
        "/system",
        "/vendor",
        "/product"
    )

    fun resolveTimeoutMs(requestedMs: Int): Int {
        if (requestedMs <= 0) return DEFAULT_TIMEOUT_MS
        return minOf(requestedMs, MAX_TIMEOUT_MS)
    }

    fun validateRequestId(requestId: String?): String {
        val trimmed = requestId?.trim().orEmpty()
        if (trimmed.isEmpty()) {
            throw IllegalArgumentException("requestId must not be blank")
        }
        if (trimmed.length > MAX_REQUEST_ID_LENGTH) {
            throw IllegalArgumentException("requestId exceeds $MAX_REQUEST_ID_LENGTH characters")
        }
        if (!REQUEST_ID_REGEX.matches(trimmed)) {
            throw IllegalArgumentException("requestId contains invalid characters")
        }
        return trimmed
    }

    fun validateCommand(command: String?): String {
        if (command.isNullOrBlank()) {
            throw IllegalArgumentException("command must not be blank")
        }
        if (command.length > MAX_COMMAND_LENGTH) {
            throw IllegalArgumentException("command exceeds $MAX_COMMAND_LENGTH characters")
        }
        return command
    }

    fun resolveWorkspaceDir(workspaceBaseDir: File, requestedWorkspace: String?): File {
        val baseCanonical = workspaceBaseDir.canonicalFile
        val trimmed = requestedWorkspace?.trim().orEmpty()
        if (trimmed.isEmpty()) {
            return File(baseCanonical, "default")
        }
        if (trimmed.contains('\u0000')) {
            throw IllegalArgumentException("workspaceDir contains null byte")
        }
        val normalizedSlashes = trimmed.replace('\\', '/')
        for (prefix in FORBIDDEN_HOST_PREFIXES) {
            if (normalizedSlashes == prefix || normalizedSlashes.startsWith("$prefix/")) {
                throw IllegalArgumentException("Host path '$trimmed' is forbidden")
            }
        }
        if (normalizedSlashes.split('/').any { it == ".." }) {
            throw IllegalArgumentException("Path traversal '..' is not allowed in workspaceDir")
        }

        val candidate = if (normalizedSlashes.startsWith("/")) {
            File(normalizedSlashes).canonicalFile
        } else {
            File(baseCanonical, normalizedSlashes).canonicalFile
        }

        val basePath = baseCanonical.path
        val candidatePath = candidate.path
        val insideBase = candidatePath == basePath ||
            candidatePath.startsWith(if (basePath.endsWith(File.separator)) basePath else "$basePath${File.separator}")
        if (!insideBase) {
            throw IllegalArgumentException("workspaceDir must stay inside app sandbox: $basePath")
        }
        return candidate
    }

    fun parseEnvJson(envJson: String?): Map<String, String> {
        val trimmed = envJson?.trim().orEmpty()
        if (trimmed.isEmpty()) {
            return emptyMap()
        }
        val obj = try {
            JSONObject(trimmed)
        } catch (e: Exception) {
            throw IllegalArgumentException("Invalid envJson: ${e.message}", e)
        }
        val result = linkedMapOf<String, String>()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            if (!ENV_KEY_REGEX.matches(key)) {
                throw IllegalArgumentException("Invalid environment variable name: $key")
            }
            if (key in BLOCKED_ENV_KEYS) {
                throw IllegalArgumentException("Environment variable '$key' cannot be overridden")
            }
            val value = obj.optString(key, "")
            if (value.contains('\u0000')) {
                throw IllegalArgumentException("Environment value for '$key' contains null byte")
            }
            result[key] = value
        }
        return result
    }

    fun parsePackagesJson(packagesJson: String?): List<String> {
        val trimmed = packagesJson?.trim().orEmpty()
        if (trimmed.isEmpty()) {
            return DEFAULT_PACKAGES
        }
        val array = try {
            JSONArray(trimmed)
        } catch (e: Exception) {
            throw IllegalArgumentException("Invalid packagesJson: ${e.message}", e)
        }
        if (array.length() == 0) {
            return DEFAULT_PACKAGES
        }
        val packages = ArrayList<String>(array.length())
        for (i in 0 until array.length()) {
            val pkg = array.optString(i, "").trim()
            if (pkg.isEmpty() || !PACKAGE_NAME_REGEX.matches(pkg)) {
                throw IllegalArgumentException("Invalid Alpine package name at index $i: '$pkg'")
            }
            packages.add(pkg)
        }
        return packages
    }

    fun resolveContainerCwd(requestedCwd: String?): String {
        val raw = requestedCwd?.trim().orEmpty()
        if (raw.isEmpty() || raw == "." || raw == "/workspace") {
            return "/workspace"
        }
        if (raw.contains('\u0000')) {
            throw IllegalArgumentException("cwd contains null byte")
        }
        val normalized = raw.replace('\\', '/')
        val relative = when {
            normalized.startsWith("/workspace/") -> normalized.removePrefix("/workspace/")
            normalized.startsWith("/") -> throw IllegalArgumentException("cwd must stay within /workspace: '$raw'")
            else -> normalized
        }
        val segments = relative.split('/').filter { it.isNotEmpty() && it != "." }
        if (segments.any { it == ".." }) {
            throw IllegalArgumentException("Path traversal '..' is not allowed in cwd")
        }
        return if (segments.isEmpty()) "/workspace" else "/workspace/${segments.joinToString("/")}"
    }
}
