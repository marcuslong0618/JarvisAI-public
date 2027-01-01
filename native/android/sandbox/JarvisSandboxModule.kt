package com.jarvisai.app.sandbox

import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableMap
import com.facebook.react.bridge.WritableNativeArray
import com.facebook.react.bridge.WritableNativeMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference

/**
 * JarvisAI 内置单 APK 沙盒桥接模块（纯 Apache-2.0 Kotlin）。
 *
 * GPLv2 独立进程隔离边界：
 * - 绝不通过 `System.loadLibrary()` 或 JNI 链接 PRoot；
 * - 仅将 `libproot.so`、`libtalloc.so`、`libandroid-shmem.so`、`libproot-loader.so`
 *   随 `jniLibs/arm64-v8a/`（`extractNativeLibs="true"` + `useLegacyPackaging=true`）
 *   解压到 `context.applicationInfo.nativeLibraryDir`；
 * - 由 [ProotRunner] 通过 `ProcessBuilder` 以独立子进程拉起并经由 stdin/stdout/CLI 通信。
 *
 * 保持原有 JS `SandboxBridge` 方法签名与返回结构 100% 向后兼容。
 */
class JarvisSandboxModule(
  private val reactContext: ReactApplicationContext,
) : ReactContextBaseJavaModule(reactContext) {

  private val sandboxRoot: File by lazy {
    File(reactContext.filesDir, "jarvis-sandbox").apply { mkdirs() }
  }

  private val workspaceDir: File by lazy {
    File(sandboxRoot, "workspace").apply { mkdirs() }
  }

  private val envFile: File by lazy {
    File(sandboxRoot, "env.json")
  }

  private val prootRunner: ProotRunner by lazy {
    ProotRunner(reactContext)
  }

  private val ioExecutor: ExecutorService = Executors.newCachedThreadPool()
  private val activeRequestId = AtomicReference<String?>(null)

  private val stopReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action == JarvisAgentForegroundService.BROADCAST_AGENT_STOPPED) {
        if (reactContext.hasActiveReactInstance()) {
          reactContext
            .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
            .emit("JarvisSandboxAgentStopped", null)
        }
      }
    }
  }

  override fun getName(): String = "JarvisSandbox"

  override fun initialize() {
    super.initialize()
    ensureWorkspaceInitialized()
    val filter = IntentFilter(JarvisAgentForegroundService.BROADCAST_AGENT_STOPPED)
    ContextCompat.registerReceiver(
      reactContext,
      stopReceiver,
      filter,
      ContextCompat.RECEIVER_NOT_EXPORTED,
    )
  }

  override fun invalidate() {
    try {
      reactContext.unregisterReceiver(stopReceiver)
    } catch (_: IllegalArgumentException) {
      // Receiver may already be unregistered.
    }
    activeRequestId.getAndSet(null)?.let { reqId ->
      try {
        prootRunner.cancelCommand(reqId)
      } catch (_: Exception) {
      }
    }
    ioExecutor.shutdownNow()
    super.invalidate()
  }

  @ReactMethod
  fun addListener(eventName: String) {
    // Required for NativeEventEmitter on React Native.
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    // Required for NativeEventEmitter on React Native.
  }

  @ReactMethod
  fun getPluginStatus(promise: Promise) {
    ioExecutor.execute {
      try {
        val infoJson = JSONObject(prootRunner.getPluginInfoJson())
        val nativeReady = infoJson.optBoolean("nativeBinariesReady", false)
        val rootfsReady = infoJson.optBoolean("rootfsReady", false)
        val pythonVersion = infoJson.optString("python3", "").ifBlank { null }
        val nodeVersion = infoJson.optString("node", "").ifBlank { null }
        val gitVersion = infoJson.optString("git", "").ifBlank { null }
        val abi = infoJson.optString("abi", "").ifBlank {
          Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown"
        }
        val pluginVersion = infoJson.optString("version", "").ifBlank { "3.2.0" }
        val capabilities = parseCapabilities(infoJson.optJSONArray("capabilities")).toMutableList()
        if (!capabilities.contains("builtin")) {
          capabilities.add("builtin")
        }
        val activeWorkspaceId = infoJson.optString("activeWorkspaceId", "").ifBlank {
          prootRunner.workspaceManager.getActiveWorkspaceId()
        }

        promise.resolve(
          buildPluginStatusMap(
            installed = nativeReady,
            bound = nativeReady,
            rootfsReady = rootfsReady,
            pythonVersion = pythonVersion,
            nodeVersion = nodeVersion,
            gitVersion = gitVersion,
            pluginVersion = "$pluginVersion-builtin",
            abi = abi,
            nativeBinariesReady = nativeReady,
            aidlVersion = 2,
            capabilities = capabilities,
            activeWorkspaceId = activeWorkspaceId,
          ),
        )
      } catch (e: Exception) {
        promise.reject("SANDBOX_STATUS_ERROR", e.message ?: "Failed to read built-in runtime status", e)
      }
    }
  }

  @ReactMethod
  fun bootstrapRuntime(promise: Promise) {
    ioExecutor.execute {
      try {
        if (!prootRunner.areNativeBinariesReady()) {
          promise.reject(
            "BUILTIN_BINARIES_MISSING",
            "内置 Mini-Linux 运行时二进制（libproot.so）未就绪（当前 ABI：${prootRunner.getCurrentAbi()}）",
          )
          return@execute
        }

        var finalExitCode = -1
        var finalError: String? = null
        activeRequestId.set("bootstrap")

        prootRunner.bootstrapRuntime(
          packagesJson = null,
          onLog = { stream, chunk ->
            val normalizedStream = if (stream == "stderr") "stderr" else "stdout"
            emitSandboxEvent(
              type = normalizedStream,
              requestId = "bootstrap",
              stream = normalizedStream,
              chunk = chunk,
            )
          },
          onComplete = { exitCode, errorMessage ->
            finalExitCode = exitCode
            finalError = errorMessage
            activeRequestId.compareAndSet("bootstrap", null)
            emitSandboxEvent(
              type = "complete",
              requestId = "bootstrap",
              exitCode = exitCode,
              errorMessage = errorMessage,
            )
          },
        )

        val result = WritableNativeMap().apply {
          putBoolean("ok", finalExitCode == 0)
          putInt("exitCode", finalExitCode)
          if (finalError != null) {
            putString("errorMessage", finalError)
          } else {
            putNull("errorMessage")
          }
        }
        promise.resolve(result)
      } catch (e: Exception) {
        activeRequestId.compareAndSet("bootstrap", null)
        promise.reject("BOOTSTRAP_ERROR", e.message ?: "Failed to bootstrap built-in Mini-Linux", e)
      }
    }
  }

  @ReactMethod
  fun execCommand(command: String, workspaceName: String?, promise: Promise) {
    ioExecutor.execute {
      try {
        val trimmedCommand = command.trim()
        if (trimmedCommand.isEmpty()) {
          promise.reject("INVALID_COMMAND", "Command cannot be empty")
          return@execute
        }
        val safeWorkspace = sanitizeRelativeWorkspaceName(workspaceName)
        if (!prootRunner.areNativeBinariesReady()) {
          promise.reject(
            "BUILTIN_BINARIES_MISSING",
            "内置 Mini-Linux 运行时未就绪（当前 ABI：${prootRunner.getCurrentAbi()}）",
          )
          return@execute
        }

        val requestId = "cmd-${UUID.randomUUID()}"
        val result = runBuiltinCommand(requestId, trimmedCommand, safeWorkspace)
        promise.resolve(result)
      } catch (e: SecurityException) {
        promise.reject("INVALID_WORKSPACE", e.message ?: "Invalid workspace name", e)
      } catch (e: Exception) {
        promise.reject("EXEC_COMMAND_ERROR", e.message ?: "Failed to execute command", e)
      }
    }
  }

  @ReactMethod
  fun cancelCommand(promise: Promise) {
    ioExecutor.execute {
      try {
        val reqId = activeRequestId.get()
        if (reqId.isNullOrBlank()) {
          promise.resolve(false)
          return@execute
        }
        promise.resolve(prootRunner.cancelCommand(reqId))
      } catch (e: Exception) {
        promise.reject("CANCEL_ERROR", e.message ?: "Failed to cancel command", e)
      }
    }
  }

  @ReactMethod
  fun cancelCommandById(requestId: String, promise: Promise) {
    ioExecutor.execute {
      try {
        val targetId = requestId.trim().ifEmpty { activeRequestId.get().orEmpty() }
        if (targetId.isBlank()) {
          promise.resolve(false)
          return@execute
        }
        promise.resolve(prootRunner.cancelCommand(targetId))
      } catch (e: Exception) {
        promise.reject("CANCEL_ERROR", e.message ?: "Failed to cancel command", e)
      }
    }
  }

  @ReactMethod
  fun manageWorkspaces(actionJson: String, promise: Promise) {
    ioExecutor.execute {
      try {
        ensureWorkspaceInitialized()
        promise.resolve(prootRunner.manageWorkspaces(actionJson))
      } catch (e: Exception) {
        promise.reject("WORKSPACE_OP_ERROR", e.message ?: "Failed to manage workspaces", e)
      }
    }
  }

  @ReactMethod
  fun workspaceFileOp(opJson: String, promise: Promise) {
    ioExecutor.execute {
      try {
        ensureWorkspaceInitialized()
        promise.resolve(prootRunner.workspaceFileOp(opJson))
      } catch (e: Exception) {
        promise.reject("WORKSPACE_FILE_OP_ERROR", e.message ?: "Failed to execute workspace file op", e)
      }
    }
  }

  @ReactMethod
  fun exportWorkspaceFileToCache(workspaceId: String?, relPath: String, promise: Promise) {
    ioExecutor.execute {
      try {
        ensureWorkspaceInitialized()
        val normalizedRel = relPath.trim().replace('\\', '/').trimStart('/')
        if (normalizedRel.isEmpty() || normalizedRel.split('/').any { it == ".." }) {
          promise.reject("INVALID_PATH", "Invalid export path: $relPath")
          return@execute
        }
        val safeWorkspace = sanitizeRelativeWorkspaceName(workspaceId)
        val rawName = normalizedRel.substringAfterLast('/')
        val cleanName = rawName
          .replace(Regex("[^A-Za-z0-9._-]"), "_")
          .ifBlank { "export.txt" }
        val shareDir = File(reactContext.cacheDir, "jarvis-sandbox-share").apply { mkdirs() }
        val outFile = File(shareDir, cleanName)

        val (_, wsDir) = prootRunner.workspaceManager.resolveWorkspace(safeWorkspace)
        val wsCanonical = wsDir.canonicalFile
        val srcFile = File(wsCanonical, normalizedRel).canonicalFile
        if (srcFile.path != wsCanonical.path && !srcFile.path.startsWith(wsCanonical.path + File.separator)) {
          promise.reject("PATH_TRAVERSAL", "Export path escapes workspace: $relPath")
          return@execute
        }
        if (!srcFile.isFile) {
          promise.reject("NOT_FOUND", "Workspace file does not exist: $relPath")
          return@execute
        }

        srcFile.inputStream().use { input ->
          FileOutputStream(outFile, false).use { output ->
            val buf = ByteArray(EXPORT_CHUNK_BYTES)
            while (true) {
              val n = input.read(buf)
              if (n <= 0) break
              output.write(buf, 0, n)
            }
          }
        }
        promise.resolve("file://${outFile.absolutePath}")
      } catch (e: SecurityException) {
        promise.reject("PATH_TRAVERSAL", e.message ?: "Path traversal blocked", e)
      } catch (e: Exception) {
        promise.reject("EXPORT_FILE_ERROR", e.message ?: "Failed to export workspace file", e)
      }
    }
  }

  @ReactMethod
  fun execCommandV2(requestId: String, optionsJson: String, promise: Promise) {
    ioExecutor.execute {
      try {
        ensureWorkspaceInitialized()
        val parsed = if (optionsJson.isBlank()) JSONObject() else JSONObject(optionsJson)
        val command = parsed.optString("command", "").trim()
        if (command.isEmpty()) {
          promise.reject("INVALID_COMMAND", "Command cannot be empty")
          return@execute
        }
        val safeWorkspace = sanitizeRelativeWorkspaceName(parsed.optString("workspaceId", "default"))
        val rawCwd = parsed.optString("cwd", "").trim()
        if (rawCwd.startsWith("/") || rawCwd.replace('\\', '/').split('/').any { it == ".." }) {
          promise.reject("PATH_TRAVERSAL", "Invalid cwd: $rawCwd")
          return@execute
        }
        val safeRequestId = requestId.trim().ifEmpty { "cmd-${UUID.randomUUID()}" }
        val primaryAbi = prootRunner.getCurrentAbi()

        if (!prootRunner.areNativeBinariesReady()) {
          promise.resolve(
            WritableNativeMap().apply {
              putString("status", "plugin_not_installed")
              putInt("exitCode", -1)
              putString("stdout", "")
              putString(
                "stderr",
                "内置 Mini-Linux 运行时（libproot.so）未就绪，当前 ABI：$primaryAbi。",
              )
              putString("pluginPackage", BUILTIN_RUNTIME_ID)
              putString("primaryAbi", primaryAbi)
              putString("cwd", rawCwd.ifEmpty { safeWorkspace })
              putString("requestId", safeRequestId)
              putString("workspaceName", safeWorkspace)
              putDouble("durationMs", 0.0)
              putBoolean("timedOut", false)
              putBoolean("cancelled", false)
            },
          )
          return@execute
        }

        val startedAt = System.currentTimeMillis()
        val stdoutBuf = StringBuilder()
        val stderrBuf = StringBuilder()
        var finalExitCode = -1
        var finalError: String? = null
        var metaDurationMs: Long? = null
        var metaTimedOut = false
        var metaCancelled = false

        activeRequestId.set(safeRequestId)
        prootRunner.execCommandV2(
          requestId = safeRequestId,
          optionsJson = optionsJson,
          onLog = { stream, chunk ->
            when (stream) {
              "meta" -> {
                try {
                  val metaObj = JSONObject(chunk)
                  if (metaObj.has("durationMs")) {
                    metaDurationMs = metaObj.optLong("durationMs", -1L).takeIf { it >= 0L }
                  }
                  if (metaObj.has("timedOut")) {
                    metaTimedOut = metaObj.optBoolean("timedOut", false)
                  }
                  if (metaObj.has("cancelled")) {
                    metaCancelled = metaObj.optBoolean("cancelled", false)
                  }
                } catch (_: Exception) {
                }
                emitSandboxEvent(
                  type = "meta",
                  requestId = safeRequestId,
                  stream = "meta",
                  chunk = chunk,
                )
              }
              "stderr" -> {
                stderrBuf.append(chunk)
                emitSandboxEvent(
                  type = "stderr",
                  requestId = safeRequestId,
                  stream = "stderr",
                  chunk = chunk,
                )
              }
              else -> {
                stdoutBuf.append(chunk)
                emitSandboxEvent(
                  type = "stdout",
                  requestId = safeRequestId,
                  stream = "stdout",
                  chunk = chunk,
                )
              }
            }
          },
          onComplete = { exitCode, errorMessage ->
            finalExitCode = exitCode
            finalError = errorMessage
            activeRequestId.compareAndSet(safeRequestId, null)
            emitSandboxEvent(
              type = "complete",
              requestId = safeRequestId,
              exitCode = exitCode,
              errorMessage = errorMessage,
            )
          },
        )
        activeRequestId.compareAndSet(safeRequestId, null)

        val resolvedDurationMs = metaDurationMs ?: (System.currentTimeMillis() - startedAt).coerceAtLeast(0L)
        if (finalExitCode != 0 && !finalError.isNullOrBlank() && stderrBuf.isEmpty()) {
          stderrBuf.append(finalError)
        }
        val status = when {
          metaCancelled -> "cancelled"
          metaTimedOut -> "timeout"
          finalExitCode == 0 -> "ok"
          else -> "error"
        }

        promise.resolve(
          WritableNativeMap().apply {
            putString("status", status)
            putInt("exitCode", finalExitCode)
            putString("stdout", stdoutBuf.toString())
            putString("stderr", stderrBuf.toString())
            putString("pluginPackage", BUILTIN_RUNTIME_ID)
            putString("primaryAbi", primaryAbi)
            putString("cwd", rawCwd.ifEmpty { safeWorkspace })
            putString("requestId", safeRequestId)
            putString("workspaceName", safeWorkspace)
            putDouble("durationMs", resolvedDurationMs.toDouble())
            putBoolean("timedOut", metaTimedOut)
            putBoolean("cancelled", metaCancelled)
          },
        )
      } catch (e: SecurityException) {
        promise.reject("PATH_TRAVERSAL", e.message ?: "Path traversal blocked", e)
      } catch (e: Exception) {
        activeRequestId.compareAndSet(requestId.trim(), null)
        promise.reject("EXEC_V2_ERROR", e.message ?: "Failed to execute command v2", e)
      }
    }
  }

  @ReactMethod
  fun manageRuntimeHealth(actionJson: String, promise: Promise) {
    ioExecutor.execute {
      try {
        ensureWorkspaceInitialized()
        promise.resolve(prootRunner.manageRuntimeHealth(actionJson))
      } catch (e: Exception) {
        promise.reject("RUNTIME_HEALTH_ERROR", e.message ?: "Failed to manage runtime health", e)
      }
    }
  }

  @ReactMethod
  fun getKeepAliveStatus(promise: Promise) {
    try {
      val ignoringBattery = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
        pm?.isIgnoringBatteryOptimizations(reactContext.packageName) ?: false
      } else {
        true
      }
      val map = WritableNativeMap().apply {
        putBoolean("foregroundServiceRunning", JarvisAgentForegroundService.isRunning)
        putBoolean("ignoringBatteryOptimizations", ignoringBattery)
        putBoolean("supported", true)
      }
      promise.resolve(map)
    } catch (e: Exception) {
      promise.reject("KEEP_ALIVE_STATUS_ERROR", e.message ?: "Failed to check keep-alive status", e)
    }
  }

  @ReactMethod
  fun openBatteryOptimizationSettings(promise: Promise) {
    try {
      val primaryIntent = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      try {
        reactContext.startActivity(primaryIntent)
        promise.resolve(true)
        return
      } catch (_: ActivityNotFoundException) {
      } catch (_: Exception) {
      }

      val fallbackIntent = Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.parse("package:${reactContext.packageName}"),
      ).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(fallbackIntent)
      promise.resolve(true)
    } catch (_: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun getSandboxStatus(promise: Promise) {
    ioExecutor.execute {
      try {
        ensureWorkspaceInitialized()
        val info = JSONObject(prootRunner.getPluginInfoJson())
        val primaryAbi = info.optString("abi", "").ifBlank {
          Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown"
        }
        val supportedAbis = WritableNativeArray().apply {
          Build.SUPPORTED_ABIS.forEach { pushString(it) }
        }
        val nativeReady = info.optBoolean("nativeBinariesReady", false)
        val rootfsReady = info.optBoolean("rootfsReady", false)
        val pluginVersion = "${info.optString("version", "3.2.0").ifBlank { "3.2.0" }}-builtin"
        val capabilities = parseCapabilities(info.optJSONArray("capabilities")).toMutableList()
        if (!capabilities.contains("builtin")) {
          capabilities.add("builtin")
        }
        val activeWorkspaceId = info.optString("activeWorkspaceId", "").ifBlank {
          prootRunner.workspaceManager.getActiveWorkspaceId()
        }
        val (_, activeWsDir) = prootRunner.workspaceManager.resolveWorkspace(activeWorkspaceId)

        val envJson = readOrCreateEnvJson()
        val py = info.optString("python3", "").ifBlank { null }
        val node = info.optString("node", "").ifBlank { null }
        val git = info.optString("git", "").ifBlank { null }
        val runtimesObj = envJson.optJSONObject("runtimes") ?: JSONObject().also {
          envJson.put("runtimes", it)
        }
        runtimesObj.put(
          "python3",
          JSONObject().put("available", py != null).put("version", py ?: JSONObject.NULL),
        )
        runtimesObj.put(
          "node",
          JSONObject().put("available", node != null).put("version", node ?: JSONObject.NULL),
        )
        runtimesObj.put(
          "git",
          JSONObject().put("available", git != null).put("version", git ?: JSONObject.NULL),
        )

        val capabilitiesArray = WritableNativeArray().apply {
          capabilities.forEach { pushString(it) }
        }

        val result = WritableNativeMap().apply {
          putString("primaryAbi", primaryAbi)
          putArray("supportedAbis", supportedAbis)
          putBoolean("isEmulatorAbi", primaryAbi == "x86_64" || primaryAbi == "x86")
          putString("pluginPackage", BUILTIN_RUNTIME_ID)
          putBoolean("pluginInstalled", nativeReady)
          putBoolean("pluginBound", nativeReady)
          putBoolean("rootfsReady", rootfsReady)
          putString("pluginVersion", pluginVersion)
          putInt("aidlVersion", 2)
          putArray("capabilities", capabilitiesArray)
          putString("activeWorkspaceId", activeWorkspaceId)
          putString("workspacePath", activeWsDir.canonicalPath)
          putMap("envConfig", jsonObjectToWritableMap(envJson))
          putBoolean("foregroundServiceRunning", JarvisAgentForegroundService.isRunning)
        }
        promise.resolve(result)
      } catch (e: Exception) {
        promise.reject("SANDBOX_STATUS_ERROR", e.message ?: "Failed to read sandbox status", e)
      }
    }
  }

  @ReactMethod
  fun listWorkspaceFiles(relPath: String, promise: Promise) {
    try {
      ensureWorkspaceInitialized()
      val targetDir = resolveWorkspacePath(relPath)
      if (!targetDir.exists()) {
        promise.reject("NOT_FOUND", "Directory does not exist: $relPath")
        return
      }
      if (!targetDir.isDirectory) {
        promise.reject("NOT_DIRECTORY", "Path is not a directory: $relPath")
        return
      }
      val (_, activeWsDir) = prootRunner.workspaceManager.resolveWorkspace(null)
      val workspaceRootPath = activeWsDir.canonicalPath
      val entries = targetDir.listFiles()
        ?.sortedWith(compareBy<File>({ !it.isDirectory }, { it.name.lowercase() }))
        ?: emptyList()

      val list = WritableNativeArray()
      for (file in entries) {
        val canonical = file.canonicalPath
        val relative = if (canonical == workspaceRootPath) {
          ""
        } else {
          canonical.removePrefix(workspaceRootPath + File.separator)
        }
        val item = WritableNativeMap().apply {
          putString("name", file.name)
          putString("path", relative.replace(File.separatorChar, '/'))
          putBoolean("isDirectory", file.isDirectory)
          putDouble("size", if (file.isFile) file.length().toDouble() else 0.0)
          putDouble("modifiedAt", file.lastModified().toDouble())
        }
        list.pushMap(item)
      }
      promise.resolve(list)
    } catch (e: SecurityException) {
      promise.reject("PATH_TRAVERSAL", e.message ?: "Path traversal blocked", e)
    } catch (e: Exception) {
      promise.reject("LIST_FILES_ERROR", e.message ?: "Failed to list workspace files", e)
    }
  }

  @ReactMethod
  fun readWorkspaceFile(relPath: String, promise: Promise) {
    try {
      ensureWorkspaceInitialized()
      val target = resolveWorkspacePath(relPath)
      if (!target.exists() || !target.isFile) {
        promise.reject("NOT_FOUND", "File does not exist: $relPath")
        return
      }
      if (target.length() > MAX_READ_BYTES) {
        promise.reject("FILE_TOO_LARGE", "File exceeds 1MB read limit: $relPath")
        return
      }
      promise.resolve(target.readText(Charsets.UTF_8))
    } catch (e: SecurityException) {
      promise.reject("PATH_TRAVERSAL", e.message ?: "Path traversal blocked", e)
    } catch (e: Exception) {
      promise.reject("READ_FILE_ERROR", e.message ?: "Failed to read workspace file", e)
    }
  }

  @ReactMethod
  fun writeWorkspaceFile(relPath: String, content: String, promise: Promise) {
    try {
      ensureWorkspaceInitialized()
      if (relPath.trim().isEmpty()) {
        promise.reject("INVALID_PATH", "Relative path cannot be empty")
        return
      }
      val (_, activeWsDir) = prootRunner.workspaceManager.resolveWorkspace(null)
      val target = resolveWorkspacePath(relPath)
      if (target.canonicalPath == activeWsDir.canonicalPath) {
        promise.reject("INVALID_PATH", "Cannot overwrite workspace root directory")
        return
      }
      target.parentFile?.let { parent ->
        if (!parent.exists()) {
          parent.mkdirs()
        }
      }
      val bytes = content.toByteArray(Charsets.UTF_8)
      target.writeBytes(bytes)

      val relative = target.canonicalPath
        .removePrefix(activeWsDir.canonicalPath + File.separator)
        .replace(File.separatorChar, '/')

      val result = WritableNativeMap().apply {
        putBoolean("ok", true)
        putString("path", relative)
        putInt("bytes", bytes.size)
      }
      promise.resolve(result)
    } catch (e: SecurityException) {
      promise.reject("PATH_TRAVERSAL", e.message ?: "Path traversal blocked", e)
    } catch (e: Exception) {
      promise.reject("WRITE_FILE_ERROR", e.message ?: "Failed to write workspace file", e)
    }
  }

  @ReactMethod
  fun execInPlugin(command: String, cwd: String?, promise: Promise) {
    ioExecutor.execute {
      try {
        ensureWorkspaceInitialized()
        val normalizedCommand = command.trim()
        if (normalizedCommand.isEmpty()) {
          promise.reject("INVALID_COMMAND", "Command cannot be empty")
          return@execute
        }
        val safeWorkspace = sanitizeRelativeWorkspaceName(cwd)
        val primaryAbi = prootRunner.getCurrentAbi()

        if (!prootRunner.areNativeBinariesReady()) {
          val result = WritableNativeMap().apply {
            putString("status", "plugin_not_installed")
            putInt("exitCode", -1)
            putString("stdout", "")
            putString(
              "stderr",
              "内置 Mini-Linux 运行时（libproot.so）未就绪，当前 ABI：$primaryAbi。",
            )
            putString("pluginPackage", BUILTIN_RUNTIME_ID)
            putString("primaryAbi", primaryAbi)
            putString("cwd", safeWorkspace)
          }
          promise.resolve(result)
          return@execute
        }

        val requestId = "exec-${UUID.randomUUID()}"
        val execMap = runBuiltinCommand(requestId, normalizedCommand, safeWorkspace)
        execMap.putString("pluginPackage", BUILTIN_RUNTIME_ID)
        execMap.putString("primaryAbi", primaryAbi)
        execMap.putString("cwd", safeWorkspace)
        promise.resolve(execMap)
      } catch (e: SecurityException) {
        promise.reject("PATH_TRAVERSAL", e.message ?: "Path traversal blocked", e)
      } catch (e: Exception) {
        promise.reject("EXEC_PLUGIN_ERROR", e.message ?: "Failed to execute in built-in runtime", e)
      }
    }
  }

  @ReactMethod
  fun startAgentForegroundService(taskTitle: String?, promise: Promise) {
    try {
      val intent = Intent(reactContext, JarvisAgentForegroundService::class.java).apply {
        action = JarvisAgentForegroundService.ACTION_START
        putExtra(JarvisAgentForegroundService.EXTRA_TASK_TITLE, taskTitle ?: "JarvisAI 随身编程沙盒运行中")
      }
      ContextCompat.startForegroundService(reactContext, intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("FOREGROUND_SERVICE_ERROR", e.message ?: "Failed to start foreground service", e)
    }
  }

  @ReactMethod
  fun stopAgentForegroundService(promise: Promise) {
    try {
      val intent = Intent(reactContext, JarvisAgentForegroundService::class.java).apply {
        action = JarvisAgentForegroundService.ACTION_STOP
      }
      reactContext.startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("FOREGROUND_SERVICE_ERROR", e.message ?: "Failed to stop foreground service", e)
    }
  }

  private fun runBuiltinCommand(
    requestId: String,
    command: String,
    workspaceName: String,
  ): WritableNativeMap {
    val stdoutBuf = StringBuilder()
    val stderrBuf = StringBuilder()
    var finalExitCode = -1
    var finalError: String? = null

    activeRequestId.set(requestId)
    prootRunner.execCommand(
      requestId = requestId,
      command = command,
      workspaceDir = workspaceName,
      timeoutMs = DEFAULT_EXEC_TIMEOUT_MS,
      envJson = null,
      onLog = { stream, chunk ->
        val normalizedStream = if (stream == "stderr") "stderr" else "stdout"
        if (normalizedStream == "stderr") {
          stderrBuf.append(chunk)
        } else {
          stdoutBuf.append(chunk)
        }
        emitSandboxEvent(
          type = normalizedStream,
          requestId = requestId,
          stream = normalizedStream,
          chunk = chunk,
        )
      },
      onComplete = { exitCode, errorMessage ->
        finalExitCode = exitCode
        finalError = errorMessage
        activeRequestId.compareAndSet(requestId, null)
        emitSandboxEvent(
          type = "complete",
          requestId = requestId,
          exitCode = exitCode,
          errorMessage = errorMessage,
        )
      },
    )
    activeRequestId.compareAndSet(requestId, null)

    if (finalExitCode != 0 && !finalError.isNullOrBlank() && stderrBuf.isEmpty()) {
      stderrBuf.append(finalError)
    }

    return WritableNativeMap().apply {
      putString("status", if (finalExitCode == 0) "ok" else "error")
      putInt("exitCode", finalExitCode)
      putString("stdout", stdoutBuf.toString())
      putString("stderr", stderrBuf.toString())
      putString("requestId", requestId)
      putString("workspaceName", workspaceName)
    }
  }

  private fun sanitizeRelativeWorkspaceName(workspaceName: String?): String {
    val trimmed = workspaceName?.trim().orEmpty().replace('\\', '/')
    if (trimmed.isEmpty()) return "default"
    if (trimmed.startsWith("/")) {
      throw SecurityException("Absolute workspace path is not allowed: $workspaceName")
    }
    if (trimmed.split('/').any { it == ".." || it == "." }) {
      throw SecurityException("Path traversal is not allowed in workspaceName: $workspaceName")
    }
    return trimmed
  }

  private fun emitSandboxEvent(
    type: String,
    requestId: String,
    stream: String? = null,
    chunk: String? = null,
    exitCode: Int? = null,
    errorMessage: String? = null,
  ) {
    if (!reactContext.hasActiveReactInstance()) return
    val payload: WritableMap = Arguments.createMap().apply {
      putString("type", type)
      putString("requestId", requestId)
      if (stream != null) putString("stream", stream)
      if (chunk != null) putString("chunk", chunk)
      if (exitCode != null) putInt("exitCode", exitCode)
      if (errorMessage != null) putString("errorMessage", errorMessage)
    }
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(SANDBOX_EVENT_NAME, payload)
  }

  private fun parseCapabilities(arr: JSONArray?): List<String> {
    if (arr == null) return emptyList()
    val list = ArrayList<String>(arr.length())
    for (i in 0 until arr.length()) {
      val item = arr.optString(i, "").trim()
      if (item.isNotEmpty()) list.add(item)
    }
    return list
  }

  private fun buildPluginStatusMap(
    installed: Boolean,
    bound: Boolean,
    rootfsReady: Boolean,
    pythonVersion: String?,
    nodeVersion: String?,
    gitVersion: String?,
    pluginVersion: String?,
    abi: String,
    nativeBinariesReady: Boolean,
    aidlVersion: Int,
    capabilities: List<String>,
    activeWorkspaceId: String,
  ): WritableNativeMap {
    val capabilitiesArray = WritableNativeArray().apply {
      capabilities.forEach { pushString(it) }
    }
    return WritableNativeMap().apply {
      putBoolean("installed", installed)
      putBoolean("bound", bound)
      putBoolean("rootfsReady", rootfsReady)
      putBoolean("nativeBinariesReady", nativeBinariesReady)
      putString("abi", abi)
      putInt("aidlVersion", aidlVersion)
      putArray("capabilities", capabilitiesArray)
      putString("activeWorkspaceId", activeWorkspaceId)
      if (pythonVersion != null) putString("pythonVersion", pythonVersion) else putNull("pythonVersion")
      if (nodeVersion != null) putString("nodeVersion", nodeVersion) else putNull("nodeVersion")
      if (gitVersion != null) putString("gitVersion", gitVersion) else putNull("gitVersion")
      if (pluginVersion != null) putString("pluginVersion", pluginVersion) else putNull("pluginVersion")
    }
  }

  private fun ensureWorkspaceInitialized() {
    if (!sandboxRoot.exists()) sandboxRoot.mkdirs()
    if (!workspaceDir.exists()) workspaceDir.mkdirs()
    // Ensure ProotRunner default workspace directory exists.
    prootRunner.workspaceManager.resolveWorkspace("default")
    if (!envFile.exists()) {
      val defaultEnv = JSONObject().apply {
        put("schemaVersion", 1)
        put("workspacePath", workspaceDir.canonicalPath)
        put(
          "runtimes",
          JSONObject().apply {
            put("python3", JSONObject().put("available", false).put("version", JSONObject.NULL))
            put("node", JSONObject().put("available", false).put("version", JSONObject.NULL))
            put("git", JSONObject().put("available", false).put("version", JSONObject.NULL))
          },
        )
      }
      envFile.writeText(defaultEnv.toString(2), Charsets.UTF_8)
    }
  }

  private fun readOrCreateEnvJson(): JSONObject {
    ensureWorkspaceInitialized()
    return try {
      JSONObject(envFile.readText(Charsets.UTF_8))
    } catch (_: Exception) {
      JSONObject().put("schemaVersion", 1).put("workspacePath", workspaceDir.canonicalPath)
    }
  }

  private fun resolveWorkspacePath(relPath: String): File {
    val (_, activeWsDir) = prootRunner.workspaceManager.resolveWorkspace(null)
    val workspaceCanonical = activeWsDir.canonicalFile
    val trimmed = relPath.trim().trimStart('/')
    val candidate = if (trimmed.isEmpty()) {
      workspaceCanonical
    } else {
      File(workspaceCanonical, trimmed).canonicalFile
    }
    val workspacePrefix = workspaceCanonical.path + File.separator
    if (candidate.path != workspaceCanonical.path && !candidate.path.startsWith(workspacePrefix)) {
      throw SecurityException("Path traversal blocked: $relPath")
    }
    return candidate
  }

  private fun jsonObjectToWritableMap(obj: JSONObject): WritableNativeMap {
    val map = WritableNativeMap()
    val keys = obj.keys()
    while (keys.hasNext()) {
      val key = keys.next()
      when (val value = obj.get(key)) {
        JSONObject.NULL -> map.putNull(key)
        is Boolean -> map.putBoolean(key, value)
        is Int -> map.putInt(key, value)
        is Long -> map.putDouble(key, value.toDouble())
        is Double -> map.putDouble(key, value)
        is String -> map.putString(key, value)
        is JSONObject -> map.putMap(key, jsonObjectToWritableMap(value))
        else -> map.putString(key, value.toString())
      }
    }
    return map
  }

  companion object {
    const val BUILTIN_RUNTIME_ID = "builtin:proot-alpine-3.21"
    const val SANDBOX_EVENT_NAME = "JarvisSandboxEvent"
    const val SANDBOX_DISCONNECTED_EVENT_NAME = "JarvisSandboxDisconnected"
    private const val DEFAULT_EXEC_TIMEOUT_MS = 60_000
    private const val MAX_READ_BYTES = 1024 * 1024L
    private const val EXPORT_CHUNK_BYTES = 64 * 1024
  }
}
