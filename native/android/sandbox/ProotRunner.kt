package com.jarvisai.app.sandbox

import android.content.Context
import android.os.Build
import android.system.Os
import org.apache.commons.compress.archivers.tar.TarArchiveEntry
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.gzip.GzipCompressorInputStream
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.nio.charset.StandardCharsets
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Manages Alpine Mini-Linux rootfs extraction, isolated workspaces, runtime health/LKG,
 * and sandboxed PRoot execution.
 *
 * W^X / Android 10+ compliance:
 * All native executables (`libproot.so`, `libtalloc.so`, `libproot-loader.so`) are packaged in
 * `jniLibs/arm64-v8a/` with `android:extractNativeLibs="true"` and invoked exclusively from
 * `context.applicationInfo.nativeLibraryDir`.
 */
class ProotRunner(private val context: Context) {

    private val nativeLibDir = File(context.applicationInfo.nativeLibraryDir)
    private val rootfsDir = File(context.filesDir, "rootfs")
    private val workspacesRoot = File(context.filesDir, "workspaces")
    private val prootTmpDir = File(context.cacheDir, "proot-tmp")
    private val bootstrappedMarker = File(rootfsDir, ".jarvis_rootfs_ready")

    val workspaceManager = WorkspaceManager(context.filesDir)
    val workspaceFileService = WorkspaceFileService()
    val healthManager = RuntimeHealthManager(
        filesDir = context.filesDir,
        pluginVersion = resolveHostAppVersion(context),
        abiProvider = { getCurrentAbi() }
    )

    private val activeProcesses = ConcurrentHashMap<String, ProcessHandle>()
    private val bootstrapLock = Any()

    @Volatile
    private var cachedToolsSnapshot: Map<String, String> = emptyMap()

    private data class ProcessHandle(
        val process: Process,
        val workspaceId: String?,
        val cancelled: AtomicBoolean = AtomicBoolean(false)
    )

    init {
        if (isRootfsReady() && !healthManager.isSafeMode()) {
            healthManager.recordBootStart()
        }
    }


    private fun resolveHostAppVersion(ctx: Context): String {
        return try {
            ctx.packageManager.getPackageInfo(ctx.packageName, 0).versionName ?: "3.2.0"
        } catch (_: Exception) {
            "3.2.0"
        }
    }

    fun getCurrentAbi(): String {
        return Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown"
    }

    fun areNativeBinariesReady(): Boolean {
        return prootBinary().isFile && tallocLibrary().isFile && prootLoaderBinary().isFile
    }

    fun isRootfsInitialized(): Boolean {
        return bootstrappedMarker.isFile && File(rootfsDir, "etc/alpine-release").isFile
    }

    fun isRootfsReady(): Boolean = isRootfsInitialized()

    fun isWorkspaceBusy(workspaceId: String): Boolean {
        return activeProcesses.values.any { it.workspaceId == workspaceId }
    }

    fun getPluginInfoJson(): String {
        val rootfsReady = isRootfsReady()
        val nativeReady = areNativeBinariesReady()
        var pythonVer = ""
        var nodeVer = ""
        var gitVer = ""

        if (rootfsReady && nativeReady && !healthManager.isSafeMode()) {
            val tools = probeToolsSnapshot()
            pythonVer = tools["python3"].orEmpty()
            nodeVer = tools["node"].orEmpty()
            gitVer = tools["git"].orEmpty()
            healthManager.evaluateStability(tools)
        } else {
            val lkgTools = healthManager.getLastKnownGood()?.tools
            pythonVer = lkgTools?.get("python3").orEmpty()
            nodeVer = lkgTools?.get("node").orEmpty()
            gitVer = lkgTools?.get("git").orEmpty()
        }

        return JSONObject().apply {
            // v0.1.0 frozen fields
            put("version", resolveHostAppVersion(context))
            put("abi", getCurrentAbi())
            put("nativeBinariesReady", nativeReady)
            put("rootfsReady", rootfsReady)
            put("python3", pythonVer)
            put("node", nodeVer)
            put("git", gitVer)
            // v0.2.0 extended fields
            put("aidlVersion", SandboxPolicy.AIDL_VERSION)
            put("capabilities", JSONArray(SandboxPolicy.CAPABILITIES))
            put("activeWorkspaceId", workspaceManager.getActiveWorkspaceId())
            put("health", healthManager.toStatusJson())
        }.toString()
    }

    fun manageWorkspaces(actionJson: String): String {
        return workspaceManager.handleActionJson(actionJson) { wsId ->
            isWorkspaceBusy(wsId)
        }
    }

    fun workspaceFileOp(opJson: String): String {
        return workspaceFileService.handleOpJson(opJson, workspaceManager)
    }

    fun manageRuntimeHealth(actionJson: String): String {
        return healthManager.handleActionJson(
            actionJson = actionJson,
            toolsProvider = {
                if (isRootfsReady() && areNativeBinariesReady() && !healthManager.isSafeMode()) {
                    probeToolsSnapshot()
                } else {
                    cachedToolsSnapshot
                }
            },
            rebuildFn = { rebuildRootfsOnly() }
        )
    }

    fun bootstrapRuntime(
        packagesJson: String?,
        onLog: (stream: String, chunk: String) -> Unit,
        onComplete: (exitCode: Int, errorMessage: String?) -> Unit
    ) {
        synchronized(bootstrapLock) {
            try {
                ensureNativeBinariesPresent()
                val requestedPackages = SandboxPolicy.parsePackagesJson(packagesJson)
                val installPackages = (listOf("ca-certificates") + requestedPackages).distinct()

                if (!File(rootfsDir, "etc/alpine-release").isFile) {
                    onLog("stdout", "[1/3] Extracting Alpine 3.21 aarch64 minirootfs...\n")
                    extractRootfsAsset()
                } else {
                    onLog("stdout", "[1/3] Base rootfs already extracted, reusing.\n")
                }

                onLog("stdout", "[2/3] Configuring DNS (223.5.5.5 / 8.8.8.8 / 1.1.1.1) and probing Alpine HTTP mirrors...\n")
                configureDns()

                var hitMirrorName: String? = null
                var lastError: String? = null
                var updateCode = -1

                for ((index, mirrorEntry) in SandboxPolicy.HTTP_MIRROR_CANDIDATES.withIndex()) {
                    val (mirrorName, repos) = mirrorEntry
                    onLog("stdout", "[2/3] Trying mirror ${index + 1}/${SandboxPolicy.HTTP_MIRROR_CANDIDATES.size}: $mirrorName...\n")
                    writeRepositories(repos)

                    execCommandInternal(
                        requestId = "bootstrap-update-$index",
                        command = "apk update",
                        workspaceDir = null,
                        workspaceId = null,
                        containerCwd = "/workspace",
                        timeoutMs = SandboxPolicy.DEFAULT_TIMEOUT_MS,
                        envJson = null,
                        requireBootstrapped = false,
                        emitMeta = false,
                        onLog = onLog,
                        onComplete = { code, err ->
                            updateCode = code
                            lastError = err
                        }
                    )

                    if (updateCode == 0) {
                        hitMirrorName = mirrorName
                        onLog("stdout", "[2/3] Mirror hit: $mirrorName\n")
                        break
                    } else {
                        onLog("stderr", "[2/3] Mirror failed ($mirrorName, exit=$updateCode): ${lastError ?: "apk update failed"}\n")
                    }
                }

                if (hitMirrorName == null) {
                    onComplete(updateCode, lastError ?: "All Alpine HTTP mirrors failed during apk update")
                    return
                }

                onLog("stdout", "[3/3] Installing packages (${installPackages.joinToString(" ")}) from $hitMirrorName...\n")
                val pkgArgs = installPackages.joinToString(" ")
                val installCmd = "apk add --no-cache $pkgArgs"

                var finalCode = -1
                execCommandInternal(
                    requestId = "bootstrap-install",
                    command = installCmd,
                    workspaceDir = null,
                    workspaceId = null,
                    containerCwd = "/workspace",
                    timeoutMs = SandboxPolicy.MAX_TIMEOUT_MS,
                    envJson = null,
                    requireBootstrapped = false,
                    emitMeta = false,
                    onLog = onLog,
                    onComplete = { code, err ->
                        finalCode = code
                        lastError = err
                    }
                )

                if (finalCode == 0) {
                    val markerContent = "mirror=$hitMirrorName\ntimestamp=${System.currentTimeMillis()}\n"
                    bootstrappedMarker.writeText(markerContent, StandardCharsets.UTF_8)
                    healthManager.recordBootStart()
                    onLog("stdout", "[done] Alpine Mini-Linux runtime is ready (mirror: $hitMirrorName).\n")
                    onComplete(0, null)
                } else {
                    onComplete(finalCode, lastError ?: "apk install failed with exit code $finalCode")
                }
            } catch (e: Exception) {
                val detail = "${e.javaClass.simpleName}: ${e.message ?: "Bootstrap failed"}"
                onLog("stderr", "Bootstrap error ($detail)\n")
                onComplete(-1, detail)
            }
        }
    }

    fun execCommand(
        requestId: String,
        command: String,
        workspaceDir: String?,
        timeoutMs: Int,
        envJson: String?,
        onLog: (stream: String, chunk: String) -> Unit,
        onComplete: (exitCode: Int, errorMessage: String?) -> Unit
    ) {
        if (healthManager.isSafeMode()) {
            onComplete(-1, SAFE_MODE_BLOCK_MESSAGE)
            return
        }
        execCommandInternal(
            requestId = requestId,
            command = command,
            workspaceDir = workspaceDir,
            workspaceId = null,
            containerCwd = "/workspace",
            timeoutMs = timeoutMs,
            envJson = envJson,
            requireBootstrapped = true,
            emitMeta = false,
            onLog = onLog,
            onComplete = onComplete
        )
    }

    fun execCommandV2(
        requestId: String,
        optionsJson: String,
        onLog: (stream: String, chunk: String) -> Unit,
        onComplete: (exitCode: Int, errorMessage: String?) -> Unit
    ) {
        if (healthManager.isSafeMode()) {
            emitMetaLog(onLog, durationMs = 0L, timedOut = false, cancelled = false)
            onComplete(-1, SAFE_MODE_BLOCK_MESSAGE)
            return
        }

        val command: String
        val workspaceId: String
        val workspaceDir: File
        val containerCwd: String
        val timeoutMs: Int
        val envJson: String?

        try {
            val opts = JSONObject(optionsJson)
            command = opts.optString("command", "")
            val requestedWs = opts.optString("workspaceId", "").trim().ifEmpty { null }
            val resolvedWs = workspaceManager.resolveWorkspace(requestedWs)
            workspaceId = resolvedWs.first
            workspaceDir = resolvedWs.second
            containerCwd = SandboxPolicy.resolveContainerCwd(
                opts.optString("cwd", "").trim().ifEmpty { null }
            )
            timeoutMs = opts.optInt("timeoutMs", SandboxPolicy.DEFAULT_TIMEOUT_MS)
            envJson = when {
                opts.has("envJson") && !opts.isNull("envJson") -> {
                    val raw = opts.opt("envJson")
                    when (raw) {
                        is JSONObject -> raw.toString()
                        is String -> raw.ifBlank { null }
                        else -> null
                    }
                }
                opts.has("env") && !opts.isNull("env") -> {
                    opts.optJSONObject("env")?.toString()
                }
                else -> null
            }
        } catch (e: Exception) {
            emitMetaLog(onLog, durationMs = 0L, timedOut = false, cancelled = false)
            onComplete(-1, "Invalid optionsJson: ${e.message}")
            return
        }

        workspaceManager.touchWorkspace(workspaceId)

        execCommandInternal(
            requestId = requestId,
            command = command,
            workspaceDir = workspaceDir.absolutePath,
            workspaceId = workspaceId,
            containerCwd = containerCwd,
            timeoutMs = timeoutMs,
            envJson = envJson,
            requireBootstrapped = true,
            emitMeta = true,
            onLog = onLog,
            onComplete = onComplete
        )
    }

    fun cancelCommand(requestId: String): Boolean {
        val handle = activeProcesses[requestId] ?: return false
        handle.cancelled.set(true)
        ProcessGroupTerminator.terminateGracefully(handle.process)
        return true
    }

    private fun execCommandInternal(
        requestId: String,
        command: String,
        workspaceDir: String?,
        workspaceId: String?,
        containerCwd: String,
        timeoutMs: Int,
        envJson: String?,
        requireBootstrapped: Boolean,
        emitMeta: Boolean,
        onLog: (stream: String, chunk: String) -> Unit,
        onComplete: (exitCode: Int, errorMessage: String?) -> Unit
    ) {
        val startMs = System.currentTimeMillis()
        val validRequestId: String
        val validCommand: String
        val resolvedWorkspace: File
        val resolvedTimeoutMs: Int
        val extraEnv: Map<String, String>
        try {
            validRequestId = SandboxPolicy.validateRequestId(requestId)
            validCommand = SandboxPolicy.validateCommand(command)
            if (requireBootstrapped && !isRootfsReady()) {
                throw IllegalStateException("Mini-Linux rootfs is not initialized. Call bootstrapRuntime first.")
            }
            ensureNativeBinariesPresent()
            workspacesRoot.mkdirs()
            resolvedWorkspace = SandboxPolicy.resolveWorkspaceDir(workspacesRoot, workspaceDir)
            resolvedWorkspace.mkdirs()
            resolvedTimeoutMs = SandboxPolicy.resolveTimeoutMs(timeoutMs)
            extraEnv = SandboxPolicy.parseEnvJson(envJson)
        } catch (e: Exception) {
            if (emitMeta) {
                emitMetaLog(onLog, durationMs = System.currentTimeMillis() - startMs, timedOut = false, cancelled = false)
            }
            onComplete(-1, e.message ?: "Invalid execution parameters")
            return
        }

        if (activeProcesses.containsKey(validRequestId)) {
            if (emitMeta) {
                emitMetaLog(onLog, durationMs = System.currentTimeMillis() - startMs, timedOut = false, cancelled = false)
            }
            onComplete(-1, "Duplicate active requestId: $validRequestId")
            return
        }

        prootTmpDir.mkdirs()

        val cmd = mutableListOf(
            prootBinary().absolutePath,
            "--link2symlink",
            "-0",
            "-r", rootfsDir.absolutePath,
            "-b", "/dev",
            "-b", "/proc",
            "-b", "/sys",
            "-b", "${resolvedWorkspace.absolutePath}:/workspace",
            "-w", containerCwd,
            "/usr/bin/env", "-i",
            "HOME=/root",
            "TERM=xterm-256color",
            "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "LANG=C.UTF-8"
        )
        // Intentionally never log extraEnv / envJson to protect credentials/tokens (e.g. git_env).
        for ((k, v) in extraEnv) {
            cmd.add("$k=$v")
        }
        cmd.add("/bin/sh")
        cmd.add("-c")
        cmd.add(validCommand)

        val pb = ProcessBuilder(cmd)
        pb.directory(resolvedWorkspace)
        val env = pb.environment()
        env["PROOT_TMP_DIR"] = prootTmpDir.absolutePath
        env["PROOT_LOADER"] = prootLoaderBinary().absolutePath
        env["LD_LIBRARY_PATH"] = nativeLibDir.absolutePath
        env["PROOT_NO_SECCOMP"] = "1"

        var process: Process? = null
        try {
            process = pb.start()
            val handle = ProcessHandle(process, workspaceId)
            activeProcesses[validRequestId] = handle

            val limiter = OutputLimiter(SandboxPolicy.MAX_OUTPUT_BYTES)
            val stdoutThread = Thread({
                drainStream(process.inputStream, "stdout", limiter, onLog)
            }, "proot-out-$validRequestId")
            val stderrThread = Thread({
                drainStream(process.errorStream, "stderr", limiter, onLog)
            }, "proot-err-$validRequestId")
            stdoutThread.start()
            stderrThread.start()

            val finished = process.waitFor(resolvedTimeoutMs.toLong(), TimeUnit.MILLISECONDS)
            if (!finished) {
                ProcessGroupTerminator.terminateGracefully(process)
                stdoutThread.join(1500)
                stderrThread.join(1500)
                val durationMs = System.currentTimeMillis() - startMs
                val wasCancelled = handle.cancelled.get()
                if (emitMeta) {
                    emitMetaLog(onLog, durationMs = durationMs, timedOut = !wasCancelled, cancelled = wasCancelled)
                }
                if (wasCancelled) {
                    onComplete(-1, "Command cancelled")
                } else {
                    onComplete(-1, "Command timed out after ${resolvedTimeoutMs}ms")
                }
                return
            }

            stdoutThread.join(2000)
            stderrThread.join(2000)
            val exitCode = process.exitValue()
            val durationMs = System.currentTimeMillis() - startMs
            val wasCancelled = handle.cancelled.get()
            if (emitMeta) {
                emitMetaLog(onLog, durationMs = durationMs, timedOut = false, cancelled = wasCancelled)
            }
            if (wasCancelled) {
                onComplete(-1, "Command cancelled")
            } else {
                if (requireBootstrapped && !healthManager.isCurrentBootStable()) {
                    healthManager.evaluateStability(cachedToolsSnapshot)
                }
                onComplete(exitCode, null)
            }
        } catch (e: Exception) {
            process?.let { ProcessGroupTerminator.terminateGracefully(it) }
            if (requireBootstrapped) {
                healthManager.recordCrash("PRoot runtime error: ${e.javaClass.simpleName}: ${e.message}")
            }
            if (emitMeta) {
                emitMetaLog(onLog, durationMs = System.currentTimeMillis() - startMs, timedOut = false, cancelled = false)
            }
            onComplete(-1, e.message ?: "Execution failed")
        } finally {
            activeProcesses.remove(validRequestId)
        }
    }

    private fun emitMetaLog(
        onLog: (stream: String, chunk: String) -> Unit,
        durationMs: Long,
        timedOut: Boolean,
        cancelled: Boolean
    ) {
        val meta = JSONObject().apply {
            put("durationMs", durationMs.coerceAtLeast(0L))
            put("timedOut", timedOut)
            put("cancelled", cancelled)
        }.toString()
        onLog("meta", meta)
    }

    private fun probeToolsSnapshot(): Map<String, String> {
        val probeOutput = runQuickProbe(
            "python3 -V 2>/dev/null || true; " +
                "echo '---'; node -v 2>/dev/null || true; " +
                "echo '---'; git --version 2>/dev/null || true"
        )
        val parts = probeOutput.split("---")
        val snapshot = linkedMapOf(
            "python3" to parts.getOrNull(0)?.trim().orEmpty(),
            "node" to parts.getOrNull(1)?.trim().orEmpty(),
            "git" to parts.getOrNull(2)?.trim().orEmpty()
        )
        cachedToolsSnapshot = snapshot
        return snapshot
    }

    private fun rebuildRootfsOnly(): Boolean {
        synchronized(bootstrapLock) {
            // Strictly delete ONLY rootfsDir; never touch workspaces/ or lkg.json.
            if (rootfsDir.exists()) {
                rootfsDir.deleteRecursively()
            }
            var success = false
            bootstrapRuntime(
                packagesJson = null,
                onLog = { _, _ -> },
                onComplete = { exitCode, _ ->
                    success = (exitCode == 0)
                }
            )
            return success
        }
    }

    private fun runQuickProbe(command: String): String {
        val sb = StringBuilder()
        execCommandInternal(
            requestId = "probe-${System.nanoTime()}",
            command = command,
            workspaceDir = null,
            workspaceId = null,
            containerCwd = "/workspace",
            timeoutMs = 10_000,
            envJson = null,
            requireBootstrapped = true,
            emitMeta = false,
            onLog = { stream, chunk ->
                if (stream == "stdout") sb.append(chunk)
            },
            onComplete = { _, _ -> }
        )
        return sb.toString()
    }

    private fun drainStream(
        inputStream: java.io.InputStream,
        streamName: String,
        limiter: OutputLimiter,
        onLog: (stream: String, chunk: String) -> Unit
    ) {
        try {
            InputStreamReader(inputStream, StandardCharsets.UTF_8).use { reader ->
                val buffer = CharArray(4096)
                while (true) {
                    val read = reader.read(buffer)
                    if (read <= 0) break
                    val chunk = String(buffer, 0, read)
                    val allowed = limiter.consume(chunk)
                    if (!allowed.isNullOrEmpty()) {
                        onLog(streamName, allowed)
                    }
                }
            }
        } catch (_: Exception) {
            // Stream closed on process termination
        }
    }

    private fun ensureNativeBinariesPresent() {
        val missing = mutableListOf<String>()
        if (!prootBinary().isFile) missing.add("libproot.so")
        if (!tallocLibrary().isFile) missing.add("libtalloc.so")
        if (!prootLoaderBinary().isFile) missing.add("libproot-loader.so")
        if (missing.isNotEmpty()) {
            throw IllegalStateException(
                "Missing native binaries in ${nativeLibDir.absolutePath}: ${missing.joinToString(", ")}"
            )
        }
    }

    private fun extractRootfsAsset() {
        if (rootfsDir.exists()) {
            rootfsDir.deleteRecursively()
        }
        rootfsDir.mkdirs()

        val rootCanonical = rootfsDir.canonicalFile
        val pendingHardLinks = mutableListOf<Pair<File, String>>()

        val assetStream = try {
            context.assets.open(ROOTFS_ASSET_NAME)
        } catch (e: Exception) {
            val availableAssets = try {
                context.assets.list("")?.joinToString(", ") ?: "<null>"
            } catch (listEx: Exception) {
                "<list failed: ${listEx.javaClass.simpleName}: ${listEx.message}>"
            }
            throw IllegalStateException(
                "Failed to open asset '$ROOTFS_ASSET_NAME' (${e.javaClass.simpleName}: ${e.message}); " +
                    "available root assets=[$availableAssets]",
                e
            )
        }

        assetStream.use { raw ->
            GzipCompressorInputStream(BufferedInputStream(raw, 65536)).use { gz ->
                TarArchiveInputStream(gz).use { tar ->
                    var entry: TarArchiveEntry? = tar.nextEntry
                    while (entry != null) {
                        val relName = entry.name.trimStart('.', '/')
                        if (relName.isNotEmpty()) {
                            val target = File(rootCanonical, relName).canonicalFile
                            val rootPath = rootCanonical.path
                            val targetPath = target.path
                            if (targetPath != rootPath && !targetPath.startsWith("$rootPath${File.separator}")) {
                                throw SecurityException("Blocked TarSlip path: ${entry.name}")
                            }

                            when {
                                entry.isDirectory -> {
                                    target.mkdirs()
                                }
                                entry.isSymbolicLink -> {
                                    target.parentFile?.mkdirs()
                                    if (target.exists()) target.delete()
                                    Os.symlink(entry.linkName, target.absolutePath)
                                }
                                entry.isLink -> {
                                    val linkRel = entry.linkName.trimStart('.', '/')
                                    pendingHardLinks.add(target to linkRel)
                                }
                                entry.isFile -> {
                                    target.parentFile?.mkdirs()
                                    FileOutputStream(target).use { out ->
                                        tar.copyTo(out)
                                    }
                                    try {
                                        Os.chmod(target.absolutePath, entry.mode and 0x1FF)
                                    } catch (_: Exception) {
                                        target.setExecutable((entry.mode and 0b001_000_000) != 0, false)
                                    }
                                }
                            }
                        }
                        entry = tar.nextEntry
                    }
                }
            }
        }

        for ((target, linkRel) in pendingHardLinks) {
            val source = File(rootCanonical, linkRel).canonicalFile
            if (source.exists()) {
                target.parentFile?.mkdirs()
                if (target.exists()) target.delete()
                try {
                    Os.link(source.absolutePath, target.absolutePath)
                } catch (_: Exception) {
                    source.copyTo(target, overwrite = true)
                }
            }
        }
    }

    private fun configureDns() {
        val etcDir = File(rootfsDir, "etc").apply { mkdirs() }
        File(etcDir, "resolv.conf").writeText(
            "nameserver 223.5.5.5\nnameserver 8.8.8.8\nnameserver 1.1.1.1\n",
            StandardCharsets.UTF_8
        )
    }

    private fun writeRepositories(repositories: List<String>) {
        val apkDir = File(rootfsDir, "etc/apk").apply { mkdirs() }
        File(apkDir, "repositories").writeText(
            repositories.joinToString("\n") + "\n",
            StandardCharsets.UTF_8
        )
    }

    private fun prootBinary(): File = File(nativeLibDir, "libproot.so")
    private fun tallocLibrary(): File = File(nativeLibDir, "libtalloc.so")
    private fun prootLoaderBinary(): File = File(nativeLibDir, "libproot-loader.so")

    companion object {
        const val ROOTFS_ASSET_NAME = "alpine-minirootfs-aarch64.tgz.bin"
        const val SAFE_MODE_BLOCK_MESSAGE =
            "Mini-Linux runtime is in SAFE_MODE after repeated crashes. " +
                "Use manageRuntimeHealth (recover_retry or recover_rebuild) to recover."
    }
}
