package com.maglev.engine.media

import android.media.MediaMetadataRetriever
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class KitsuraMediaModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("KitsuraMedia")
        AsyncFunction("inspect") { uri: String ->
            val context = appContext.reactContext
                ?: error("Context unavailable")
            val source = Uri.parse(uri)
            require(source.scheme == "content" || source.scheme == "file")
            val reader = MediaMetadataRetriever()
            try {
                reader.setDataSource(context, source)
                val keys = mapOf(
                    "title" to 7,
                    "artist" to 2,
                    "album" to 1,
                    "albumArtist" to 13,
                    "genre" to 6,
                    "year" to 8,
                    "track" to 0,
                    "disc" to 14,
                    "durationMs" to 9,
                    "mimeType" to 12,
                    "width" to 18,
                    "height" to 19,
                    "bitrate" to 20
                )
                keys.mapValues { reader.extractMetadata(it.value) }
            } finally {
                reader.release()
            }
        }
    }
}
