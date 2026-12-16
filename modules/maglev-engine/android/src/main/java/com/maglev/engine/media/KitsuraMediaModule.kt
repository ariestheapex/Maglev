package com.maglev.engine.media

import android.media.MediaMetadataRetriever
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class KitsuraMediaModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("KitsuraMedia")
        AsyncFunction("editFlacCopy") { uri: String, tags: Map<String, String> ->
            val context = appContext.reactContext
                ?: error("Context unavailable")
            val source = Uri.parse(uri)
            require(source.scheme == "content" || source.scheme == "file")

            val output = java.io.File.createTempFile(
                "kitsura-edited-", ".flac", context.cacheDir)

            try {
                context.contentResolver.openInputStream(source)?.use { input ->
                    output.outputStream().use { input.copyTo(it) }
                } ?: error("Cannot read source")

                val allowed = setOf("title", "artist", "album",
                    "albumArtist", "genre", "year", "track", "disc")

                val fields = org.json.JSONArray()
                tags.filterKeys { it in allowed }.forEach { (key, value) ->
                    fields.put(org.json.JSONArray().put(key).put(value))
                }

                var artwork: java.io.File? = null
                try {
                    when (tags["artworkAction"]) {
                        "remove" -> fields.put(
                            org.json.JSONArray().put("artworkRemove").put("true"))
                        "replace" -> {
                            val imageUri = Uri.parse(
                                tags["artworkUri"] ?: error("No artwork selected"))
                            require(imageUri.scheme == "content" || imageUri.scheme == "file")

                            val image = java.io.File.createTempFile(
                                "kitsura-artwork-", ".img", context.cacheDir)
                            artwork = image

                            context.contentResolver.openInputStream(imageUri)?.use { input ->
                                image.outputStream().use { out ->
                                    val buffer = ByteArray(8192)
                                    var total = 0
                                    while (true) {
                                        val count = input.read(buffer)
                                        if (count < 0) break
                                        total += count
                                        require(total <= 5 * 1024 * 1024) {
                                            "Artwork exceeds 5 MB"
                                        }
                                        out.write(buffer, 0, count)
                                    }
                                }
                            } ?: error("Cannot read artwork")

                            val opts = android.graphics.BitmapFactory.Options()
                            opts.inJustDecodeBounds = true
                            android.graphics.BitmapFactory.decodeFile(image.absolutePath, opts)
                            require(opts.outMimeType == "image/jpeg" ||
                                opts.outMimeType == "image/png")
                            require(opts.outWidth in 1..4096 &&
                                opts.outHeight in 1..4096)

                            fields.put(org.json.JSONArray()
                                .put("artworkPath").put(image.absolutePath))
                        }
                    }
                val result = KitsuraFlacNative.edit(
                    output.absolutePath, fields.toString()
                ) ?: error("Native metadata engine unavailable")

                check(result.isEmpty()) { result }
                } finally {
                    artwork?.delete()
                }

                Uri.fromFile(output).toString()
            } catch (e: Throwable) {
                output.delete()
                throw e
            }
        }
        AsyncFunction("editMp3Copy") { uri: String, tags: Map<String, String> ->
            val context = appContext.reactContext
                ?: error("Context unavailable")
            val source = Uri.parse(uri)
            require(source.scheme == "content" || source.scheme == "file")
            val input = java.io.File.createTempFile("kitsura-source-", ".mp3", context.cacheDir)
            val output = java.io.File(context.cacheDir,
                "kitsura-edited-" + java.util.UUID.randomUUID() + ".mp3")
            try {
                context.contentResolver.openInputStream(source)?.use { stream ->
                    input.outputStream().use { stream.copyTo(it) }
                } ?: error("Cannot read source")
                val mp3 = com.mpatric.mp3agic.Mp3File(input.absolutePath)
                val tag = mp3.id3v2Tag ?: com.mpatric.mp3agic.ID3v24Tag()
                tags["title"]?.let { tag.title = it }
                tags["artist"]?.let { tag.artist = it }
                tags["album"]?.let { tag.album = it }
                tags["albumArtist"]?.let { tag.albumArtist = it }
                tags["year"]?.let { tag.year = it }
                tags["track"]?.let { tag.track = it }

                if (tags["artworkAction"] == "remove") {
                    tag.clearAlbumImage()
                } else if (tags["artworkAction"] == "replace") {
                    val imageUri = Uri.parse(tags["artworkUri"] ?: error("No artwork selected"))
                    require(imageUri.scheme == "content" || imageUri.scheme == "file")
                    val bytes = context.contentResolver.openInputStream(imageUri)?.use { stream ->
                        val out = java.io.ByteArrayOutputStream()
                        val buffer = ByteArray(8192)
                        while (true) {
                            val count = stream.read(buffer)
                            if (count < 0) break
                            require(out.size() + count <= 5 * 1024 * 1024) {
                                "Artwork exceeds 5 MB"
                            }
                            out.write(buffer, 0, count)
                        }
                        out.toByteArray()
                    } ?: error("Cannot read artwork")
                    val options = android.graphics.BitmapFactory.Options()
                    options.inJustDecodeBounds = true
                    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
                    val mime = options.outMimeType
                    require(mime == "image/jpeg" || mime == "image/png")
                    require(options.outWidth in 1..4096 && options.outHeight in 1..4096)
                    tag.setAlbumImage(bytes, mime)
                }
                tags["genreCode"]?.takeIf { it.isNotBlank() }?.let {
                    val genre = it.toIntOrNull() ?: error("Invalid genre code")
                    require(genre in 0..125)
                    tag.genre = genre
                }
                tags["disc"]?.takeIf { it.isNotBlank() }?.let {
                    require(it.matches(Regex("[1-9][0-9]*(/[1-9][0-9]*)?")))
                    tag.partOfSet = it
                }
                tags["genre"]?.takeIf { it.isNotBlank() }?.let {
                    tag.setGenreDescription(it)
                }
                mp3.id3v2Tag = tag
                mp3.save(output.absolutePath)
                Uri.fromFile(output).toString()
            } catch (e: Exception) {
                output.delete()
                throw e
            } finally {
                input.delete()
            }
        }
        AsyncFunction("readArtwork") { uri: String ->
            val context = appContext.reactContext
                ?: error("Context unavailable")
            val source = Uri.parse(uri)
            require(source.scheme == "content" || source.scheme == "file")
            val reader = MediaMetadataRetriever()
            try {
                reader.setDataSource(context, source)
                val bytes = reader.embeddedPicture
                if (bytes == null || bytes.size > 1024 * 1024) null
                else {
                    val opts = android.graphics.BitmapFactory.Options()
                    opts.inJustDecodeBounds = true
                    android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
                    val mime = opts.outMimeType
                    if ((mime == "image/jpeg" || mime == "image/png") &&
                        opts.outWidth in 1..4096 && opts.outHeight in 1..4096)
                        "data:" + mime + ";base64," +
                            android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)
                    else null
                }
            } finally {
                reader.release()
            }
        }
        AsyncFunction("inspect") { uri: String ->
            val context = appContext.reactContext
                ?: error("Context unavailable")
            val source = Uri.parse(uri)
            require(source.scheme == "content" || source.scheme == "file")
            val reader = MediaMetadataRetriever()
            try {
                reader.setDataSource(context, source)
                val keys = mapOf(
                    "title" to MediaMetadataRetriever.METADATA_KEY_TITLE,
                    "artist" to MediaMetadataRetriever.METADATA_KEY_ARTIST,
                    "album" to MediaMetadataRetriever.METADATA_KEY_ALBUM,
                    "albumArtist" to MediaMetadataRetriever.METADATA_KEY_ALBUMARTIST,
                    "genre" to MediaMetadataRetriever.METADATA_KEY_GENRE,
                    "year" to MediaMetadataRetriever.METADATA_KEY_YEAR,
                    "track" to MediaMetadataRetriever.METADATA_KEY_CD_TRACK_NUMBER,
                    "disc" to MediaMetadataRetriever.METADATA_KEY_DISC_NUMBER,
                    "durationMs" to MediaMetadataRetriever.METADATA_KEY_DURATION,
                    "mimeType" to MediaMetadataRetriever.METADATA_KEY_MIMETYPE,
                    "width" to MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH,
                    "height" to MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT,
                    "bitrate" to MediaMetadataRetriever.METADATA_KEY_BITRATE
                )
                keys.mapValues { reader.extractMetadata(it.value) }
            } finally {
                reader.release()
            }
        }
    }
}
