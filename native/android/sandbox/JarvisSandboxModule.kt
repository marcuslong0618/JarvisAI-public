package com.jarvisai.app.sandbox

import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.ServiceConnection
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.provider.Settings
import androidx.core.content.ContextCompat
import cn.trumpcard.jarvis.minilinux.aidl.IJarvisMiniLinuxService
import cn.trumpcard.jarvis.minilinux.aidl.IMiniLinuxCallback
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
import java.util.concurrent.CountDownLatch
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * JarvisAI 原生沙盒桥接模块（纯 Apache-2.0，不含任何 GPLv2 代码或二进制）。
 *
 * 职责：
 * 1. 检测设备主 ABI（x86_64 模拟器 / arm64-v8a 真机）；
 * 2. 通过 Android 11+ `<queries>` 检测独立可选 Mini-Linux 插件 APK（cn.trumpcard.jarvis.minilinux）是否安装；
 * 3. 通过 AIDL（IJarvisMiniLinuxService / IMiniLinuxCallback）跨进程绑定与调用插件运行时；
 * 4. 管理 App 私有持久化工作区（filesDir/jarvis-sandbox/workspace）与严格防路径穿越；
 * 5. 将插件实时 stdout / stderr / complete 事件通过 RCTDeviceEventEmitter 推送给前端。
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

  private val lkgFile: File by lazy {
    File(sandboxRoot, "lkg.json")
  }

  private val localWorkspaceFallback: LocalWorkspaceFallback by lazy {
    LocalWorkspaceFallback(sandboxRoot)
  }

  private val ioExecutor: ExecutorService = Executors.newCachedThreadPool()
  private val bindLock = Any()
  private val lkgLock = Any()

  @Volatile
  private var boundService: IJarvisMiniLinuxService? = null

  @Volatile
  private var serviceBoundFlag = false

  @Volatile
  private var cachedAidlVersion = 0

  @Volatile
  private var pendingBindLatch: CountDownLatch? = null

  private val activeRequestId = AtomicReference<String?>(null)

  private val pluginConnection = object : ServiceConnection {
    override fun onServiceConnected(name: ComponentName?, service: IBinder?) {
      boundService = IJarvisMiniLinuxService.Stub.asInterface(service)
      serviceBoundFlag = boundService != null
      pendingBindLatch?.countDown()
    }

    override fun onServiceDisconnected(name: ComponentName?) {
      boundService = null
      serviceBoundFlag = false
      cachedAidlVersion = 0
      emitDisconnectedEvent("service_disconnected")
    }

    override fun onBindingDied(name: ComponentName?) {
      boundService = null
      serviceBoundFlag = false
      cachedAidlVersion = 0
      emitDisconnectedEvent("binding_died")
    }
  }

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
    unbindPluginService()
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
        val installInfo = inspectPluginPackage()
        if (!installInfo.installed) {
          promise.resolve(
            buildPluginStatusMap(
              installed = false,
              bound = false,
              rootfsReady = false,
              pythonVersion = null,
              nodeVersion = null,
              gitVersion = null,
              pluginVersion = null,
              abi = Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown",
              nativeBinariesReady = false,
              aidlVersion = 0,
              capabilities = emptyList(),
              activeWorkspaceId = localWorkspaceFallback.getActiveWorkspaceId(),
            ),
          )
          return@execute
        }

        val service = ensureBoundService()
        if (service == null) {
          promise.resolve(
            buildPluginStatusMap(
              installed = true,
              bound = false,
              rootfsReady = false,
              pythonVersion = null,
              nodeVersion = null,
              gitVersion = null,
              pluginVersion = installInfo.versionName,
              abi = Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown",
              nativeBinariesReady = false,
              aidlVersion = 1,
              capabilities = emptyList(),
              activeWorkspaceId = localWorkspaceFallback.getActiveWorkspaceId(),
            ),
          )
          return@execute
        }

        val infoJson = try {
          JSONObject(service.getPluginInfo())
        } catch (_: Exception) {
          JSONObject()
        }
        val rootfsReady = infoJson.optBoolean("rootfsReady", false)
        val pythonVersion = infoJson.optString("python3", "").ifBlank { null }
        val nodeVersion = infoJson.optString("node", "").ifBlank { null }
        val gitVersion = infoJson.optString("git", "").ifBlank { null }
        val pluginVersion = infoJson.optString("version", "").ifBlank { installInfo.versionName }
        val abi = infoJson.optString("abi", "").ifBlank {
          Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown"
        }
        val nativeBinariesReady = infoJson.optBoolean("nativeBinariesReady", false)
        val aidlVersion = infoJson.optInt("aidlVersion", 1).coerceAtLeast(1)
        cachedAidlVersion = aidlVersion
        val capabilities = parseCapabilities(infoJson.optJSONArray("capabilities"))
        val activeWorkspaceId = infoJson.optString("activeWorkspaceId", "").ifBlank {
          localWorkspaceFallback.getActiveWorkspaceId()
        }

        promise.resolve(
          buildPluginStatusMap(
            installed = true,
            bound = true,
            rootfsReady = rootfsReady,
            pythonVersion = pythonVersion,
            nodeVersion = nodeVersion,
            gitVersion = gitVersion,
            pluginVersion = pluginVersion,
            abi = abi,
            nativeBinariesReady = nativeBinariesReady,
            aidlVersion = aidlVersion,
            capabilities = capabilities,
            activeWorkspaceId = activeWorkspaceId,
          ),
        )
      } catch (e: Exception) {
        promise.reject("PLUGIN_STATUS_ERROR", e.message ?: "Failed to query plugin status", e)
      }
    }
  }

  @ReactMethod
  fun bootstrapRuntime(promise: Promise) {
    ioExecutor.execute {
      try {
        val installInfo = inspectPluginPackage()
        if (!installInfo.installed) {
          promise.reject(
            "PLUGIN_NOT_INSTALLED",
            "Mini-Linux 插件 APK ($PLUGIN_PACKAGE_NAME) 未安装",
          )
          return@execute
        }
        val service = ensureBoundService()
        if (service == null) {
          promise.reject("PLUGIN_BIND_FAILED", "无法绑定 Mini-Linux 插件 AIDL 服务")
          return@execute
        }

        val doneLatch = CountDownLatch(1)
        val completed = AtomicBoolean(false)
        var finalExitCode = -1
        var finalError: String? = null
        activeRequestId.set("bootstrap")

        val callback = object : IMiniLinuxCallback.Stub() {
          override fun onLog(requestId: String?, stream: String?, chunk: String?) {
            val normalizedStream = if (stream == "stderr") "stderr" else "stdout"
            emitSandboxEvent(
              type = normalizedStream,
              requestId = requestId ?: "bootstrap",
              stream = normalizedStream,
              chunk = chunk ?: "",
            )
          }

          override fun onComplete(requestId: String?, exitCode: Int, errorMessage: String?) {
            finalExitCode = exitCode
            finalError = errorMessage
            activeRequestId.compareAndSet("bootstrap", null)
            emitSandboxEvent(
              type = "complete",
              requestId = requestId ?: "bootstrap",
              exitCode = exitCode,
              errorMessage = errorMessage,
            )
            if (completed.compareAndSet(false, true)) {
              doneLatch.countDown()
            }
          }
        }

        service.bootstrapRuntime(null, callback)
        val finished = doneLatch.await(310, TimeUnit.SECONDS)
        if (!finished) {
          activeRequestId.compareAndSet("bootstrap", null)
          promise.reject("BOOTSTRAP_TIMEOUT", "Mini-Linux 初始化超时")
          return@execute
        }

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
      } catch (e: SecurityException) {
        promise.reject("PLUGIN_SECURITY_ERROR", e.message ?: "AIDL 调用方校验失败", e)
      } catch (e: Exception) {
        activeRequestId.compareAndSet("bootstrap", null)
        promise.reject("BOOTSTRAP_ERROR", e.message ?: "Failed to bootstrap Mini-Linux", e)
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
        val installInfo = inspectPluginPackage()
        if (!installInfo.installed) {
          promise.reject(
            "PLUGIN_NOT_INSTALLED",
            "Mini-Linux 插件 APK ($PLUGIN_PACKAGE_NAME) 未安装",
          )
          return@execute
        }
        val service = ensureBoundService()
        if (service == null) {
          promise.reject("PLUGIN_BIND_FAILED", "无法绑定 Mini-Linux 插件 AIDL 服务")
          return@execute
        }

        val requestId = "cmd-${UUID.randomUUID()}"
        val result = runAidlCommand(service, requestId, trimmedCommand, safeWorkspace)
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
        val service = boundService
        if (reqId.isNullOrBlank() || service == null) {
          promise.resolve(false)
          return@execute
        }
        val cancelled = service.cancelCommand(reqId)
        promise.resolve(cancelled)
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
        val service = boundService
        if (targetId.isBlank() || service == null) {
          promise.resolve(false)
          return@execute
        }
        val cancelled = service.cancelCommand(targetId)
        promise.resolve(cancelled)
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
        val pluginInfo = inspectPluginPackage()
        if (pluginInfo.installed) {
          val service = ensureBoundService(timeoutMs = 2500L)
          if (service != null && resolveAidlVersion(service) >= 2) {
            try {
              val res = service.manageWorkspaces(actionJson)
              if (!res.isNullOrBlank()) {
                promise.resolve(res)
                return@execute
              }
            } catch (_: Throwable) {
              // Gracefully fall back to local workspace storage on legacy/incompatible plugin.
            }
          }
        }
        promise.resolve(localWorkspaceFallback.manageWorkspaces(actionJson))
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
        val pluginInfo = inspectPluginPackage()
        if (pluginInfo.installed) {
          val service = ensureBoundService(timeoutMs = 2500L)
          if (service != null && resolveAidlVersion(service) >= 2) {
            try {
              val res = service.workspaceFileOp(opJson)
              if (!res.isNullOrBlank()) {
                promise.resolve(res)
                return@execute
              }
            } catch (_: Throwable) {
              // Gracefully fall back to local workspace file ops on legacy/incompatible plugin.
            }
          }
        }
        promise.resolve(localWorkspaceFallback.workspaceFileOp(opJson))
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

        var exportedViaPlugin = false
        val pluginInfo = inspectPluginPackage()
        if (pluginInfo.installed) {
          val service = ensureBoundService(timeoutMs = 2500L)
          if (service != null && resolveAidlVersion(service) >= 2) {
            try {
              FileOutputStream(outFile, false).use { fos ->
                var offsetBytes = 0L
                var iterations = 0
                while (iterations < MAX_EXPORT_CHUNKS) {
                  iterations += 1
                  val req = JSONObject().apply {
                    put("action", "read")
                    put("workspaceId", safeWorkspace)
                    put("path", normalizedRel)
                    put("offsetBytes", offsetBytes)
                    put("maxBytes", EXPORT_CHUNK_BYTES)
                  }
                  val respRaw = service.workspaceFileOp(req.toString())
                  val resp = JSONObject(respRaw)
                  if (!resp.optBoolean("ok", false)) {
                    throw IllegalStateException(resp.optString("errorMessage", "Plugin read failed"))
                  }
                  val chunk = resp.optString("content", "")
                  val chunkBytes = chunk.toByteArray(Charsets.UTF_8)
                  if (chunkBytes.isNotEmpty()) {
                    fos.write(chunkBytes)
                  }
                  val readBytes = resp.optLong("readBytes", chunkBytes.size.toLong())
                  val truncated = resp.optBoolean("truncated", false)
                  if (!truncated || readBytes <= 0L) {
                    break
                  }
                  offsetBytes += readBytes
                }
              }
              exportedViaPlugin = true
            } catch (_: Throwable) {
              if (outFile.exists()) {
                outFile.delete()
              }
            }
          }
        }

        if (!exportedViaPlugin) {
          val srcFile = localWorkspaceFallback.resolveFileForExport(safeWorkspace, normalizedRel)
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
        val timeoutMs = parsed.optInt("timeoutMs", DEFAULT_EXEC_TIMEOUT_MS).coerceIn(1_000, 600_000)
        // Sensitive envJson must never be logged.
        val envJson = if (parsed.isNull("envJson")) null else parsed.optString("envJson", "").ifBlank { null }
        val safeRequestId = requestId.trim().ifEmpty { "cmd-${UUID.randomUUID()}" }
        val primaryAbi = Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown"
        val pluginInfo = inspectPluginPackage()

        if (!pluginInfo.installed) {
          promise.resolve(
            WritableNativeMap().apply {
              putString("status", "plugin_not_installed")
              putInt("exitCode", -1)
              putString("stdout", "")
              putString(
                "stderr",
                "未安装 Mini-Linux 插件 APK（$PLUGIN_PACKAGE_NAME），请在「Linux 沙盒」页面完成安装引导。",
              )
              putString("pluginPackage", PLUGIN_PACKAGE_NAME)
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

        val service = ensureBoundService()
        if (service == null) {
          promise.resolve(
            WritableNativeMap().apply {
              putString("status", "error")
              putInt("exitCode", -1)
              putString("stdout", "")
              putString("stderr", "无法绑定 Mini-Linux 插件 AIDL 服务。")
              putString("pluginPackage", PLUGIN_PACKAGE_NAME)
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

        val aidlVer = resolveAidlVersion(service)
        val startedAt = System.currentTimeMillis()
        val stdoutBuf = StringBuilder()
        val stderrBuf = StringBuilder()
        val doneLatch = CountDownLatch(1)
        val completed = AtomicBoolean(false)
        var finalExitCode = -1
        var finalError: String? = null
        var metaDurationMs: Long? = null
        var metaTimedOut = false
        var metaCancelled = false

        activeRequestId.set(safeRequestId)
        val callback = object : IMiniLinuxCallback.Stub() {
          override fun onLog(cbRequestId: String?, stream: String?, chunk: String?) {
            val text = chunk ?: ""
            val reqId = cbRequestId ?: safeRequestId
            when (stream) {
              "meta" -> {
                try {
                  val metaObj = JSONObject(text)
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
                  requestId = reqId,
                  stream = "meta",
                  chunk = text,
                )
              }
              "stderr" -> {
                stderrBuf.append(text)
                emitSandboxEvent(
                  type = "stderr",
                  requestId = reqId,
                  stream = "stderr",
                  chunk = text,
                )
              }
              else -> {
                stdoutBuf.append(text)
                emitSandboxEvent(
                  type = "stdout",
                  requestId = reqId,
                  stream = "stdout",
                  chunk = text,
                )
              }
            }
          }

          override fun onComplete(cbRequestId: String?, exitCode: Int, errorMessage: String?) {
            finalExitCode = exitCode
            finalError = errorMessage
            activeRequestId.compareAndSet(safeRequestId, null)
            emitSandboxEvent(
              type = "complete",
              requestId = cbRequestId ?: safeRequestId,
              exitCode = exitCode,
              errorMessage = errorMessage,
            )
            if (completed.compareAndSet(false, true)) {
              doneLatch.countDown()
            }
          }
        }

        if (aidlVer >= 2) {
          service.execCommandV2(safeRequestId, optionsJson, callback)
        } else {
          val commandWithCwd = if (rawCwd.isNotEmpty()) {
            "cd ${shellQuote(rawCwd)} && $command"
          } else {
            command
          }
          service.execCommand(safeRequestId, commandWithCwd, safeWorkspace, timeoutMs, envJson, callback)
        }

        val waitMs = (timeoutMs.toLong() + 15_000L).coerceAtLeast(30_000L)
        val finished = doneLatch.await(waitMs, TimeUnit.MILLISECONDS)
        activeRequestId.compareAndSet(safeRequestId, null)

        if (!finished) {
          metaTimedOut = true
          try {
            service.cancelCommand(safeRequestId)
          } catch (_: Exception) {
          }
          if (stderrBuf.isNotEmpty()) stderrBuf.append('\n')
          stderrBuf.append("Command timed out waiting for plugin response.")
          finalExitCode = -1
        } else if (finalExitCode != 0 && !finalError.isNullOrBlank() && stderrBuf.isEmpty()) {
          stderrBuf.append(finalError)
        }

        val resolvedDuration = metaDurationMs ?: (System.currentTimeMillis() - startedAt).coerceAtLeast(0L)
        promise.resolve(
          WritableNativeMap().apply {
            putString("status", if (finalExitCode == 0) "ok" else "error")
            putInt("exitCode", finalExitCode)
            putString("stdout", stdoutBuf.toString())
            putString("stderr", stderrBuf.toString())
            putString("pluginPackage", PLUGIN_PACKAGE_NAME)
            putString("primaryAbi", primaryAbi)
            putString("cwd", rawCwd.ifEmpty { safeWorkspace })
            putString("requestId", safeRequestId)
            putString("workspaceName", safeWorkspace)
            putDouble("durationMs", resolvedDuration.toDouble())
            putBoolean("timedOut", metaTimedOut)
            putBoolean("cancelled", metaCancelled)
          },
        )
      } catch (e: SecurityException) {
        promise.reject("PATH_TRAVERSAL", e.message ?: "Path traversal blocked", e)
      } catch (e: Exception) {
        promise.reject("EXEC_COMMAND_V2_ERROR", e.message ?: "Failed to execute command", e)
      }
    }
  }

  @ReactMethod
  fun manageRuntimeHealth(actionJson: String, promise: Promise) {
    ioExecutor.execute {
      try {
        ensureWorkspaceInitialized()
        val pluginInfo = inspectPluginPackage()
        if (pluginInfo.installed) {
          val service = ensureBoundService(timeoutMs = 2500L)
          if (service != null && resolveAidlVersion(service) >= 2) {
            try {
              val res = service.manageRuntimeHealth(actionJson)
              if (!res.isNullOrBlank()) {
                mirrorLkgSnapshot(res)
                promise.resolve(res)
                return@execute
              }
            } catch (_: Throwable) {
              // Fall back to local lkg.json on legacy plugin or Binder error.
            }
          }
        }
        promise.resolve(handleLocalRuntimeHealth(actionJson))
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
        // Fall through to app details settings.
      } catch (_: Exception) {
        // Fall through to app details settings.
      }

      val fallbackIntent = Intent(
        Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
        Uri.parse("package:${reactContext.packageName}"),
      ).apply {
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }
      reactContext.startActivity(fallbackIntent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.resolve(false)
    }
  }

  @ReactMethod
  fun getSandboxStatus(promise: Promise) {
    ioExecutor.execute {
      try {
        ensureWorkspaceInitialized()
        val primaryAbi = Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown"
        val supportedAbis = WritableNativeArray().apply {
          Build.SUPPORTED_ABIS.forEach { pushString(it) }
        }
        val pluginInfo = inspectPluginPackage()
        val envJson = readOrCreateEnvJson()

        var bound = false
        var rootfsReady = false
        var resolvedPluginVersion = pluginInfo.versionName
        var aidlVersion = if (pluginInfo.installed) 1 else 0
        var capabilities: List<String> = emptyList()
        var activeWorkspaceId = localWorkspaceFallback.getActiveWorkspaceId()

        if (pluginInfo.installed) {
          val service = ensureBoundService(timeoutMs = 2000L)
          if (service != null) {
            bound = true
            try {
              val info = JSONObject(service.getPluginInfo())
              rootfsReady = info.optBoolean("rootfsReady", false)
              val ver = info.optString("version", "").ifBlank { null }
              if (ver != null) resolvedPluginVersion = ver
              aidlVersion = info.optInt("aidlVersion", 1).coerceAtLeast(1)
              cachedAidlVersion = aidlVersion
              capabilities = parseCapabilities(info.optJSONArray("capabilities"))
              val pluginActiveWs = info.optString("activeWorkspaceId", "").ifBlank { null }
              if (pluginActiveWs != null) activeWorkspaceId = pluginActiveWs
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
            } catch (_: Exception) {
            }
          }
        }

        val capabilitiesArray = WritableNativeArray().apply {
          capabilities.forEach { pushString(it) }
        }

        val result = WritableNativeMap().apply {
          putString("primaryAbi", primaryAbi)
          putArray("supportedAbis", supportedAbis)
          putBoolean("isEmulatorAbi", primaryAbi == "x86_64" || primaryAbi == "x86")
          putString("pluginPackage", PLUGIN_PACKAGE_NAME)
          putBoolean("pluginInstalled", pluginInfo.installed)
          putBoolean("pluginBound", bound)
          putBoolean("rootfsReady", rootfsReady)
          if (resolvedPluginVersion != null) {
            putString("pluginVersion", resolvedPluginVersion)
          } else {
            putNull("pluginVersion")
          }
          putInt("aidlVersion", aidlVersion)
          putArray("capabilities", capabilitiesArray)
          putString("activeWorkspaceId", activeWorkspaceId)
          putString("workspacePath", workspaceDir.canonicalPath)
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
      val workspaceRootPath = workspaceDir.canonicalPath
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
      val content = target.readText(Charsets.UTF_8)
      promise.resolve(content)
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
      val target = resolveWorkspacePath(relPath)
      if (target.canonicalPath == workspaceDir.canonicalPath) {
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
        .removePrefix(workspaceDir.canonicalPath + File.separator)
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
        val primaryAbi = Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown"
        val pluginInfo = inspectPluginPackage()

        if (!pluginInfo.installed) {
          val result = WritableNativeMap().apply {
            putString("status", "plugin_not_installed")
            putInt("exitCode", -1)
            putString("stdout", "")
            putString(
              "stderr",
              "未安装 Mini-Linux 插件 APK（$PLUGIN_PACKAGE_NAME），请在「Linux 沙盒」页面完成安装引导。",
            )
            putString("pluginPackage", PLUGIN_PACKAGE_NAME)
            putString("primaryAbi", primaryAbi)
            putString("cwd", safeWorkspace)
          }
          promise.resolve(result)
          return@execute
        }

        val service = ensureBoundService()
        if (service == null) {
          val result = WritableNativeMap().apply {
            putString("status", "error")
            putInt("exitCode", -1)
            putString("stdout", "")
            putString("stderr", "无法绑定 Mini-Linux 插件 AIDL 服务。")
            putString("pluginPackage", PLUGIN_PACKAGE_NAME)
            putString("primaryAbi", primaryAbi)
            putString("cwd", safeWorkspace)
          }
          promise.resolve(result)
          return@execute
        }

        val requestId = "exec-${UUID.randomUUID()}"
        val execMap = runAidlCommand(service, requestId, normalizedCommand, safeWorkspace)
        execMap.putString("pluginPackage", PLUGIN_PACKAGE_NAME)
        execMap.putString("primaryAbi", primaryAbi)
        execMap.putString("cwd", safeWorkspace)
        promise.resolve(execMap)
      } catch (e: SecurityException) {
        promise.reject("PATH_TRAVERSAL", e.message ?: "Path traversal blocked", e)
      } catch (e: Exception) {
        promise.reject("EXEC_PLUGIN_ERROR", e.message ?: "Failed to execute in plugin", e)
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

  private fun runAidlCommand(
    service: IJarvisMiniLinuxService,
    requestId: String,
    command: String,
    workspaceName: String,
  ): WritableNativeMap {
    val stdoutBuf = StringBuilder()
    val stderrBuf = StringBuilder()
    val doneLatch = CountDownLatch(1)
    val completed = AtomicBoolean(false)
    var finalExitCode = -1
    var finalError: String? = null

    activeRequestId.set(requestId)
    val callback = object : IMiniLinuxCallback.Stub() {
      override fun onLog(cbRequestId: String?, stream: String?, chunk: String?) {
        val text = chunk ?: ""
        val normalizedStream = if (stream == "stderr") "stderr" else "stdout"
        if (normalizedStream == "stderr") {
          stderrBuf.append(text)
        } else {
          stdoutBuf.append(text)
        }
        emitSandboxEvent(
          type = normalizedStream,
          requestId = cbRequestId ?: requestId,
          stream = normalizedStream,
          chunk = text,
        )
      }

      override fun onComplete(cbRequestId: String?, exitCode: Int, errorMessage: String?) {
        finalExitCode = exitCode
        finalError = errorMessage
        activeRequestId.compareAndSet(requestId, null)
        emitSandboxEvent(
          type = "complete",
          requestId = cbRequestId ?: requestId,
          exitCode = exitCode,
          errorMessage = errorMessage,
        )
        if (completed.compareAndSet(false, true)) {
          doneLatch.countDown()
        }
      }
    }

    service.execCommand(requestId, command, workspaceName, DEFAULT_EXEC_TIMEOUT_MS, null, callback)
    val finished = doneLatch.await(310, TimeUnit.SECONDS)
    activeRequestId.compareAndSet(requestId, null)

    if (!finished) {
      try {
        service.cancelCommand(requestId)
      } catch (_: Exception) {
      }
      if (stderrBuf.isNotEmpty()) stderrBuf.append('\n')
      stderrBuf.append("Command timed out waiting for plugin response.")
      finalExitCode = -1
    } else if (finalExitCode != 0 && !finalError.isNullOrBlank() && stderrBuf.isEmpty()) {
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

  private fun ensureBoundService(timeoutMs: Long = 5000L): IJarvisMiniLinuxService? {
    val existing = boundService
    if (existing != null && existing.asBinder().isBinderAlive) {
      return existing
    }
    synchronized(bindLock) {
      val recheck = boundService
      if (recheck != null && recheck.asBinder().isBinderAlive) {
        return recheck
      }
      val latch = CountDownLatch(1)
      pendingBindLatch = latch
      val intent = Intent(PLUGIN_SERVICE_ACTION).apply {
        setPackage(PLUGIN_PACKAGE_NAME)
        component = ComponentName(PLUGIN_PACKAGE_NAME, PLUGIN_SERVICE_CLASS)
      }
      val bindRequested = try {
        reactContext.bindService(intent, pluginConnection, Context.BIND_AUTO_CREATE)
      } catch (_: Exception) {
        false
      }
      if (!bindRequested) {
        pendingBindLatch = null
        return null
      }
      try {
        latch.await(timeoutMs, TimeUnit.MILLISECONDS)
      } catch (_: InterruptedException) {
      } finally {
        pendingBindLatch = null
      }
      return boundService?.takeIf { it.asBinder().isBinderAlive }
    }
  }

  private fun unbindPluginService() {
    synchronized(bindLock) {
      if (serviceBoundFlag || boundService != null) {
        try {
          reactContext.unbindService(pluginConnection)
        } catch (_: Exception) {
        }
      }
      boundService = null
      serviceBoundFlag = false
      pendingBindLatch?.countDown()
      pendingBindLatch = null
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

  private fun emitDisconnectedEvent(reason: String) {
    if (!reactContext.hasActiveReactInstance()) return
    val payload: WritableMap = Arguments.createMap().apply {
      putString("reason", reason)
    }
    reactContext
      .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
      .emit(SANDBOX_DISCONNECTED_EVENT_NAME, payload)
  }

  private fun resolveAidlVersion(service: IJarvisMiniLinuxService): Int {
    val cached = cachedAidlVersion
    if (cached > 0) return cached
    return try {
      val info = JSONObject(service.getPluginInfo())
      val ver = info.optInt("aidlVersion", 1).coerceAtLeast(1)
      cachedAidlVersion = ver
      ver
    } catch (_: Exception) {
      1
    }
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

  private fun shellQuote(value: String): String {
    return "'" + value.replace("'", "'\"'\"'") + "'"
  }

  private fun mirrorLkgSnapshot(rawJson: String) {
    synchronized(lkgLock) {
      try {
        val obj = JSONObject(rawJson)
        sandboxRoot.mkdirs()
        lkgFile.writeText(obj.toString(2), Charsets.UTF_8)
      } catch (_: Exception) {
        // Ignore malformed payloads
      }
    }
  }

  private fun handleLocalRuntimeHealth(actionJson: String): String = synchronized(lkgLock) {
    val req = try {
      if (actionJson.isBlank()) JSONObject() else JSONObject(actionJson)
    } catch (_: Exception) {
      JSONObject()
    }
    val action = req.optString("action", "status").trim().lowercase()
    val current = readOrCreateLocalLkgLocked()
    when (action) {
      "recover_retry" -> {
        current.put("runtimeState", "PROBATION")
        current.put("currentBootStartedAt", System.currentTimeMillis())
        current.put("isCurrentBootStable", false)
        lkgFile.writeText(current.toString(2), Charsets.UTF_8)
      }
      "recover_rebuild" -> {
        current.put("runtimeState", "PROBATION")
        current.put("consecutiveCrashes", 0)
        current.put("currentBootStartedAt", System.currentTimeMillis())
        current.put("isCurrentBootStable", false)
        lkgFile.writeText(current.toString(2), Charsets.UTF_8)
      }
    }
    current.toString()
  }

  private fun readOrCreateLocalLkgLocked(): JSONObject {
    if (lkgFile.exists()) {
      try {
        return JSONObject(lkgFile.readText(Charsets.UTF_8))
      } catch (_: Exception) {
      }
    }
    val fresh = JSONObject().apply {
      put("schemaVersion", 1)
      put("runtimeState", "NORMAL")
      put("consecutiveCrashes", 0)
      put("currentBootStartedAt", JSONObject.NULL)
      put("stabilityWindowMs", 120_000)
      put("isCurrentBootStable", true)
      put("lastKnownGood", JSONObject.NULL)
      put("lastFailureReason", JSONObject.NULL)
      put("lastFailureAt", JSONObject.NULL)
    }
    sandboxRoot.mkdirs()
    lkgFile.writeText(fresh.toString(2), Charsets.UTF_8)
    return fresh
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
    if (!sandboxRoot.exists()) {
      sandboxRoot.mkdirs()
    }
    if (!workspaceDir.exists()) {
      workspaceDir.mkdirs()
    }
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
    val workspaceCanonical = workspaceDir.canonicalFile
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

  private data class PluginInstallInfo(
    val installed: Boolean,
    val versionName: String?,
  )

  private fun inspectPluginPackage(): PluginInstallInfo {
    return try {
      val pm = reactContext.packageManager
      val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(PLUGIN_PACKAGE_NAME, PackageManager.PackageInfoFlags.of(0))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(PLUGIN_PACKAGE_NAME, 0)
      }
      PluginInstallInfo(installed = true, versionName = info.versionName)
    } catch (_: PackageManager.NameNotFoundException) {
      PluginInstallInfo(installed = false, versionName = null)
    } catch (_: Exception) {
      PluginInstallInfo(installed = false, versionName = null)
    }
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
    const val PLUGIN_PACKAGE_NAME = "cn.trumpcard.jarvis.minilinux"
    const val PLUGIN_SERVICE_CLASS = "cn.trumpcard.jarvis.minilinux.MiniLinuxService"
    const val PLUGIN_SERVICE_ACTION = "cn.trumpcard.jarvis.minilinux.ACTION_MINILINUX_SERVICE"
    const val SANDBOX_EVENT_NAME = "JarvisSandboxEvent"
    const val SANDBOX_DISCONNECTED_EVENT_NAME = "JarvisSandboxDisconnected"
    private const val DEFAULT_EXEC_TIMEOUT_MS = 60_000
    private const val MAX_READ_BYTES = 1024 * 1024L
    private const val EXPORT_CHUNK_BYTES = 64 * 1024
    private const val MAX_EXPORT_CHUNKS = 512
  }
}
