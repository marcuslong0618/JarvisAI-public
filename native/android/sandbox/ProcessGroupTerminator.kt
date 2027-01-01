package com.jarvisai.app.sandbox

import android.system.Os
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Two-phase process group and descendant tree terminator (SIGTERM -> grace wait -> SIGKILL).
 */
object ProcessGroupTerminator {

    const val SIGTERM = 15
    const val SIGKILL = 9
    const val DEFAULT_GRACE_TIMEOUT_MS = 1500L

    /**
     * Parses the parent PID (PPID) from Linux `/proc/<pid>/stat` content.
     * Handles process names in parentheses containing spaces or nested parentheses.
     */
    fun parseProcStatPpid(statContent: String): Int? {
        val rparen = statContent.lastIndexOf(')')
        if (rparen <= 0 || rparen + 2 >= statContent.length) {
            return null
        }
        val fields = statContent.substring(rparen + 2).trim().split(Regex("\\s+"))
        // After ") ": field[0] = state, field[1] = ppid
        return fields.getOrNull(1)?.toIntOrNull()
    }

    /**
     * Collects all descendant PIDs of [rootPid] using BFS over a `ppid -> children` map,
     * safely guarding against cycles.
     */
    fun collectDescendantPids(rootPid: Int, procChildren: Map<Int, List<Int>>): List<Int> {
        val result = mutableListOf<Int>()
        val visited = HashSet<Int>()
        val queue = ArrayDeque<Int>()
        visited.add(rootPid)
        queue.add(rootPid)

        while (queue.isNotEmpty()) {
            val current = queue.removeFirst()
            val children = procChildren[current] ?: continue
            for (child in children) {
                if (visited.add(child)) {
                    result.add(child)
                    queue.add(child)
                }
            }
        }
        return result
    }

    /**
     * Scans `/proc` (or a custom root directory for tests) to build a `ppid -> children` map.
     */
    fun scanProcChildren(procRoot: File = File("/proc")): Map<Int, List<Int>> {
        val childrenMap = HashMap<Int, MutableList<Int>>()
        val entries = procRoot.listFiles() ?: return emptyMap()
        for (entry in entries) {
            val pid = entry.name.toIntOrNull() ?: continue
            val statFile = File(entry, "stat")
            if (!statFile.isFile) continue
            try {
                val ppid = parseProcStatPpid(statFile.readText()) ?: continue
                childrenMap.getOrPut(ppid) { mutableListOf() }.add(pid)
            } catch (_: Exception) {
                // Process may have exited during scan
            }
        }
        return childrenMap
    }

    fun collectDescendantPidsFromProc(rootPid: Int, procRoot: File = File("/proc")): List<Int> {
        return collectDescendantPids(rootPid, scanProcChildren(procRoot))
    }

    /**
     * Two-phase graceful termination:
     * 1. Send SIGTERM (15) to `-pid`, all descendants (reversed), and `pid`.
     * 2. Wait up to [graceTimeoutMs] via `process.waitFor(graceTimeoutMs, TimeUnit.MILLISECONDS)`.
     * 3. If still alive, re-collect surviving descendants and send SIGKILL (9) to `-pid`,
     *    surviving descendants (reversed), and `pid`, then `process.destroyForcibly()`.
     *
     * @return true if the process exited within [graceTimeoutMs], false if escalated to SIGKILL.
     */
    fun terminateGracefully(
        process: Process,
        graceTimeoutMs: Long = DEFAULT_GRACE_TIMEOUT_MS,
        signalSender: (Int, Int) -> Unit = ::defaultSignalSender,
        pidExtractor: (Process) -> Int? = ::extractPid,
        descendantCollector: (Int) -> List<Int> = ::collectDescendantPidsFromProc
    ): Boolean {
        val pid = pidExtractor(process)
        if (pid != null && pid > 0) {
            val descendants = descendantCollector(pid)
            safeSignal(signalSender, -pid, SIGTERM)
            for (childPid in descendants.reversed()) {
                safeSignal(signalSender, childPid, SIGTERM)
            }
            safeSignal(signalSender, pid, SIGTERM)
        } else {
            try {
                process.destroy()
            } catch (_: Exception) {
            }
        }

        val exited = try {
            process.waitFor(graceTimeoutMs.coerceAtLeast(0L), TimeUnit.MILLISECONDS)
        } catch (_: InterruptedException) {
            Thread.currentThread().interrupt()
            false
        } catch (_: Exception) {
            false
        }

        if (exited) {
            return true
        }

        if (pid != null && pid > 0) {
            val surviving = descendantCollector(pid)
            safeSignal(signalSender, -pid, SIGKILL)
            for (childPid in surviving.reversed()) {
                safeSignal(signalSender, childPid, SIGKILL)
            }
            safeSignal(signalSender, pid, SIGKILL)
        }
        try {
            process.destroyForcibly()
        } catch (_: Exception) {
        }
        return false
    }

    fun extractPid(process: Process): Int? {
        try {
            val method = process.javaClass.getMethod("pid")
            val value = method.invoke(process)
            if (value is Long && value > 0) return value.toInt()
            if (value is Int && value > 0) return value
        } catch (_: Exception) {
        }
        return try {
            val field = process.javaClass.getDeclaredField("pid")
            field.isAccessible = true
            field.getInt(process)
        } catch (_: Exception) {
            null
        }
    }

    private fun defaultSignalSender(targetPid: Int, signal: Int) {
        Os.kill(targetPid, signal)
    }

    private fun safeSignal(signalSender: (Int, Int) -> Unit, targetPid: Int, signal: Int) {
        try {
            signalSender(targetPid, signal)
        } catch (_: Exception) {
        }
    }
}
