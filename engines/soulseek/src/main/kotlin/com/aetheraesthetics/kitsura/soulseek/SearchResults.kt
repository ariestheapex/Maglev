package com.aetheraesthetics.kitsura.soulseek

import dev.sonora.protocol.peer.SearchResponse
import java.util.Locale

data class SoulseekResult(val peer: String, val path: String, val bytes: Long, val format: String?, val bitrateKbps: Long?, val sampleRateHz: Long?, val bitDepth: Long?, val freeSlot: Boolean, val queueLength: Long)

/** Public files only. Counts unique peer/path/size offers, not unique media recordings. */
class SearchResults(private val limit: Int = 5000) {
    init { require(limit > 0) }
    private val offers = LinkedHashMap<Triple<String, String, Long>, SoulseekResult>()
    @Synchronized fun accept(response: SearchResponse) {
        for (file in response.files) {
            if (file.size < 0 || file.filename.isBlank()) continue
            val key = Triple(response.username, file.filename, file.size)
            if (key !in offers && offers.size >= limit) continue
            val format = file.filename.substringAfterLast('\\').substringAfterLast('/').substringAfterLast('.', "").lowercase(Locale.ROOT).takeIf { it in setOf("flac", "mp3", "wav", "aac", "m4a", "alac", "ogg", "opus", "mp4", "mkv", "webm") }
            offers[key] = SoulseekResult(response.username, file.filename, file.size, format, file.attributes.bitrateKbps, file.attributes.sampleRateHz, file.attributes.bitDepth, response.hasFreeUploadSlot, response.queueLength)
        }
    }
    @Synchronized fun snapshot(): List<SoulseekResult> = offers.values.toList()
}
