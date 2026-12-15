package com.maglev.engine.soulseek

import com.aetheraesthetics.kitsura.soulseek.SearchResults
import org.json.JSONArray
import java.io.File
import com.aetheraesthetics.kitsura.soulseek.SoulseekResult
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
    private var browsed = SearchResults(20000)
    private var browsing = false
    private val worker = Executors.newSingleThreadExecutor()
    private data class Transfer(val id: String, val file: File, val name: String, val size: Long,
        var state: String = "queued")
    private var transfer: Transfer? = null
    private var batch = emptyList<Transfer>()
    private var batchRunning = false
    private var destroyed = false
    override fun definition() = ModuleDefinition {
        Name("KitsuraSoulseek")
        AsyncFunction("connect") { username: String, password: String, remember: Boolean ->
            synchronized(lock) { connectNetwork(username, password, remember) }
        }
        AsyncFunction("connectSaved") {
            synchronized(lock) {
                val (username, password) = credentials().load()
                connectNetwork(username, password, false)
            }
        }
        AsyncFunction("hasSavedCredentials") { synchronized(lock) { credentials().exists() } }
        AsyncFunction("forgetCredentials") { synchronized(lock) { credentials().forget(); true } }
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
        AsyncFunction("browsePeer") { username: String ->
            val current = synchronized(lock) {
                check(!browsing && !batchRunning && !destroyed)
                require(results.snapshot().any { it.peer == username })
                val connected = checkNotNull(session)
                browsing = true
                browsed = SearchResults(20000)
                connected
            }
            try {
                val files = current.browsePublic(username).flatMap { folder ->
                    folder.files.filter { it.filename.isNotBlank() && !it.filename.contains('\\') && !it.filename.contains('/') }
                        .map { it.copy(filename = folder.path.trimEnd('\\') + "\\" + it.filename) }
                }
                synchronized(lock) {
                    check(session === current && !destroyed)
                    browsed.accept(dev.sonora.protocol.peer.SearchResponse(username, 0, files, false, 0, 0, emptyList()))
                    browsed.snapshot().map { r -> mapOf(
                        "peer" to r.peer, "path" to r.path, "bytes" to r.bytes.toDouble(),
                        "format" to r.format, "bitrateKbps" to r.bitrateKbps?.toDouble(),
                        "sampleRateHz" to r.sampleRateHz?.toDouble(), "bitDepth" to r.bitDepth?.toDouble(),
                        "freeSlot" to r.freeSlot, "queueLength" to r.queueLength.toDouble()) }
                }
            } finally { synchronized(lock) { browsing = false } }
        }
        AsyncFunction("startDownload") { peer: String, path: String, bytes: Double ->
            synchronized(lock) { enqueue(listOf(findOffer(peer, path, bytes))) }
        }
        AsyncFunction("startBatch") { encoded: String ->
            synchronized(lock) {
                require(encoded.length <= 2_000_000)
                val items = JSONArray(encoded)
                require(items.length() in 1..100)
                val offers = (0 until items.length()).map { i ->
                    val item = items.getJSONObject(i)
                    findOffer(item.getString("peer"), item.getString("path"), item.getDouble("bytes"))
                }.distinctBy { Triple(it.peer, it.path, it.bytes) }
                enqueue(offers)
            }
        }
        AsyncFunction("queueSnapshot") {
            synchronized(lock) { batch.map { item -> mapOf(
                "id" to item.id, "name" to item.name, "state" to item.state,
                "bytes" to item.size.toDouble(), "received" to (if (item.state == "completed") item.size else item.file.length()).toDouble()) } }
        }
        AsyncFunction("cancelWaiting") {
            synchronized(lock) {
                batch.filter { it.state == "queued" }.forEach { it.state = "cancelled" }
                true
            }
        }
        AsyncFunction("transferSnapshot") {
            synchronized(lock) { transfer?.let { item -> mapOf(
                "id" to item.id, "name" to item.name, "state" to item.state,
                "bytes" to item.size.toDouble(), "received" to (if (item.state == "completed") item.size else item.file.length()).toDouble()) } }
        }
        AsyncFunction("disconnect") { synchronized(lock) {
            check(!batchRunning && !browsing) { "Transfer or browse in progress" }; disconnect(); true
        } }
        OnDestroy { synchronized(lock) { destroyed = true; session?.cancelActiveDownload(); disconnect(); worker.shutdownNow() } }
    }
    private fun credentials() = SoulseekCredentials(checkNotNull(appContext.reactContext))
    // Returns whether requested credential storage succeeded. Network login remains usable if storage fails.
    private fun connectNetwork(username: String, password: String, remember: Boolean): Boolean {
        require(username.isNotBlank() && password.isNotEmpty()) { "Network credentials required" }
        check(!destroyed && !batchRunning && !browsing) { "Transfer or browse in progress" }
        disconnect()
        val candidate = SoulseekSession(username, password, listenPort = 0, maxConcurrentPeers = 24)
        try {
            if (candidate.connect() !is LoginResponse.Success) error("Soulseek rejected login")
            session = candidate
        } catch (e: Exception) {
            candidate.close()
            throw IllegalStateException("Soulseek connection failed or login rejected")
        }
        return !remember || runCatching { credentials().save(username, password) }.isSuccess
    }
    private fun findOffer(peer: String, path: String, bytes: Double): SoulseekResult {
        require(bytes.isFinite() && bytes > 0 && bytes <= 9007199254740991.0 && bytes == bytes.toLong().toDouble())
        return (results.snapshot() + browsed.snapshot()).firstOrNull { it.peer == peer && it.path == path && it.bytes == bytes.toLong() }
            ?: error("Search result expired; search again")
    }
    // Called with lock held. Snapshot validated offers before new searches replace them.
    private fun enqueue(offers: List<SoulseekResult>): String {
        check(!destroyed && !batchRunning && !browsing) { "Download queue busy or module closed" }
        val current = checkNotNull(session) { "Not connected" }
        val root = File(checkNotNull(appContext.reactContext).filesDir, "kitsura-soulseek")
        check(root.isDirectory || root.mkdirs())
        val total = offers.fold(0L) { sum, offer -> Math.addExact(sum, offer.bytes) }
        check(root.usableSpace > total) { "Not enough storage" }
        val items = offers.map { offer ->
            val id = UUID.randomUUID().toString()
            val name = offer.path.substringAfterLast('\\').substringAfterLast('/')
                .map { if (it.isLetterOrDigit() || it in " ._-()") it else '_' }.joinToString("")
                .trim(' ', '.').take(100).ifBlank { "download" }
            Transfer(id, File(File(root, id), "payload.part"), name, offer.bytes)
        }
        batch = items
        batchRunning = true
        transfer = null
        worker.execute {
            try {
                for ((offer, item) in offers.zip(items)) {
                    val start = synchronized(lock) {
                        if (destroyed || item.state != "queued") false
                        else { item.state = "downloading"; transfer = item; true }
                    }
                    if (!start) continue
                    val dir = checkNotNull(item.file.parentFile)
                    val outcome = runCatching {
                        check(root.usableSpace > item.size && dir.mkdir())
                        current.download(offer.peer, offer.path, item.file, item.size)
                    }.getOrNull()
                    synchronized(lock) {
                        item.state = if (!destroyed && outcome is DownloadOutcome.Completed && item.file.length() == item.size &&
                            item.file.renameTo(File(dir, if (item.name == "payload.part") "download.part.file" else item.name))) "completed" else "failed"
                        if (item.state == "failed") { item.file.delete(); dir.delete() }
                    }
                }
            } finally {
                synchronized(lock) {
                    items.filter { it.state == "queued" || it.state == "downloading" }.forEach { it.state = "failed" }
                    batchRunning = false
                }
            }
        }
        return items.first().id
    }
    private fun disconnect() {
        session?.close()
        session = null
        token = null
        results = SearchResults()
        browsed = SearchResults(20000)
    }
}
