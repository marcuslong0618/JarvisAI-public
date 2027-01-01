package com.jarvisai.app.sandbox

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.charset.StandardCharsets
import java.util.Locale

/**
 * Manages isolated workspaces under `<filesDir>/workspaces` with metadata persisted
 * outside workspace directories in `<filesDir>/workspaces_meta.json`.
 */
class WorkspaceManager(private val filesDir: File) {

    private val workspacesRoot = File(filesDir, WORKSPACES_DIR_NAME)
    private val metaFile = File(filesDir, META_FILE_NAME)
    private val lock = Any()

    private data class WorkspaceRecord(
        val id: String,
        var name: String,
        val createdAt: Long,
        var updatedAt: Long
    )

    private var activeWorkspaceId: String = DEFAULT_WORKSPACE_ID
    private val records = LinkedHashMap<String, WorkspaceRecord>()

    init {
        synchronized(lock) {
            workspacesRoot.mkdirs()
            loadMetadataLocked()
            ensureDefaultWorkspaceLocked()
            saveMetadataLocked()
        }
    }

    fun getWorkspacesRoot(): File = workspacesRoot

    fun getActiveWorkspaceId(): String = synchronized(lock) {
        ensureDefaultWorkspaceLocked()
        activeWorkspaceId
    }

    fun resolveWorkspace(workspaceIdOrName: String?): Pair<String, File> = synchronized(lock) {
        ensureDefaultWorkspaceLocked()
        val key = workspaceIdOrName?.trim().orEmpty()
        val record = if (key.isEmpty()) {
            records[activeWorkspaceId] ?: records[DEFAULT_WORKSPACE_ID]!!
        } else {
            findRecordLocked(key)
                ?: throw IllegalArgumentException("Workspace not found: $key")
        }
        val dir = workspaceDirForId(record.id)
        dir.mkdirs()
        record.id to dir
    }

    fun touchWorkspace(workspaceId: String) = synchronized(lock) {
        val record = records[workspaceId] ?: return
        record.updatedAt = System.currentTimeMillis()
        saveMetadataLocked()
    }

    fun handleActionJson(
        actionJson: String,
        isWorkspaceBusy: (String) -> Boolean = { false }
    ): String {
        return try {
            val req = JSONObject(actionJson)
            val action = req.optString("action", "").trim().lowercase(Locale.ROOT)
            when (action) {
                "list" -> handleList()
                "create" -> handleCreate(req)
                "switch" -> handleSwitch(req)
                "rename" -> handleRename(req)
                "delete" -> handleDelete(req, isWorkspaceBusy)
                else -> errorJson("Unsupported workspace action: '$action'")
            }
        } catch (e: Exception) {
            errorJson(e.message ?: "Workspace action failed")
        }
    }

    private fun handleList(): String = synchronized(lock) {
        ensureDefaultWorkspaceLocked()
        val array = JSONArray()
        for (record in records.values) {
            array.put(toWorkspaceJsonLocked(record))
        }
        JSONObject().apply {
            put("ok", true)
            put("activeWorkspaceId", activeWorkspaceId)
            put("workspaces", array)
        }.toString()
    }

    private fun handleCreate(req: JSONObject): String = synchronized(lock) {
        ensureDefaultWorkspaceLocked()
        val rawName = req.optString("name", "").trim()
        val validName = validateDisplayName(rawName)
        val requestedId = req.optString("id", "").trim()
        val validId = if (requestedId.isNotEmpty()) {
            validateWorkspaceId(requestedId)
        } else {
            generateUniqueIdLocked(validName)
        }

        if (records.containsKey(validId)) {
            return errorJson("Workspace with id '$validId' already exists")
        }

        val dir = workspaceDirForId(validId)
        verifyInsideWorkspacesRoot(dir)
        dir.mkdirs()

        val now = System.currentTimeMillis()
        val record = WorkspaceRecord(
            id = validId,
            name = validName,
            createdAt = now,
            updatedAt = now
        )
        records[validId] = record
        saveMetadataLocked()

        JSONObject().apply {
            put("ok", true)
            put("activeWorkspaceId", activeWorkspaceId)
            put("workspace", toWorkspaceJsonLocked(record))
        }.toString()
    }

    private fun handleSwitch(req: JSONObject): String = synchronized(lock) {
        ensureDefaultWorkspaceLocked()
        val targetKey = req.optString("id", "").trim().ifEmpty {
            req.optString("name", "").trim()
        }
        if (targetKey.isEmpty()) {
            return errorJson("id is required for switch")
        }
        validateNotPathInjection(targetKey, "id")

        val record = findRecordLocked(targetKey)
            ?: return errorJson("Workspace not found: $targetKey")

        activeWorkspaceId = record.id
        record.updatedAt = System.currentTimeMillis()
        workspaceDirForId(record.id).mkdirs()
        saveMetadataLocked()

        JSONObject().apply {
            put("ok", true)
            put("activeWorkspaceId", activeWorkspaceId)
            put("workspace", toWorkspaceJsonLocked(record))
        }.toString()
    }

    private fun handleRename(req: JSONObject): String = synchronized(lock) {
        ensureDefaultWorkspaceLocked()
        val targetId = req.optString("id", "").trim()
        if (targetId.isEmpty()) {
            return errorJson("id is required for rename")
        }
        validateNotPathInjection(targetId, "id")
        val newName = validateDisplayName(req.optString("newName", "").trim())

        val record = findRecordLocked(targetId)
            ?: return errorJson("Workspace not found: $targetId")

        record.name = newName
        record.updatedAt = System.currentTimeMillis()
        saveMetadataLocked()

        JSONObject().apply {
            put("ok", true)
            put("activeWorkspaceId", activeWorkspaceId)
            put("workspace", toWorkspaceJsonLocked(record))
        }.toString()
    }

    private fun handleDelete(
        req: JSONObject,
        isWorkspaceBusy: (String) -> Boolean
    ): String = synchronized(lock) {
        ensureDefaultWorkspaceLocked()
        val targetId = req.optString("id", "").trim()
        if (targetId.isEmpty()) {
            return errorJson("id is required for delete")
        }
        validateNotPathInjection(targetId, "id")

        val record = findRecordLocked(targetId)
            ?: return errorJson("Workspace not found: $targetId")

        if (records.size <= 1) {
            return errorJson("Cannot delete the last remaining workspace")
        }
        if (isWorkspaceBusy(record.id)) {
            return errorJson("Workspace '${record.id}' is currently busy with a running command")
        }

        val dir = workspaceDirForId(record.id)
        verifyInsideWorkspacesRoot(dir)
        if (dir.exists()) {
            val deleted = dir.deleteRecursively()
            if (!deleted && dir.exists()) {
                return errorJson("Failed to delete workspace directory for '${record.id}'")
            }
        }

        records.remove(record.id)
        if (activeWorkspaceId == record.id) {
            activeWorkspaceId = if (records.containsKey(DEFAULT_WORKSPACE_ID)) {
                DEFAULT_WORKSPACE_ID
            } else {
                records.keys.first()
            }
        }
        saveMetadataLocked()

        JSONObject().apply {
            put("ok", true)
            put("deletedId", record.id)
            put("activeWorkspaceId", activeWorkspaceId)
        }.toString()
    }

    private fun findRecordLocked(idOrName: String): WorkspaceRecord? {
        records[idOrName]?.let { return it }
        return records.values.firstOrNull { it.name == idOrName }
            ?: records.values.firstOrNull { it.name.equals(idOrName, ignoreCase = true) }
    }

    private fun ensureDefaultWorkspaceLocked() {
        workspacesRoot.mkdirs()
        if (records.isEmpty()) {
            val now = System.currentTimeMillis()
            records[DEFAULT_WORKSPACE_ID] = WorkspaceRecord(
                id = DEFAULT_WORKSPACE_ID,
                name = DEFAULT_WORKSPACE_NAME,
                createdAt = now,
                updatedAt = now
            )
            activeWorkspaceId = DEFAULT_WORKSPACE_ID
        }
        if (!records.containsKey(activeWorkspaceId)) {
            activeWorkspaceId = if (records.containsKey(DEFAULT_WORKSPACE_ID)) {
                DEFAULT_WORKSPACE_ID
            } else {
                records.keys.first()
            }
        }
        for (id in records.keys) {
            workspaceDirForId(id).mkdirs()
        }
    }

    private fun workspaceDirForId(id: String): File {
        validateWorkspaceId(id)
        return File(workspacesRoot, id)
    }

    private fun verifyInsideWorkspacesRoot(target: File) {
        val rootCanonical = workspacesRoot.canonicalFile
        val targetCanonical = target.canonicalFile
        val rootPrefix = if (rootCanonical.path.endsWith(File.separator)) {
            rootCanonical.path
        } else {
            "${rootCanonical.path}${File.separator}"
        }
        if (targetCanonical.path == rootCanonical.path || !targetCanonical.path.startsWith(rootPrefix)) {
            throw SecurityException("Workspace path escapes workspaces root: ${target.path}")
        }
    }

    private fun toWorkspaceJsonLocked(record: WorkspaceRecord): JSONObject {
        val dir = workspaceDirForId(record.id)
        val stats = calculateDirStats(dir)
        return JSONObject().apply {
            put("id", record.id)
            put("name", record.name)
            put("createdAt", record.createdAt)
            put("updatedAt", record.updatedAt)
            put("sizeBytes", stats.first)
            put("fileCount", stats.second)
            put("isActive", record.id == activeWorkspaceId)
        }
    }

    private fun calculateDirStats(dir: File): Pair<Long, Int> {
        if (!dir.exists() || !dir.isDirectory) return 0L to 0
        var totalBytes = 0L
        var fileCount = 0
        val stack = ArrayDeque<File>()
        stack.add(dir)
        while (stack.isNotEmpty()) {
            val current = stack.removeLast()
            val children = current.listFiles() ?: continue
            for (child in children) {
                if (child.isDirectory) {
                    stack.add(child)
                } else if (child.isFile) {
                    fileCount++
                    totalBytes += child.length()
                }
            }
        }
        return totalBytes to fileCount
    }

    private fun generateUniqueIdLocked(name: String): String {
        val slug = name.lowercase(Locale.ROOT)
            .replace(Regex("[^a-z0-9._-]+"), "-")
            .trim('-', '.', '_')
            .take(40)
            .ifEmpty { "ws" }
        val base = if (slug == "." || slug == "..") "ws" else slug
        if (!records.containsKey(base)) return base
        var suffix = 2
        while (records.containsKey("$base-$suffix")) {
            suffix++
        }
        return "$base-$suffix"
    }

    private fun loadMetadataLocked() {
        if (!metaFile.isFile) return
        try {
            val obj = JSONObject(metaFile.readText(StandardCharsets.UTF_8))
            val savedActive = obj.optString("activeWorkspaceId", DEFAULT_WORKSPACE_ID)
            val arr = obj.optJSONArray("workspaces")
            records.clear()
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val item = arr.optJSONObject(i) ?: continue
                    val id = item.optString("id", "").trim()
                    if (id.isEmpty()) continue
                    try {
                        validateWorkspaceId(id)
                    } catch (_: Exception) {
                        continue
                    }
                    val name = item.optString("name", id).trim().ifEmpty { id }
                    val createdAt = item.optLong("createdAt", System.currentTimeMillis())
                    val updatedAt = item.optLong("updatedAt", createdAt)
                    records[id] = WorkspaceRecord(id, name, createdAt, updatedAt)
                }
            }
            activeWorkspaceId = savedActive
        } catch (_: Exception) {
            records.clear()
            activeWorkspaceId = DEFAULT_WORKSPACE_ID
        }
    }

    private fun saveMetadataLocked() {
        filesDir.mkdirs()
        val arr = JSONArray()
        for (record in records.values) {
            arr.put(JSONObject().apply {
                put("id", record.id)
                put("name", record.name)
                put("createdAt", record.createdAt)
                put("updatedAt", record.updatedAt)
            })
        }
        val root = JSONObject().apply {
            put("version", 1)
            put("activeWorkspaceId", activeWorkspaceId)
            put("workspaces", arr)
        }
        val tmp = File(filesDir, "$META_FILE_NAME.tmp")
        tmp.writeText(root.toString(2), StandardCharsets.UTF_8)
        if (!tmp.renameTo(metaFile)) {
            metaFile.writeText(root.toString(2), StandardCharsets.UTF_8)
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
        const val WORKSPACES_DIR_NAME = "workspaces"
        const val META_FILE_NAME = "workspaces_meta.json"
        const val DEFAULT_WORKSPACE_ID = "default"
        const val DEFAULT_WORKSPACE_NAME = "Default"
        const val MAX_ID_LENGTH = 64
        const val MAX_NAME_LENGTH = 128

        private val VALID_ID_REGEX = Regex("^[a-zA-Z0-9._-]+$")

        fun validateWorkspaceId(id: String): String {
            val trimmed = id.trim()
            if (trimmed.isEmpty()) {
                throw IllegalArgumentException("Workspace id must not be blank")
            }
            validateNotPathInjection(trimmed, "id")
            if (trimmed.length > MAX_ID_LENGTH) {
                throw IllegalArgumentException("Workspace id exceeds $MAX_ID_LENGTH characters")
            }
            if (trimmed == "." || trimmed == ".." || !VALID_ID_REGEX.matches(trimmed)) {
                throw IllegalArgumentException("Workspace id contains invalid characters: '$trimmed'")
            }
            return trimmed
        }

        fun validateDisplayName(name: String): String {
            val trimmed = name.trim()
            if (trimmed.isEmpty()) {
                throw IllegalArgumentException("Workspace name must not be blank")
            }
            validateNotPathInjection(trimmed, "name")
            if (trimmed.length > MAX_NAME_LENGTH) {
                throw IllegalArgumentException("Workspace name exceeds $MAX_NAME_LENGTH characters")
            }
            return trimmed
        }

        private fun validateNotPathInjection(value: String, field: String) {
            if (value.contains('\u0000')) {
                throw IllegalArgumentException("Workspace $field contains null byte")
            }
            if (value.contains('/') || value.contains('\\') || value.contains("..")) {
                throw IllegalArgumentException("Workspace $field contains forbidden path characters")
            }
        }
    }
}
