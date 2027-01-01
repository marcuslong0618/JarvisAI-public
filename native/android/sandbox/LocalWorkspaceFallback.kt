package com.jarvisai.app.sandbox

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.util.UUID

/**
 * Local fallback for multi-workspace CRUD and file operations when the
 * Mini-Linux plugin APK is not installed or is on legacy AIDL v1 (v0.1.0).
 *
 * Storage layout:
 * - `<sandboxRoot>/workspaces/<workspaceId>/...`
 * - `<sandboxRoot>/workspaces_meta.json`
 *
 * Every filesystem access enforces canonical path-traversal checks.
 */
class LocalWorkspaceFallback(
  private val sandboxRoot: File,
) {

  private val workspacesRoot: File
    get() = File(sandboxRoot, "workspaces").apply { mkdirs() }

  private val metaFile: File
    get() = File(sandboxRoot, "workspaces_meta.json")

  private val lock = Any()

  fun getActiveWorkspaceId(): String = synchronized(lock) {
    val meta = loadOrInitMetaLocked()
    meta.optString("activeWorkspaceId", DEFAULT_WORKSPACE_ID).ifBlank { DEFAULT_WORKSPACE_ID }
  }

  fun manageWorkspaces(actionJson: String): String = synchronized(lock) {
    try {
      val req = if (actionJson.isBlank()) JSONObject() else JSONObject(actionJson)
      val action = req.optString("action", "list").trim().lowercase()
      val meta = loadOrInitMetaLocked()
      var activeId = meta.optString("activeWorkspaceId", DEFAULT_WORKSPACE_ID).ifBlank {
        DEFAULT_WORKSPACE_ID
      }
      val list = meta.optJSONArray("workspaces") ?: JSONArray()

      when (action) {
        "list" -> {
          val enriched = buildWorkspacesArrayLocked(list, activeId)
          JSONObject().apply {
            put("ok", true)
            put("activeWorkspaceId", activeId)
            put("workspaces", enriched)
          }.toString()
        }

        "create" -> {
          val rawName = req.optString("name", "").trim()
          if (rawName.isEmpty()) {
            return@synchronized errorWorkspaceResponse(activeId, "工作区名称不能为空")
          }
          if (rawName.length > 64 || rawName.contains('/') || rawName.contains('\\') || rawName.contains("..")) {
            return@synchronized errorWorkspaceResponse(activeId, "工作区名称包含非法字符")
          }
          val id = generateUniqueWorkspaceIdLocked(rawName, list)
          val dir = resolveWorkspaceDirLocked(id)
          dir.mkdirs()

          val now = System.currentTimeMillis()
          val entry = JSONObject().apply {
            put("id", id)
            put("name", rawName)
            put("createdAt", now)
            put("updatedAt", now)
          }
          list.put(entry)
          meta.put("workspaces", list)
          saveMetaLocked(meta)

          val enriched = buildWorkspacesArrayLocked(list, activeId)
          val createdObj = findWorkspaceInArray(enriched, id)
          JSONObject().apply {
            put("ok", true)
            put("activeWorkspaceId", activeId)
            put("workspace", createdObj ?: JSONObject.NULL)
            put("workspaces", enriched)
          }.toString()
        }

        "switch" -> {
          val target = req.optString("id", "").trim().ifEmpty {
            req.optString("name", "").trim()
          }
          if (target.isEmpty()) {
            return@synchronized errorWorkspaceResponse(activeId, "必须指定要切换的工作区")
          }
          val found = findWorkspaceMetaLocked(list, target)
            ?: return@synchronized errorWorkspaceResponse(activeId, "工作区不存在: $target")
          activeId = found.optString("id", DEFAULT_WORKSPACE_ID)
          found.put("updatedAt", System.currentTimeMillis())
          meta.put("activeWorkspaceId", activeId)
          saveMetaLocked(meta)

          val enriched = buildWorkspacesArrayLocked(list, activeId)
          val activeObj = findWorkspaceInArray(enriched, activeId)
          JSONObject().apply {
            put("ok", true)
            put("activeWorkspaceId", activeId)
            put("workspace", activeObj ?: JSONObject.NULL)
            put("workspaces", enriched)
          }.toString()
        }

        "rename" -> {
          val id = req.optString("id", "").trim()
          val newName = req.optString("newName", "").trim()
          if (id.isEmpty() || newName.isEmpty()) {
            return@synchronized errorWorkspaceResponse(activeId, "工作区 ID 和新名称不能为空")
          }
          if (newName.length > 64 || newName.contains('/') || newName.contains('\\') || newName.contains("..")) {
            return@synchronized errorWorkspaceResponse(activeId, "工作区新名称包含非法字符")
          }
          val found = findWorkspaceMetaLocked(list, id)
            ?: return@synchronized errorWorkspaceResponse(activeId, "工作区不存在: $id")
          found.put("name", newName)
          found.put("updatedAt", System.currentTimeMillis())
          saveMetaLocked(meta)

          val enriched = buildWorkspacesArrayLocked(list, activeId)
          val renamedObj = findWorkspaceInArray(enriched, found.optString("id"))
          JSONObject().apply {
            put("ok", true)
            put("activeWorkspaceId", activeId)
            put("workspace", renamedObj ?: JSONObject.NULL)
            put("workspaces", enriched)
          }.toString()
        }

        "delete" -> {
          val id = req.optString("id", "").trim()
          if (id.isEmpty()) {
            return@synchronized errorWorkspaceResponse(activeId, "工作区 ID 不能为空")
          }
          if (id == DEFAULT_WORKSPACE_ID) {
            return@synchronized errorWorkspaceResponse(activeId, "默认工作区不可删除")
          }
          var removed = false
          val updatedList = JSONArray()
          for (i in 0 until list.length()) {
            val item = list.optJSONObject(i) ?: continue
            if (item.optString("id") == id) {
              removed = true
            } else {
              updatedList.put(item)
            }
          }
          if (!removed) {
            return@synchronized errorWorkspaceResponse(activeId, "工作区不存在: $id")
          }
          val dir = resolveWorkspaceDirLocked(id)
          if (dir.exists()) {
            dir.deleteRecursively()
          }
          if (activeId == id) {
            activeId = DEFAULT_WORKSPACE_ID
          }
          meta.put("activeWorkspaceId", activeId)
          meta.put("workspaces", updatedList)
          saveMetaLocked(meta)

          val enriched = buildWorkspacesArrayLocked(updatedList, activeId)
          JSONObject().apply {
            put("ok", true)
            put("activeWorkspaceId", activeId)
            put("workspaces", enriched)
          }.toString()
        }

        else -> errorWorkspaceResponse(activeId, "不支持的工作区操作: $action")
      }
    } catch (e: SecurityException) {
      errorWorkspaceResponse(DEFAULT_WORKSPACE_ID, e.message ?: "Path traversal blocked")
    } catch (e: Exception) {
      errorWorkspaceResponse(DEFAULT_WORKSPACE_ID, e.message ?: "Workspace operation failed")
    }
  }

  fun workspaceFileOp(opJson: String): String {
    return try {
      val req = if (opJson.isBlank()) JSONObject() else JSONObject(opJson)
      val action = req.optString("action", "").trim().lowercase()
      val workspaceId = sanitizeWorkspaceId(req.optString("workspaceId", DEFAULT_WORKSPACE_ID))
      val wsDir = synchronized(lock) {
        loadOrInitMetaLocked()
        resolveWorkspaceDirLocked(workspaceId).apply { mkdirs() }
      }

      when (action) {
        "list" -> handleList(wsDir, req)
        "read" -> handleRead(wsDir, req)
        "write" -> handleWrite(wsDir, req)
        "mkdir" -> handleMkdir(wsDir, req)
        "delete" -> handleDelete(wsDir, req)
        "rename" -> handleRename(wsDir, req)
        "search" -> handleSearch(wsDir, workspaceId, req)
        else -> errorOpResponse("不支持的文件操作: $action")
      }
    } catch (e: SecurityException) {
      errorOpResponse(e.message ?: "Path traversal blocked")
    } catch (e: Exception) {
      errorOpResponse(e.message ?: "File operation failed")
    }
  }

  /**
   * Resolves a readable file inside a workspace with strict canonical path checks.
   * Used by `exportWorkspaceFileToCache` when falling back to local storage.
   */
  fun resolveFileForExport(workspaceId: String?, relPath: String): File {
    val safeWsId = sanitizeWorkspaceId(workspaceId ?: DEFAULT_WORKSPACE_ID)
    val wsDir = synchronized(lock) {
      loadOrInitMetaLocked()
      resolveWorkspaceDirLocked(safeWsId).apply { mkdirs() }
    }
    val target = resolveSafePath(wsDir, relPath)
    if (!target.exists() || !target.isFile) {
      throw IllegalArgumentException("File does not exist: $relPath")
    }
    return target
  }

  private fun handleList(wsDir: File, req: JSONObject): String {
    val relPath = req.optString("path", "")
    val recursive = req.optBoolean("recursive", false)
    val maxDepth = req.optInt("maxDepth", 3).coerceIn(1, 8)
    val targetDir = resolveSafePath(wsDir, relPath)
    if (!targetDir.exists()) {
      return errorOpResponse("目录不存在: $relPath")
    }
    if (!targetDir.isDirectory) {
      return errorOpResponse("路径不是目录: $relPath")
    }
    val entries = listDirectoryEntries(wsDir.canonicalFile, targetDir, recursive, 0, maxDepth)
    return JSONObject().apply {
      put("ok", true)
      put("entries", entries)
    }.toString()
  }

  private fun listDirectoryEntries(
    wsRootCanonical: File,
    dir: File,
    recursive: Boolean,
    depth: Int,
    maxDepth: Int,
  ): JSONArray {
    val arr = JSONArray()
    val children = dir.listFiles()
      ?.sortedWith(compareBy<File>({ !it.isDirectory }, { it.name.lowercase() }))
      ?: emptyList()

    val rootPrefix = wsRootCanonical.path + File.separator
    for (child in children) {
      val canonical = try {
        child.canonicalFile
      } catch (_: Exception) {
        continue
      }
      if (canonical.path != wsRootCanonical.path && !canonical.path.startsWith(rootPrefix)) {
        continue
      }
      val relative = canonical.path.removePrefix(rootPrefix).replace(File.separatorChar, '/')
      val item = JSONObject().apply {
        put("name", child.name)
        put("path", relative)
        put("isDirectory", child.isDirectory)
        put("size", if (child.isFile) child.length() else 0L)
        put("modifiedAt", child.lastModified())
        if (child.isFile) {
          val ext = child.name.substringAfterLast('.', "")
          if (ext.isNotEmpty() && ext != child.name) {
            put("extension", ext.lowercase())
          }
        }
        if (recursive && child.isDirectory && depth + 1 < maxDepth) {
          put("children", listDirectoryEntries(wsRootCanonical, child, true, depth + 1, maxDepth))
        }
      }
      arr.put(item)
    }
    return arr
  }

  private fun handleRead(wsDir: File, req: JSONObject): String {
    val relPath = req.optString("path", "")
    if (relPath.trim().isEmpty()) {
      return errorOpResponse("文件路径不能为空")
    }
    val target = resolveSafePath(wsDir, relPath)
    if (!target.exists() || !target.isFile) {
      return errorOpResponse("文件不存在: $relPath")
    }

    val totalBytes = target.length()
    val readOnlyLargeFile = totalBytes > LARGE_FILE_READONLY_BYTES
    val maxBytes = req.optInt("maxBytes", DEFAULT_READ_CHUNK_BYTES)
      .coerceIn(1, MAX_READ_CHUNK_BYTES)
    val hasStartLine = req.has("startLine") && !req.isNull("startLine")
    val hasEndLine = req.has("endLine") && !req.isNull("endLine")
    val relative = toRelativePath(wsDir.canonicalFile, target.canonicalFile)

    if (hasStartLine || hasEndLine) {
      val requestedStart = if (hasStartLine) req.optInt("startLine", 1).coerceAtLeast(1) else 1
      val requestedEnd = if (hasEndLine) req.optInt("endLine", Int.MAX_VALUE).coerceAtLeast(requestedStart) else Int.MAX_VALUE

      val sb = StringBuilder()
      var totalLines = 0
      var bytesAccumulated = 0
      var capped = false

      target.bufferedReader(Charsets.UTF_8).use { reader ->
        var line = reader.readLine()
        while (line != null) {
          totalLines += 1
          if (totalLines in requestedStart..requestedEnd && !capped) {
            val piece = if (sb.isNotEmpty()) "\n$line" else line
            val pieceBytes = piece.toByteArray(Charsets.UTF_8).size
            if (bytesAccumulated + pieceBytes > maxBytes && sb.isNotEmpty()) {
              capped = true
            } else {
              sb.append(piece)
              bytesAccumulated += pieceBytes
            }
          }
          line = reader.readLine()
        }
      }

      val actualEnd = requestedEnd.coerceAtMost(totalLines.coerceAtLeast(1))
      val content = sb.toString()
      val readBytes = content.toByteArray(Charsets.UTF_8).size
      val truncated = requestedStart > 1 || actualEnd < totalLines || capped

      return JSONObject().apply {
        put("ok", true)
        put("path", relative)
        put("content", content)
        put("totalBytes", totalBytes)
        put("totalLines", totalLines)
        put("startLine", requestedStart)
        put("endLine", actualEnd)
        put("offsetBytes", 0)
        put("readBytes", readBytes)
        put("truncated", truncated)
        put("readOnlyLargeFile", readOnlyLargeFile)
      }.toString()
    }

    val offsetBytes = req.optLong("offsetBytes", 0L).coerceIn(0L, totalBytes)
    val toRead = (totalBytes - offsetBytes).coerceAtMost(maxBytes.toLong()).toInt().coerceAtLeast(0)
    val buffer = ByteArray(toRead)
    var actualRead = 0
    if (toRead > 0) {
      RandomAccessFile(target, "r").use { raf ->
        raf.seek(offsetBytes)
        while (actualRead < toRead) {
          val n = raf.read(buffer, actualRead, toRead - actualRead)
          if (n <= 0) break
          actualRead += n
        }
      }
    }
    val content = String(buffer, 0, actualRead, Charsets.UTF_8)
    val totalLines = countLines(target)
    val truncated = (offsetBytes + actualRead) < totalBytes

    return JSONObject().apply {
      put("ok", true)
      put("path", relative)
      put("content", content)
      put("totalBytes", totalBytes)
      put("totalLines", totalLines)
      put("offsetBytes", offsetBytes)
      put("readBytes", actualRead)
      put("truncated", truncated)
      put("readOnlyLargeFile", readOnlyLargeFile)
    }.toString()
  }

  private fun handleWrite(wsDir: File, req: JSONObject): String {
    val relPath = req.optString("path", "")
    if (relPath.trim().isEmpty()) {
      return errorOpResponse("写入路径不能为空")
    }
    val target = resolveSafePath(wsDir, relPath)
    if (target.canonicalPath == wsDir.canonicalPath) {
      return errorOpResponse("不能覆盖工作区根目录")
    }
    target.parentFile?.let { parent ->
      if (!parent.exists()) parent.mkdirs()
    }
    val content = req.optString("content", "")
    val append = req.optBoolean("append", false)
    val bytes = content.toByteArray(Charsets.UTF_8)
    FileOutputStream(target, append).use { fos ->
      fos.write(bytes)
    }
    val relative = toRelativePath(wsDir.canonicalFile, target.canonicalFile)
    return JSONObject().apply {
      put("ok", true)
      put("path", relative)
      put("bytes", bytes.size)
      put("totalBytes", target.length())
    }.toString()
  }

  private fun handleMkdir(wsDir: File, req: JSONObject): String {
    val relPath = req.optString("path", "")
    if (relPath.trim().isEmpty()) {
      return errorOpResponse("目录路径不能为空")
    }
    val target = resolveSafePath(wsDir, relPath)
    if (!target.exists() && !target.mkdirs()) {
      return errorOpResponse("无法创建目录: $relPath")
    }
    val relative = toRelativePath(wsDir.canonicalFile, target.canonicalFile)
    return JSONObject().apply {
      put("ok", true)
      put("path", relative)
    }.toString()
  }

  private fun handleDelete(wsDir: File, req: JSONObject): String {
    val relPath = req.optString("path", "")
    if (relPath.trim().isEmpty()) {
      return errorOpResponse("删除路径不能为空")
    }
    val target = resolveSafePath(wsDir, relPath)
    if (target.canonicalPath == wsDir.canonicalPath) {
      return errorOpResponse("不能删除工作区根目录")
    }
    if (!target.exists()) {
      return errorOpResponse("目标不存在: $relPath")
    }
    val relative = toRelativePath(wsDir.canonicalFile, target.canonicalFile)
    val deleted = if (target.isDirectory) target.deleteRecursively() else target.delete()
    if (!deleted) {
      return errorOpResponse("删除失败: $relPath")
    }
    return JSONObject().apply {
      put("ok", true)
      put("path", relative)
    }.toString()
  }

  private fun handleRename(wsDir: File, req: JSONObject): String {
    val oldRel = req.optString("path", "")
    val newRel = req.optString("newPath", "")
    if (oldRel.trim().isEmpty() || newRel.trim().isEmpty()) {
      return errorOpResponse("原路径和新路径不能为空")
    }
    val oldFile = resolveSafePath(wsDir, oldRel)
    val newFile = resolveSafePath(wsDir, newRel)
    if (oldFile.canonicalPath == wsDir.canonicalPath || newFile.canonicalPath == wsDir.canonicalPath) {
      return errorOpResponse("不能重命名工作区根目录")
    }
    if (!oldFile.exists()) {
      return errorOpResponse("源文件不存在: $oldRel")
    }
    newFile.parentFile?.let { parent ->
      if (!parent.exists()) parent.mkdirs()
    }
    if (!oldFile.renameTo(newFile)) {
      return errorOpResponse("重命名失败: $oldRel -> $newRel")
    }
    val relative = toRelativePath(wsDir.canonicalFile, newFile.canonicalFile)
    return JSONObject().apply {
      put("ok", true)
      put("path", relative)
    }.toString()
  }

  private fun handleSearch(wsDir: File, workspaceId: String, req: JSONObject): String {
    val query = req.optString("query", "").trim()
    val relBase = req.optString("path", "")
    val glob = req.optString("glob", "").trim()
    val maxResults = req.optInt("maxResults", 50).coerceIn(1, 200)

    if (query.isEmpty()) {
      return JSONObject().apply {
        put("ok", true)
        put("workspaceId", workspaceId)
        put("query", query)
        put("matches", JSONArray())
        put("truncated", false)
      }.toString()
    }

    val baseDir = resolveSafePath(wsDir, relBase)
    if (!baseDir.exists()) {
      return errorOpResponse("搜索目录不存在: $relBase")
    }

    val wsCanonical = wsDir.canonicalFile
    val rootPrefix = wsCanonical.path + File.separator
    val globRegex = if (glob.isNotEmpty()) globToRegex(glob) else null
    val queryLower = query.lowercase()
    val matches = JSONArray()
    var truncated = false

    fun walkSearch(current: File, depth: Int) {
      if (truncated || depth > 12) return
      val canonical = try {
        current.canonicalFile
      } catch (_: Exception) {
        return
      }
      if (canonical.path != wsCanonical.path && !canonical.path.startsWith(rootPrefix)) {
        return
      }
      if (current.isDirectory) {
        if (current.name == ".git" || current.name == "node_modules") return
        val files = current.listFiles() ?: return
        for (child in files) {
          walkSearch(child, depth + 1)
          if (truncated) return
        }
        return
      }
      if (!current.isFile) return
      if (globRegex != null && !globRegex.matches(current.name)) return

      val relative = toRelativePath(wsCanonical, canonical)
      if (current.name.lowercase().contains(queryLower)) {
        if (matches.length() >= maxResults) {
          truncated = true
          return
        }
        matches.put(
          JSONObject().apply {
            put("path", relative)
            put("line", 0)
            put("snippet", current.name)
            put("matchType", "filename")
          },
        )
      }

      if (current.length() > MAX_SEARCH_FILE_BYTES) return
      try {
        current.bufferedReader(Charsets.UTF_8).use { reader ->
          var lineNum = 0
          var line = reader.readLine()
          while (line != null) {
            lineNum += 1
            if (line.indexOf('\u0000') >= 0) {
              // Binary file, skip content search
              return
            }
            if (line.lowercase().contains(queryLower)) {
              if (matches.length() >= maxResults) {
                truncated = true
                return
              }
              matches.put(
                JSONObject().apply {
                  put("path", relative)
                  put("line", lineNum)
                  put("snippet", line.trim().take(200))
                  put("matchType", "content")
                },
              )
            }
            line = reader.readLine()
          }
        }
      } catch (_: Exception) {
        // Ignore unreadable files during search
      }
    }

    walkSearch(baseDir, 0)
    return JSONObject().apply {
      put("ok", true)
      put("workspaceId", workspaceId)
      put("query", query)
      put("matches", matches)
      put("truncated", truncated)
    }.toString()
  }

  private fun loadOrInitMetaLocked(): JSONObject {
    val root = workspacesRoot
    val defaultDir = File(root, DEFAULT_WORKSPACE_ID)
    if (!defaultDir.exists()) {
      defaultDir.mkdirs()
    }
    if (metaFile.exists()) {
      try {
        val parsed = JSONObject(metaFile.readText(Charsets.UTF_8))
        val workspaces = parsed.optJSONArray("workspaces") ?: JSONArray()
        var hasDefault = false
        for (i in 0 until workspaces.length()) {
          if (workspaces.optJSONObject(i)?.optString("id") == DEFAULT_WORKSPACE_ID) {
            hasDefault = true
            break
          }
        }
        if (!hasDefault) {
          val now = System.currentTimeMillis()
          workspaces.put(
            JSONObject().apply {
              put("id", DEFAULT_WORKSPACE_ID)
              put("name", DEFAULT_WORKSPACE_ID)
              put("createdAt", now)
              put("updatedAt", now)
            },
          )
          parsed.put("workspaces", workspaces)
          saveMetaLocked(parsed)
        }
        return parsed
      } catch (_: Exception) {
        // Corrupted metadata file; recreate safely below.
      }
    }

    val now = System.currentTimeMillis()
    val fresh = JSONObject().apply {
      put("schemaVersion", 1)
      put("activeWorkspaceId", DEFAULT_WORKSPACE_ID)
      put(
        "workspaces",
        JSONArray().put(
          JSONObject().apply {
            put("id", DEFAULT_WORKSPACE_ID)
            put("name", DEFAULT_WORKSPACE_ID)
            put("createdAt", now)
            put("updatedAt", now)
          },
        ),
      )
    }
    saveMetaLocked(fresh)
    return fresh
  }

  private fun saveMetaLocked(meta: JSONObject) {
    sandboxRoot.mkdirs()
    metaFile.writeText(meta.toString(2), Charsets.UTF_8)
  }

  private fun buildWorkspacesArrayLocked(rawList: JSONArray, activeId: String): JSONArray {
    val result = JSONArray()
    for (i in 0 until rawList.length()) {
      val item = rawList.optJSONObject(i) ?: continue
      val id = item.optString("id", "").trim()
      if (id.isEmpty()) continue
      val dir = resolveWorkspaceDirLocked(id).apply { mkdirs() }
      val stats = computeDirStats(dir)
      result.put(
        JSONObject().apply {
          put("id", id)
          put("name", item.optString("name", id))
          put("createdAt", item.optLong("createdAt", dir.lastModified()))
          put("updatedAt", item.optLong("updatedAt", dir.lastModified()))
          put("sizeBytes", stats.first)
          put("fileCount", stats.second)
          put("isActive", id == activeId)
        },
      )
    }
    return result
  }

  private fun computeDirStats(dir: File): Pair<Long, Int> {
    var totalBytes = 0L
    var fileCount = 0
    val rootCanonical = dir.canonicalFile
    val rootPrefix = rootCanonical.path + File.separator

    fun walk(node: File, depth: Int) {
      if (depth > 12) return
      val canonical = try {
        node.canonicalFile
      } catch (_: Exception) {
        return
      }
      if (canonical.path != rootCanonical.path && !canonical.path.startsWith(rootPrefix)) {
        return
      }
      if (node.isDirectory) {
        node.listFiles()?.forEach { walk(it, depth + 1) }
      } else if (node.isFile) {
        totalBytes += node.length()
        fileCount += 1
      }
    }

    walk(dir, 0)
    return Pair(totalBytes, fileCount)
  }

  private fun generateUniqueWorkspaceIdLocked(name: String, list: JSONArray): String {
    val slug = name.lowercase()
      .replace(Regex("[^a-z0-9_-]+"), "-")
      .trim('-')
      .take(32)
    val base = if (slug.isNotEmpty() && slug != "." && slug != "..") {
      slug
    } else {
      "ws-${UUID.randomUUID().toString().take(8)}"
    }
    val existingIds = HashSet<String>()
    for (i in 0 until list.length()) {
      list.optJSONObject(i)?.optString("id")?.let { existingIds.add(it) }
    }
    if (!existingIds.contains(base)) return base
    var suffix = 2
    while (existingIds.contains("$base-$suffix")) {
      suffix += 1
    }
    return "$base-$suffix"
  }

  private fun findWorkspaceMetaLocked(list: JSONArray, idOrName: String): JSONObject? {
    for (i in 0 until list.length()) {
      val item = list.optJSONObject(i) ?: continue
      if (item.optString("id") == idOrName || item.optString("name") == idOrName) {
        return item
      }
    }
    return null
  }

  private fun findWorkspaceInArray(list: JSONArray, id: String): JSONObject? {
    for (i in 0 until list.length()) {
      val item = list.optJSONObject(i) ?: continue
      if (item.optString("id") == id) return item
    }
    return null
  }

  private fun sanitizeWorkspaceId(raw: String): String {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return DEFAULT_WORKSPACE_ID
    if (trimmed.contains('/') || trimmed.contains('\\') || trimmed == "." || trimmed == ".." || trimmed.contains("..")) {
      throw SecurityException("Invalid workspaceId: $raw")
    }
    return trimmed
  }

  private fun resolveWorkspaceDirLocked(workspaceId: String): File {
    val safeId = sanitizeWorkspaceId(workspaceId)
    val rootCanonical = workspacesRoot.canonicalFile
    val candidate = File(rootCanonical, safeId).canonicalFile
    val prefix = rootCanonical.path + File.separator
    if (!candidate.path.startsWith(prefix)) {
      throw SecurityException("Workspace path traversal blocked: $workspaceId")
    }
    return candidate
  }

  private fun resolveSafePath(workspaceDir: File, relPath: String): File {
    val rootCanonical = workspaceDir.canonicalFile
    val normalized = relPath.trim().replace('\\', '/').trimStart('/')
    if (normalized.isEmpty()) return rootCanonical
    val candidate = File(rootCanonical, normalized).canonicalFile
    val prefix = rootCanonical.path + File.separator
    if (candidate.path != rootCanonical.path && !candidate.path.startsWith(prefix)) {
      throw SecurityException("Path traversal blocked: $relPath")
    }
    return candidate
  }

  private fun toRelativePath(rootCanonical: File, targetCanonical: File): String {
    if (targetCanonical.path == rootCanonical.path) return ""
    val prefix = rootCanonical.path + File.separator
    return targetCanonical.path.removePrefix(prefix).replace(File.separatorChar, '/')
  }

  private fun countLines(file: File): Int {
    if (file.length() == 0L) return 0
    if (file.length() > MAX_LINE_COUNT_BYTES) {
      return -1
    }
    var count = 0
    file.bufferedReader(Charsets.UTF_8).use { reader ->
      while (reader.readLine() != null) {
        count += 1
      }
    }
    return count
  }

  private fun globToRegex(glob: String): Regex {
    val sb = StringBuilder("^")
    for (ch in glob) {
      when (ch) {
        '*' -> sb.append(".*")
        '?' -> sb.append('.')
        '.', '(', ')', '+', '|', '^', '$', '@', '%', '[', ']', '{', '}', '\\' -> {
          sb.append('\\').append(ch)
        }
        else -> sb.append(ch)
      }
    }
    sb.append('$')
    return Regex(sb.toString(), RegexOption.IGNORE_CASE)
  }

  private fun errorWorkspaceResponse(activeId: String, message: String): String {
    return JSONObject().apply {
      put("ok", false)
      put("activeWorkspaceId", activeId)
      put("errorMessage", message)
    }.toString()
  }

  private fun errorOpResponse(message: String): String {
    return JSONObject().apply {
      put("ok", false)
      put("errorMessage", message)
    }.toString()
  }

  companion object {
    const val DEFAULT_WORKSPACE_ID = "default"
    private const val LARGE_FILE_READONLY_BYTES = 128L * 1024L
    private const val DEFAULT_READ_CHUNK_BYTES = 64 * 1024
    private const val MAX_READ_CHUNK_BYTES = 256 * 1024
    private const val MAX_SEARCH_FILE_BYTES = 512L * 1024L
    private const val MAX_LINE_COUNT_BYTES = 2L * 1024L * 1024L
  }
}
