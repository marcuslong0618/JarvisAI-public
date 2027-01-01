package com.jarvisai.app.sandbox

import android.os.Build
import org.json.JSONObject
import java.io.File
import java.nio.charset.StandardCharsets
import java.util.Locale

/**
 * Tracks runtime boot stability, Last-Known-Good (LKG) metadata, and Safe Mode recovery.
 *
 * Persists `lkg.json` directly under `<filesDir>/lkg.json` (OUTSIDE `rootfs/`),
 * so rootfs rebuilds never erase health history or workspace data.
 */
class RuntimeHealthManager(
    private val filesDir: File,
    private val pluginVersion: String = "3.2.0",
    private val abiProvider: () -> String = { Build.SUPPORTED_ABIS.firstOrNull() ?: "unknown" },
    private val clock: () -> Long = { System.currentTimeMillis() }
) {

    enum class HealthState {
        NORMAL,
        STARTING,
        PROBATION,
        SAFE_MODE
    }

    data class LkgSnapshot(
        val pluginVersion: String,
        val abi: String,
        val verifiedAt: Long,
        val tools: Map<String, String>,
        val bootStatus: String = "healthy"
    )

    private val lkgFile = File(filesDir, LKG_FILE_NAME)
    private val lock = Any()

    private var state: HealthState = HealthState.NORMAL
    private var consecutiveCrashes: Int = 0
    private var currentBootStartedAt: Long = 0L
    private var isCurrentBootStable: Boolean = false
    private var lastKnownGood: LkgSnapshot? = null
    private var lastFailureReason: String? = null
    private var lastFailureAt: Long? = null

    init {
        synchronized(lock) {
            loadStateLocked()
        }
    }

    fun getState(): HealthState = synchronized(lock) { state }

    fun isSafeMode(): Boolean = synchronized(lock) { state == HealthState.SAFE_MODE }

    fun getConsecutiveCrashes(): Int = synchronized(lock) { consecutiveCrashes }

    fun isCurrentBootStable(): Boolean = synchronized(lock) { isCurrentBootStable }

    fun getLastKnownGood(): LkgSnapshot? = synchronized(lock) { lastKnownGood }

    fun recordBootStart() = synchronized(lock) {
        if (state == HealthState.SAFE_MODE) {
            return
        }
        state = if (state == HealthState.PROBATION) {
            HealthState.PROBATION
        } else {
            HealthState.STARTING
        }
        currentBootStartedAt = clock()
        isCurrentBootStable = false
        saveStateLocked()
    }

    fun evaluateStability(toolsSnapshot: Map<String, String>): Boolean = synchronized(lock) {
        if (state == HealthState.SAFE_MODE) {
            return false
        }
        val now = clock()
        if (currentBootStartedAt <= 0L) {
            currentBootStartedAt = now
            saveStateLocked()
            return false
        }
        if (now - currentBootStartedAt >= STABILITY_WINDOW_MS) {
            state = HealthState.NORMAL
            consecutiveCrashes = 0
            isCurrentBootStable = true
            lastKnownGood = LkgSnapshot(
                pluginVersion = pluginVersion,
                abi = abiProvider(),
                verifiedAt = now,
                tools = linkedMapOf(
                    "python3" to (toolsSnapshot["python3"] ?: ""),
                    "node" to (toolsSnapshot["node"] ?: ""),
                    "git" to (toolsSnapshot["git"] ?: "")
                ),
                bootStatus = "healthy"
            )
            saveStateLocked()
            return true
        }
        return false
    }

    fun recordCrash(reason: String) = synchronized(lock) {
        consecutiveCrashes++
        lastFailureReason = reason.ifBlank { "Unknown runtime crash" }
        lastFailureAt = clock()
        isCurrentBootStable = false
        if (consecutiveCrashes >= SAFE_MODE_CRASH_THRESHOLD) {
            state = HealthState.SAFE_MODE
        }
        saveStateLocked()
    }

    fun recoverRetry() = synchronized(lock) {
        state = HealthState.PROBATION
        currentBootStartedAt = clock()
        isCurrentBootStable = false
        saveStateLocked()
    }

    fun recoverRebuild(rebuildFn: () -> Boolean): Boolean {
        val rebuilt = try {
            rebuildFn()
        } catch (e: Exception) {
            recordCrash("Rootfs rebuild threw ${e.javaClass.simpleName}: ${e.message}")
            return false
        }

        synchronized(lock) {
            if (rebuilt) {
                state = HealthState.PROBATION
                consecutiveCrashes = 0
                currentBootStartedAt = clock()
                isCurrentBootStable = false
                saveStateLocked()
                return true
            } else {
                consecutiveCrashes++
                lastFailureReason = "Rootfs rebuild failed"
                lastFailureAt = clock()
                isCurrentBootStable = false
                state = HealthState.SAFE_MODE
                saveStateLocked()
                return false
            }
        }
    }

    fun toStatusJson(): JSONObject = synchronized(lock) {
        val now = clock()
        val uptimeMs = if (currentBootStartedAt > 0L) (now - currentBootStartedAt).coerceAtLeast(0L) else 0L
        JSONObject().apply {
            put("state", state.name)
            put("consecutiveCrashes", consecutiveCrashes)
            put("currentBootStartedAt", currentBootStartedAt)
            put("isCurrentBootStable", isCurrentBootStable)
            put("stabilityWindowMs", STABILITY_WINDOW_MS)
            put("uptimeMs", uptimeMs)
            put("lastFailureReason", lastFailureReason ?: JSONObject.NULL)
            put("lastFailureAt", lastFailureAt ?: JSONObject.NULL)
            put("lastKnownGood", lastKnownGood?.let { lkgToJson(it) } ?: JSONObject.NULL)
        }
    }

    fun handleActionJson(
        actionJson: String,
        toolsProvider: () -> Map<String, String> = { emptyMap() },
        rebuildFn: () -> Boolean = { false }
    ): String {
        return try {
            val req = JSONObject(actionJson)
            val action = req.optString("action", "").trim().lowercase(Locale.ROOT)
            when (action) {
                "status" -> {
                    JSONObject().apply {
                        put("ok", true)
                        put("action", "status")
                        put("health", toStatusJson())
                    }.toString()
                }
                "recover_retry" -> {
                    recoverRetry()
                    JSONObject().apply {
                        put("ok", true)
                        put("action", "recover_retry")
                        put("health", toStatusJson())
                    }.toString()
                }
                "recover_rebuild" -> {
                    val ok = recoverRebuild(rebuildFn)
                    JSONObject().apply {
                        put("ok", ok)
                        put("action", "recover_rebuild")
                        put("health", toStatusJson())
                        if (!ok) {
                            put("error", lastFailureReason ?: "Rootfs rebuild failed")
                        }
                    }.toString()
                }
                "evaluate_stability" -> {
                    val promoted = evaluateStability(toolsProvider())
                    JSONObject().apply {
                        put("ok", true)
                        put("action", "evaluate_stability")
                        put("promoted", promoted)
                        put("health", toStatusJson())
                    }.toString()
                }
                else -> errorJson("Unsupported runtime health action: '$action'")
            }
        } catch (e: Exception) {
            errorJson(e.message ?: "Runtime health action failed")
        }
    }

    private fun lkgToJson(lkg: LkgSnapshot): JSONObject {
        val toolsObj = JSONObject().apply {
            put("python3", lkg.tools["python3"] ?: "")
            put("node", lkg.tools["node"] ?: "")
            put("git", lkg.tools["git"] ?: "")
        }
        return JSONObject().apply {
            put("pluginVersion", lkg.pluginVersion)
            put("abi", lkg.abi)
            put("verifiedAt", lkg.verifiedAt)
            put("tools", toolsObj)
            put("bootStatus", lkg.bootStatus)
        }
    }

    private fun loadStateLocked() {
        if (!lkgFile.isFile) return
        try {
            val obj = JSONObject(lkgFile.readText(StandardCharsets.UTF_8))
            val stateName = obj.optString("state", HealthState.NORMAL.name)
            state = try {
                HealthState.valueOf(stateName)
            } catch (_: Exception) {
                HealthState.NORMAL
            }
            consecutiveCrashes = obj.optInt("consecutiveCrashes", 0).coerceAtLeast(0)
            currentBootStartedAt = obj.optLong("currentBootStartedAt", 0L).coerceAtLeast(0L)
            isCurrentBootStable = obj.optBoolean("isCurrentBootStable", false)
            lastFailureReason = if (obj.isNull("lastFailureReason")) {
                null
            } else {
                obj.optString("lastFailureReason", "").ifEmpty { null }
            }
            lastFailureAt = if (obj.isNull("lastFailureAt")) null else obj.optLong("lastFailureAt")

            val lkgObj = obj.optJSONObject("lastKnownGood")
            lastKnownGood = if (lkgObj != null) {
                val toolsObj = lkgObj.optJSONObject("tools")
                LkgSnapshot(
                    pluginVersion = lkgObj.optString("pluginVersion", ""),
                    abi = lkgObj.optString("abi", ""),
                    verifiedAt = lkgObj.optLong("verifiedAt", 0L),
                    tools = linkedMapOf(
                        "python3" to (toolsObj?.optString("python3", "") ?: ""),
                        "node" to (toolsObj?.optString("node", "") ?: ""),
                        "git" to (toolsObj?.optString("git", "") ?: "")
                    ),
                    bootStatus = lkgObj.optString("bootStatus", "healthy")
                )
            } else {
                null
            }
        } catch (_: Exception) {
            state = HealthState.NORMAL
            consecutiveCrashes = 0
        }
    }

    private fun saveStateLocked() {
        filesDir.mkdirs()
        val obj = JSONObject().apply {
            put("state", state.name)
            put("consecutiveCrashes", consecutiveCrashes)
            put("currentBootStartedAt", currentBootStartedAt)
            put("isCurrentBootStable", isCurrentBootStable)
            put("lastFailureReason", lastFailureReason ?: JSONObject.NULL)
            put("lastFailureAt", lastFailureAt ?: JSONObject.NULL)
            put("lastKnownGood", lastKnownGood?.let { lkgToJson(it) } ?: JSONObject.NULL)
        }
        val tmp = File(filesDir, "$LKG_FILE_NAME.tmp")
        tmp.writeText(obj.toString(2), StandardCharsets.UTF_8)
        if (!tmp.renameTo(lkgFile)) {
            lkgFile.writeText(obj.toString(2), StandardCharsets.UTF_8)
            tmp.delete()
        }
    }

    private fun errorJson(message: String): String {
        return JSONObject().apply {
            put("ok", false)
            put("error", message)
        }.toString()
    }

    companion object {
        const val LKG_FILE_NAME = "lkg.json"
        const val STABILITY_WINDOW_MS = 120_000L
        const val SAFE_MODE_CRASH_THRESHOLD = 2
    }
}
