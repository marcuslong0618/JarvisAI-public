package com.jarvisai.app.sandbox

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.nio.charset.StandardCharsets
import java.util.Locale

/**
 * Sandboxed file operations scoped strictly to a resolved workspace directory.
 */
class WorkspaceFileService {

    fun handleOpJson(opJson: String, workspaceManager: WorkspaceManager): String {
        return try {
            val req = JSONObject(opJson)
            val op = req.optString("op", "").trim().lowercase(Locale.ROOT)
            val requestedWs = req.optString("workspaceId", "").trim().ifEmpty { null }
            val (workspaceId, workspaceRoot) = workspaceManager.resolveWorkspace(requestedWs)

            when (op) {
                "list" -> handleList(req, workspaceId, workspaceRoot)
                "read" -> handleRead(req, workspaceId, workspaceRoot)
                "write" -> handleWrite(req, workspaceId, workspaceRoot, workspaceManager)
                "mkdir" -> handleMkdir(req, workspaceId, workspaceRoot, workspaceManager)
                "delete" -> handleDelete(req, workspaceId, workspaceRoot, workspaceManager)
                "rename" -> handleRename(req, workspaceId, workspaceRoot, workspaceManager)
                "search" -> handleSearch(req, workspaceId, workspaceRoot)
                else -> errorJson("Unsupported file op: '$op'")
            }
        } catch (e: Exception) {
            errorJson(e.message ?: "Workspace file operation failed")
        }
    }

    private fun handleList(req: JSONObject, workspaceId: String, workspaceRoot: File): String {
        val relPath = req.optString("path", "").trim()
        val target = resolvePathInWorkspace(workspaceRoot, relPath, allowRoot = true)
        if (!target.exists() || !target.isDirectory) {
            return errorJson("Directory not found: '$relPath'")
        }
        val recursive = req.optBoolean("recursive", false)
        val rawMaxDepth = req.optInt("maxDepth", if (recursive) DEFAULT_RECURSIVE_DEPTH else 1)
        val maxDepth = rawMaxDepth.coerceIn(1, MAX_LIST_DEPTH)

        val entries = listDirectoryEntries(
            dir = target,
            workspaceRoot = workspaceRoot.canonicalFile,
            recursive = recursive,
            currentDepth = 1,
            maxDepth = maxDepth
        )

        return JSONObject().apply {
            put("ok", true)
            put("workspaceId", workspaceId)
            put("path", normalizeRelPath(workspaceRoot.canonicalFile, target.canonicalFile))
            put("entries", entries)
        }.toString()
    }

    private fun listDirectoryEntries(
        dir: File,
        workspaceRoot: File,
        recursive: Boolean,
        currentDepth: Int,
        maxDepth: Int
    ): JSONArray {
        val arr = JSONArray()
        val children = dir.listFiles()?.sortedWith(
            compareByDescending<File> { it.isDirectory }.thenBy { it.name.lowercase(Locale.ROOT) }
        ) ?: emptyList()

        for (child in children) {
            val childCanonical = child.canonicalFile
            if (!isInsideWorkspace(workspaceRoot, childCanonical)) continue

            val rel = normalizeRelPath(workspaceRoot, childCanonical)
            val isDir = child.isDirectory
            val item = JSONObject().apply {
                put("name", child.name)
                put("path", rel)
                put("isDirectory", isDir)
                put("sizeBytes", if (isDir) 0L else child.length())
                put("lastModified", child.lastModified())
                put("extension", if (isDir) "" else child.extension.lowercase(Locale.ROOT))
            }
            if (recursive && isDir && currentDepth < maxDepth) {
                item.put(
                    "children",
                    listDirectoryEntries(child, workspaceRoot, true, currentDepth + 1, maxDepth)
                )
            }
            arr.put(item)
        }
        return arr
    }

    private fun handleRead(req: JSONObject, workspaceId: String, workspaceRoot: File): String {
        val relPath = req.optString("path", "").trim()
        val target = resolvePathInWorkspace(workspaceRoot, relPath, allowRoot = false)
        if (!target.exists() || !target.isFile) {
            return errorJson("File not found: '$relPath'")
        }

        val totalBytes = target.length()
        val readOnlyLargeFile = totalBytes > READ_ONLY_LARGE_FILE_BYTES
        val hasLineRange = req.has("startLine") || req.has("endLine")

        if (hasLineRange) {
            val startLine = req.optInt("startLine", 1).coerceAtLeast(1)
            val endLine = req.optInt("endLine", Int.MAX_VALUE).coerceAtLeast(startLine)
            val maxBytes = req.optInt("maxBytes", DEFAULT_READ_BYTES).coerceIn(1, MAX_READ_BYTES)

            val sb = StringBuilder()
            var totalLines = 0
            var bytesUsed = 0
            var truncated = false
            target.bufferedReader(StandardCharsets.UTF_8).use { reader ->
                var lineNo = 0
                while (true) {
                    val line = reader.readLine() ?: break
                    lineNo++
                    totalLines = lineNo
                    if (lineNo < startLine) continue
                    if (lineNo > endLine) {
                        truncated = true
                        continue
                    }
                    val piece = if (sb.isEmpty()) line else "\n$line"
                    val pieceBytes = piece.toByteArray(StandardCharsets.UTF_8).size
                    if (bytesUsed + pieceBytes > maxBytes) {
                        val remaining = (maxBytes - bytesUsed).coerceAtLeast(0)
                        if (remaining > 0) {
                            sb.append(decodeUtf8Safe(piece.toByteArray(StandardCharsets.UTF_8), remaining))
                            bytesUsed = maxBytes
                        }
                        truncated = true
                        break
                    }
                    sb.append(piece)
                    bytesUsed += pieceBytes
                }
            }

            return JSONObject().apply {
                put("ok", true)
                put("workspaceId", workspaceId)
                put("path", normalizeRelPath(workspaceRoot.canonicalFile, target.canonicalFile))
                put("content", sb.toString())
                put("totalBytes", totalBytes)
                put("bytesRead", bytesUsed)
                put("startLine", startLine)
                put("endLine", if (endLine == Int.MAX_VALUE) totalLines else minOf(endLine, totalLines))
                put("totalLines", totalLines)
                put("truncated", truncated)
                put("readOnlyLargeFile", readOnlyLargeFile)
            }.toString()
        }

        val offsetBytes = req.optLong("offsetBytes", 0L).coerceAtLeast(0L)
        val maxBytes = req.optInt("maxBytes", DEFAULT_READ_BYTES).coerceIn(1, MAX_READ_BYTES)

        if (offsetBytes >= totalBytes) {
            return JSONObject().apply {
                put("ok", true)
                put("workspaceId", workspaceId)
                put("path", normalizeRelPath(workspaceRoot.canonicalFile, target.canonicalFile))
                put("content", "")
                put("totalBytes", totalBytes)
                put("offsetBytes", offsetBytes)
                put("bytesRead", 0)
                put("truncated", false)
                put("readOnlyLargeFile", readOnlyLargeFile)
            }.toString()
        }

        val toRead = minOf(maxBytes.toLong(), totalBytes - offsetBytes).toInt()
        val rawBuffer = ByteArray(toRead)
        var actualRead = 0
        RandomAccessFile(target, "r").use { raf ->
            raf.seek(offsetBytes)
            while (actualRead < toRead) {
                val n = raf.read(rawBuffer, actualRead, toRead - actualRead)
                if (n <= 0) break
                actualRead += n
            }
        }

        val (startOffset, safeEnd) = computeUtf8SafeBounds(rawBuffer, actualRead, trimLeadingContinuation = offsetBytes > 0L)
        val decoded = if (safeEnd > startOffset) {
            String(rawBuffer, startOffset, safeEnd - startOffset, StandardCharsets.UTF_8)
        } else {
            ""
        }
        val effectiveBytesRead = (safeEnd - startOffset).coerceAtLeast(0)
        val truncated = (offsetBytes + safeEnd) < totalBytes

        return JSONObject().apply {
            put("ok", true)
            put("workspaceId", workspaceId)
            put("path", normalizeRelPath(workspaceRoot.canonicalFile, target.canonicalFile))
            put("content", decoded)
            put("totalBytes", totalBytes)
            put("offsetBytes", offsetBytes + startOffset)
            put("bytesRead", effectiveBytesRead)
            put("truncated", truncated)
            put("readOnlyLargeFile", readOnlyLargeFile)
        }.toString()
    }

    private fun handleWrite(
        req: JSONObject,
        workspaceId: String,
        workspaceRoot: File,
        workspaceManager: WorkspaceManager
    ): String {
        val relPath = req.optString("path", "").trim()
        val target = resolvePathInWorkspace(workspaceRoot, relPath, allowRoot = false)
        if (target.exists() && target.isDirectory) {
            return errorJson("Cannot overwrite directory: '$relPath'")
        }
        val content = req.optString("content", "")
        val append = req.optBoolean("append", false)

        val parent = target.parentFile
        if (parent != null && !parent.exists()) {
            parent.mkdirs()
        }
        verifyCanonicalInside(workspaceRoot.canonicalFile, target, allowRoot = false)

        FileOutputStream(target, append).use { out ->
            out.write(content.toByteArray(StandardCharsets.UTF_8))
        }
        workspaceManager.touchWorkspace(workspaceId)

        return JSONObject().apply {
            put("ok", true)
            put("workspaceId", workspaceId)
            put("path", normalizeRelPath(workspaceRoot.canonicalFile, target.canonicalFile))
            put("sizeBytes", target.length())
            put("append", append)
        }.toString()
    }

    private fun handleMkdir(
        req: JSONObject,
        workspaceId: String,
        workspaceRoot: File,
        workspaceManager: WorkspaceManager
    ): String {
        val relPath = req.optString("path", "").trim()
        val target = resolvePathInWorkspace(workspaceRoot, relPath, allowRoot = false)
        if (target.exists() && target.isFile) {
            return errorJson("A file already exists at '$relPath'")
        }
        if (!target.exists() && !target.mkdirs()) {
            return errorJson("Failed to create directory: '$relPath'")
        }
        workspaceManager.touchWorkspace(workspaceId)

        return JSONObject().apply {
            put("ok", true)
            put("workspaceId", workspaceId)
            put("path", normalizeRelPath(workspaceRoot.canonicalFile, target.canonicalFile))
        }.toString()
    }

    private fun handleDelete(
        req: JSONObject,
        workspaceId: String,
        workspaceRoot: File,
        workspaceManager: WorkspaceManager
    ): String {
        val relPath = req.optString("path", "").trim()
        val target = resolvePathInWorkspace(workspaceRoot, relPath, allowRoot = false)
        if (!target.exists()) {
            return errorJson("Path not found: '$relPath'")
        }
        verifyCanonicalInside(workspaceRoot.canonicalFile, target, allowRoot = false)

        val deleted = if (target.isDirectory) {
            target.deleteRecursively()
        } else {
            target.delete()
        }
        if (!deleted && target.exists()) {
            return errorJson("Failed to delete '$relPath'")
        }
        workspaceManager.touchWorkspace(workspaceId)

        return JSONObject().apply {
            put("ok", true)
            put("workspaceId", workspaceId)
            put("path", normalizeRelPath(workspaceRoot.canonicalFile, target.canonicalFile))
            put("deleted", true)
        }.toString()
    }

    private fun handleRename(
        req: JSONObject,
        workspaceId: String,
        workspaceRoot: File,
        workspaceManager: WorkspaceManager
    ): String {
        val relPath = req.optString("path", "").trim()
        val newRelPath = req.optString("newPath", "").trim()
        val source = resolvePathInWorkspace(workspaceRoot, relPath, allowRoot = false)
        val dest = resolvePathInWorkspace(workspaceRoot, newRelPath, allowRoot = false)

        if (!source.exists()) {
            return errorJson("Source path not found: '$relPath'")
        }
        if (dest.exists()) {
            return errorJson("Destination already exists: '$newRelPath'")
        }
        dest.parentFile?.mkdirs()
        verifyCanonicalInside(workspaceRoot.canonicalFile, dest, allowRoot = false)

        val renamed = source.renameTo(dest)
        if (!renamed) {
            return errorJson("Failed to rename '$relPath' to '$newRelPath'")
        }
        workspaceManager.touchWorkspace(workspaceId)

        return JSONObject().apply {
            put("ok", true)
            put("workspaceId", workspaceId)
            put("path", normalizeRelPath(workspaceRoot.canonicalFile, source.canonicalFile))
            put("newPath", normalizeRelPath(workspaceRoot.canonicalFile, dest.canonicalFile))
        }.toString()
    }

    private fun handleSearch(req: JSONObject, workspaceId: String, workspaceRoot: File): String {
        val query = req.optString("query", "")
        if (query.isEmpty()) {
            return errorJson("query must not be empty")
        }
        val relPath = req.optString("path", "").trim()
        val startDir = resolvePathInWorkspace(workspaceRoot, relPath, allowRoot = true)
        if (!startDir.exists()) {
            return errorJson("Search path not found: '$relPath'")
        }
        val glob = req.optString("glob", "").trim().ifEmpty { null }
        val globRegex = glob?.let { globToRegex(it) }
        val maxResults = req.optInt("maxResults", DEFAULT_SEARCH_RESULTS).coerceIn(1, MAX_SEARCH_RESULTS)
        val caseSensitive = req.optBoolean("caseSensitive", false)

        val rootCanonical = workspaceRoot.canonicalFile
        val matches = JSONArray()
        var truncated = false

        val stack = ArrayDeque<File>()
        stack.add(startDir)

        while (stack.isNotEmpty() && !truncated) {
            val current = stack.removeLast()
            val canonical = current.canonicalFile
            if (!isInsideWorkspace(rootCanonical, canonical)) continue

            if (current.isDirectory) {
                if (current != startDir && current.name in SKIPPED_SEARCH_DIRS) {
                    continue
                }
                val children = current.listFiles()?.sortedByDescending { it.name.lowercase(Locale.ROOT) } ?: continue
                for (child in children) {
                    stack.add(child)
                }
            } else if (current.isFile) {
                val rel = normalizeRelPath(rootCanonical, canonical)
                if (globRegex != null && !globRegex.matches(rel) && !globRegex.matches(current.name)) {
                    continue
                }
                if (isLikelyBinaryFile(current)) {
                    continue
                }
                try {
                    current.bufferedReader(StandardCharsets.UTF_8).use { reader ->
                        var lineNo = 0
                        while (true) {
                            val line = reader.readLine() ?: break
                            lineNo++
                            val col = line.indexOf(query, ignoreCase = !caseSensitive)
                            if (col >= 0) {
                                if (matches.length() >= maxResults) {
                                    truncated = true
                                    break
                                }
                                matches.put(JSONObject().apply {
                                    put("path", rel)
                                    put("line", lineNo)
                                    put("column", col + 1)
                                    put("preview", line.take(MAX_SEARCH_PREVIEW_CHARS))
                                })
                            }
                        }
                    }
                } catch (_: Exception) {
                    // Skip unreadable files
                }
            }
        }

        return JSONObject().apply {
            put("ok", true)
            put("workspaceId", workspaceId)
            put("query", query)
            put("matches", matches)
            put("truncated", truncated)
        }.toString()
    }

    internal fun resolvePathInWorkspace(
        workspaceRoot: File,
        rawPath: String,
        allowRoot: Boolean
    ): File {
        if (rawPath.contains('\u0000')) {
            throw SecurityException("Path contains null byte")
        }
        val normalized = rawPath.replace('\\', '/').trim()
        if (normalized.isEmpty() || normalized == ".") {
            if (!allowRoot) {
                throw SecurityException("Operation on workspace root is not allowed")
            }
            return workspaceRoot.canonicalFile
        }
        if (normalized.startsWith("/") || WINDOWS_DRIVE_PREFIX.containsMatchIn(normalized)) {
            throw SecurityException("Absolute paths are not allowed: '$rawPath'")
        }
        val segments = normalized.split('/')
        if (segments.any { it == ".." }) {
            throw SecurityException("Path traversal '..' is not allowed: '$rawPath'")
        }

        val rootCanonical = workspaceRoot.canonicalFile
        val candidate = File(rootCanonical, normalized)
        verifyCanonicalInside(rootCanonical, candidate, allowRoot)
        return candidate
    }

    private fun verifyCanonicalInside(rootCanonical: File, candidate: File, allowRoot: Boolean) {
        val candidateCanonical = candidate.canonicalFile
        val rootPath = rootCanonical.path
        val candidatePath = candidateCanonical.path
        if (candidatePath == rootPath) {
            if (!allowRoot) {
                throw SecurityException("Operation on workspace root is not allowed")
            }
            return
        }
        val prefix = if (rootPath.endsWith(File.separator)) rootPath else "$rootPath${File.separator}"
        if (!candidatePath.startsWith(prefix)) {
            throw SecurityException("Path escapes workspace boundary: ${candidate.path}")
        }
    }

    private fun isInsideWorkspace(rootCanonical: File, targetCanonical: File): Boolean {
        val rootPath = rootCanonical.path
        val targetPath = targetCanonical.path
        if (targetPath == rootPath) return true
        val prefix = if (rootPath.endsWith(File.separator)) rootPath else "$rootPath${File.separator}"
        return targetPath.startsWith(prefix)
    }

    private fun normalizeRelPath(rootCanonical: File, targetCanonical: File): String {
        val rootPath = rootCanonical.path
        val targetPath = targetCanonical.path
        if (targetPath == rootPath) return ""
        val prefix = if (rootPath.endsWith(File.separator)) rootPath else "$rootPath${File.separator}"
        val rel = if (targetPath.startsWith(prefix)) targetPath.removePrefix(prefix) else targetCanonical.name
        return rel.replace('\\', '/')
    }

    private fun isLikelyBinaryFile(file: File): Boolean {
        if (file.extension.lowercase(Locale.ROOT) in BINARY_EXTENSIONS) return true
        val sampleSize = minOf(file.length(), 8192L).toInt()
        if (sampleSize <= 0) return false
        return try {
            val buf = ByteArray(sampleSize)
            file.inputStream().use { input ->
                val read = input.read(buf, 0, sampleSize)
                for (i in 0 until read) {
                    if (buf[i].toInt() == 0) return true
                }
            }
            false
        } catch (_: Exception) {
            true
        }
    }

    private fun globToRegex(glob: String): Regex {
        val sb = StringBuilder("^")
        var i = 0
        while (i < glob.length) {
            val c = glob[i]
            when (c) {
                '*' -> {
                    if (i + 1 < glob.length && glob[i + 1] == '*') {
                        sb.append(".*")
                        i++
                    } else {
                        sb.append("[^/]*")
                    }
                }
                '?' -> sb.append("[^/]")
                '.', '(', ')', '+', '|', '^', '$', '@', '%', '[', ']', '{', '}', '\\' -> {
                    sb.append('\\').append(c)
                }
                else -> sb.append(c)
            }
            i++
        }
        sb.append('$')
        return Regex(sb.toString(), RegexOption.IGNORE_CASE)
    }

    private fun computeUtf8SafeBounds(
        bytes: ByteArray,
        length: Int,
        trimLeadingContinuation: Boolean
    ): Pair<Int, Int> {
        if (length <= 0) return 0 to 0
        var start = 0
        if (trimLeadingContinuation) {
            while (start < length && (bytes[start].toInt() and 0xC0) == 0x80) {
                start++
            }
        }
        var end = length
        if (end > start) {
            var leadIdx = end - 1
            while (leadIdx > start && (bytes[leadIdx].toInt() and 0xC0) == 0x80) {
                leadIdx--
            }
            val lead = bytes[leadIdx].toInt() and 0xFF
            val expectedLen = when {
                lead < 0x80 -> 1
                (lead and 0xE0) == 0xC0 -> 2
                (lead and 0xF0) == 0xE0 -> 3
                (lead and 0xF8) == 0xF0 -> 4
                else -> 1
            }
            if (leadIdx + expectedLen > end) {
                end = leadIdx
            }
        }
        return start to end
    }

    private fun decodeUtf8Safe(bytes: ByteArray, maxLen: Int): String {
        val clamped = minOf(maxLen, bytes.size)
        val (start, end) = computeUtf8SafeBounds(bytes, clamped, trimLeadingContinuation = false)
        return if (end > start) String(bytes, start, end - start, StandardCharsets.UTF_8) else ""
    }

    private fun errorJson(message: String): String {
        return JSONObject().apply {
            put("ok", false)
            put("error", message)
        }.toString()
    }

    companion object {
        const val MAX_LIST_DEPTH = 6
        const val DEFAULT_RECURSIVE_DEPTH = 3
        const val DEFAULT_READ_BYTES = 128 * 1024
        const val READ_ONLY_LARGE_FILE_BYTES = 128 * 1024
        const val MAX_READ_BYTES = 512 * 1024
        const val DEFAULT_SEARCH_RESULTS = 50
        const val MAX_SEARCH_RESULTS = 100
        const val MAX_SEARCH_PREVIEW_CHARS = 300

        private val WINDOWS_DRIVE_PREFIX = Regex("^[A-Za-z]:")
        private val SKIPPED_SEARCH_DIRS = setOf(".git", "node_modules")
        private val BINARY_EXTENSIONS = setOf(
            "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico",
            "pdf", "zip", "gz", "tgz", "tar", "7z", "rar",
            "so", "bin", "exe", "dll", "apk", "jar", "class",
            "mp3", "mp4", "wav", "ogg", "webm", "ttf", "otf", "woff", "woff2"
        )
    }
}
