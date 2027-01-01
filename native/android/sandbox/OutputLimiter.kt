package com.jarvisai.app.sandbox

import java.nio.charset.StandardCharsets

/**
 * Thread-safe output byte limiter that truncates combined stdout/stderr at [maxBytes]
 * without splitting multi-byte UTF-8 sequences.
 */
class OutputLimiter(
    private val maxBytes: Int = SandboxPolicy.MAX_OUTPUT_BYTES
) {
    private var totalBytes = 0
    private var truncated = false

    @Synchronized
    fun consume(chunk: String): String? {
        if (truncated || chunk.isEmpty()) {
            return if (truncated) null else ""
        }
        val bytes = chunk.toByteArray(StandardCharsets.UTF_8)
        if (totalBytes + bytes.size <= maxBytes) {
            totalBytes += bytes.size
            return chunk
        }
        val remaining = (maxBytes - totalBytes).coerceAtLeast(0)
        totalBytes = maxBytes
        truncated = true
        val prefix = truncateUtf8(bytes, remaining)
        return prefix + TRUNCATION_NOTICE
    }

    @Synchronized
    fun isTruncated(): Boolean = truncated

    private fun truncateUtf8(bytes: ByteArray, maxLen: Int): String {
        if (maxLen <= 0) return ""
        var end = minOf(maxLen, bytes.size)
        // Walk back past UTF-8 continuation bytes (10xxxxxx) if we landed mid-character.
        while (end > 0 && (bytes[end].toInt() and 0xC0) == 0x80) {
            end--
        }
        // If `end` points to a multi-byte start byte whose full sequence doesn't fit, drop it too.
        if (end > 0 && end == maxLen) {
            // Check the last included byte before `end`.
            var start = end - 1
            while (start > 0 && (bytes[start].toInt() and 0xC0) == 0x80) {
                start--
            }
            val lead = bytes[start].toInt() and 0xFF
            val expectedSeqLen = when {
                lead < 0x80 -> 1
                (lead and 0xE0) == 0xC0 -> 2
                (lead and 0xF0) == 0xE0 -> 3
                (lead and 0xF8) == 0xF0 -> 4
                else -> 1
            }
            if (start + expectedSeqLen > end) {
                end = start
            }
        }
        return String(bytes, 0, end, StandardCharsets.UTF_8)
    }

    companion object {
        const val TRUNCATION_NOTICE = "\n[output truncated at 256 KB]\n"
    }
}
