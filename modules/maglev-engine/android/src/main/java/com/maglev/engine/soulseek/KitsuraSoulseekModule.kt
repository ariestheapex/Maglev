package com.maglev.engine.soulseek

import com.aetheraesthetics.kitsura.soulseek.SearchResults
import dev.sonora.protocol.SoulseekSession
import dev.sonora.protocol.server.LoginResponse
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class KitsuraSoulseekModule : Module() {
    private val lock = Any()
    private var session: SoulseekSession? = null
    private var token: Long? = null
    private var results = SearchResults()
    override fun definition() = ModuleDefinition {
        Name("KitsuraSoulseek")
        AsyncFunction("connect") { username: String, password: String ->
            synchronized(lock) {
                require(username.isNotBlank() && password.isNotEmpty()) { "Network credentials required" }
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
        AsyncFunction("disconnect") { synchronized(lock) { disconnect(); true } }
        OnDestroy { synchronized(lock) { disconnect() } }
    }
    private fun disconnect() {
        session?.close()
        session = null
        token = null
        results = SearchResults()
    }
}
