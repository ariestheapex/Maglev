package com.maglev.engine.soulseek

import com.aetheraesthetics.kitsura.soulseek.SearchResults
import java.io.File
import java.util.UUID
import java.util.concurrent.Executors
import dev.sonora.protocol.DownloadOutcome
import dev.sonora.protocol.SoulseekSession
import dev.sonora.protocol.server.LoginResponse
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class KitsuraSoulseekModule : Module() {
    private val lock = Any()
    private var session: SoulseekSession? = null
    private var token: Long? = null
    private var results = SearchResults()
    private val worker = Executors.newSingleThreadExecutor()
    private data class Transfer(val id: String, val file: File, val name: String, val size: Long,
        var state: String = "downloading")
    private var transfer: Transfer? = null
    private var destroyed = false
    override fun definition() = ModuleDefinition {
        Name("KitsuraSoulseek")
        AsyncFunction("connect") { username: String, password: String ->
            synchronized(lock) {
                require(username.isNotBlank() && password.isNotEmpty()) { "Network credentials required" }
                check(transfer?.state != "downloading") { "Download in progress" }
                disconnect()
                val candidate = SoulseekSession(username, password, listenPort = 0, maxConcurrentPeers = 24)
                try {
                    if (candidate.connect() !is LoginResponse.Success) error("Soulseek rejected login")
                    session = candidate
                    true
                } catch (e: Exception) {
                    candidate.close()
                    throw IllegalStateException("Soulseek connection failed or login rejected")
                }
            }
        }
        AsyncFunction("search") { query: String ->
            synchronized(lock) {
                val current = checkNotNull(session) { "Not connected" }
                token?.let(current::cancelSearch)
                val collector = SearchResults(1000)
                results = collector
                token = current.search(query.take(256), collector::accept)
                token.toString()
            }
        }
        AsyncFunction("snapshot") { id: String ->
            synchronized(lock) {
                if (id != token?.toString()) emptyList<Map<String, Any?>>()
                else results.snapshot().map { r -> mapOf(
                    "peer" to r.peer, "path" to r.path, "bytes" to r.bytes.toDouble(),
                    "format" to r.format, "bitrateKbps" to r.bitrateKbps?.toDouble(),
                    "sampleRateHz" to r.sampleRateHz?.toDouble(), "bitDepth" to r.bitDepth?.toDouble(),
                    "freeSlot" to r.freeSlot, "queueLength" to r.queueLength.toDouble()) }
            }
        }
        AsyncFunction("stopSearch") { id: String ->
            synchronized(lock) { if (id == token?.toString()) token?.let { session?.cancelSearch(it) }; true }
        }
        AsyncFunction("startDownload") { peer: String, path: String, bytes: Double ->
            synchronized(lock) {
                check(!destroyed && transfer?.state != "downloading") { "Download in progress or module closed" }
                val current = checkNotNull(session) { "Not connected" }
                require(bytes.isFinite() && bytes > 0 && bytes <= 9007199254740991.0 && bytes == bytes.toLong().toDouble())
                val offer = results.snapshot().firstOrNull { it.peer == peer && it.path == path && it.bytes == bytes.toLong() }
                    ?: error("Search result expired; search again")
                val root = File(checkNotNull(appContext.reactContext).filesDir, "kitsura-soulseek")
                check(root.isDirectory || root.mkdirs()) { "Cannot create download folder" }
                check(root.usableSpace > offer.bytes) { "Not enough storage" }
                val id = UUID.randomUUID().toString()
                val dir = File(root, id)
                check(dir.mkdir())
                val name = offer.path.substringAfterLast('\\').substringAfterLast('/')
                    .map { if (it.isLetterOrDigit() || it in " ._-()") it else '_' }.joinToString("")
                    .trim(' ', '.').take(100).ifBlank { "download" }
                val item = Transfer(id, File(dir, "payload.part"), name, offer.bytes)
                transfer = item
                worker.execute {
                    val outcome = runCatching { current.download(offer.peer, offer.path, item.file, item.size) }.getOrNull()
                    synchronized(lock) {
                        item.state = if (!destroyed && outcome is DownloadOutcome.Completed && item.file.length() == item.size &&
                            item.file.renameTo(File(dir, if (name == "payload.part") "download.part.file" else name))) "completed" else "failed"
                    }
                }
                id
            }
        }
        AsyncFunction("transferSnapshot") {
            synchronized(lock) { transfer?.let { item -> mapOf(
                "id" to item.id, "name" to item.name, "state" to item.state,
                "bytes" to item.size.toDouble(), "received" to (if (item.state == "completed") item.size else item.file.length()).toDouble()) } }
        }
        AsyncFunction("disconnect") { synchronized(lock) {
            check(transfer?.state != "downloading") { "Download in progress" }; disconnect(); true
        } }
        OnDestroy { synchronized(lock) { destroyed = true; session?.cancelActiveDownload(); disconnect(); worker.shutdownNow() } }
    }
    private fun disconnect() {
        session?.close()
        session = null
        token = null
        results = SearchResults()
    }
}
