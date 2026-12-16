package com.maglev.engine.archive

import android.content.Context
import android.net.Uri
import java.io.File
import java.util.UUID
import org.json.JSONObject

internal object KitsuraArchiveStorage {
    private const val LIMIT = 2147483648L

    @Synchronized
    fun execute(
        context: Context,
        uri: String,
        filename: String,
        format: String,
        operation: String,
        password: String
    ): JSONObject {
        require(format in setOf("7z", "zip"))
        require(operation in setOf("inspect", "extract", "compress"))
        require(filename.isNotBlank())
        require(filename != "." && filename != "..")
        require(!filename.contains('/') &&
            !filename.contains(92.toChar()) &&
            !filename.contains(0.toChar()) &&
            !filename.contains(':'))

        val sourceUri = Uri.parse(uri)
        require(sourceUri.scheme in setOf("content", "file"))

        val root = File(context.cacheDir, "kitsura-archives")
        check(root.isDirectory || root.mkdirs())

        val job = File(root, UUID.randomUUID().toString())
        check(job.mkdir())

        var keep = false

        try {
            val inputDir = File(job, "input")
            check(inputDir.mkdir())
            val source = File(inputDir, filename)

            context.contentResolver.openInputStream(sourceUri)?.use { input ->
                source.outputStream().use { output ->
                    val buffer = ByteArray(65536)
                    var total = 0L

                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        total += n
                        require(total <= LIMIT) {
                            "Source exceeds archive limit"
                        }
                        output.write(buffer, 0, n)
                    }
                }
            } ?: error("Unable to read source")

            val destination = File(job,
                if (operation == "compress")
                    "result.$format" else "extracted")

            val request = JSONObject()
                .put("source", source.absolutePath)
                .put("destination", destination.absolutePath)
                .put("format", format)
                .put("operation", operation)
                .put("password", password)

            val response = JSONObject(
                KitsuraArchiveNative.execute(request.toString())
                    ?: error("Archive engine unavailable")
            )

            check(response.optBoolean("ok")) {
                "Archive operation failed"
            }

            if (operation != "inspect") {
                check(destination.exists())
                response.put("outputUri",
                    Uri.fromFile(destination).toString())
                response.put("jobId", job.name)
                check(inputDir.deleteRecursively())
                keep = true
            }

            return response

        } finally {
            if (!keep) job.deleteRecursively()
        }
    }

    @Synchronized
    fun compressSelection(context: Context, encoded: String, password: String): JSONObject {
        val inputs = org.json.JSONArray(encoded)
        require(inputs.length() in 1..10000)
        val root = File(context.cacheDir, "kitsura-archives")
        check(root.isDirectory || root.mkdirs())
        val job = File(root, UUID.randomUUID().toString())
        check(job.mkdir())
        var keep = false
        try {
            val source = File(job, "files")
            check(source.mkdir())
            var remaining = LIMIT
            val names = mutableSetOf<String>()
            for (i in 0 until inputs.length()) {
                val item = inputs.getJSONObject(i)
                val name = item.getString("name")
                val parts = name.split('/')
                require(parts.size <= 64 && parts.all { part ->
                    part.isNotBlank() && part != "." && part != ".." &&
                    !part.endsWith('.') && !part.endsWith(' ') &&
                    part.toByteArray(Charsets.UTF_8).size <= 255 &&
                    part.none { it.code < 32 || it.code == 127 || it in "\\:*?\"<>|" }
                })
                require(names.add(java.text.Normalizer.normalize(name,
                    java.text.Normalizer.Form.NFC).lowercase(java.util.Locale.ROOT)))
                val target = File(source, name)
                check(target.canonicalPath.startsWith(source.canonicalPath + File.separator))
                if (item.optBoolean("directory")) {
                    check(target.mkdirs() || target.isDirectory)
                    continue
                }
                val uri = Uri.parse(item.getString("uri"))
                require(uri.scheme in setOf("content", "file"))
                val parent = requireNotNull(target.parentFile)
                check(parent.mkdirs() || parent.isDirectory)
                check(target.createNewFile())
                context.contentResolver.openInputStream(uri)?.use { input ->
                    target.outputStream().use { output ->
                        val buffer = ByteArray(65536)
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            require(n.toLong() <= remaining) { "Source exceeds archive limit" }
                            remaining -= n
                            output.write(buffer, 0, n)
                        }
                    }
                } ?: error("Cannot read selected file")
            }
            val destination = File(job, "result.7z")
            val request = JSONObject().put("source", source.absolutePath)
                .put("destination", destination.absolutePath).put("format", "7z")
                .put("operation", "compress").put("password", password)
            val response = JSONObject(KitsuraArchiveNative.execute(request.toString())
                ?: error("Archive engine unavailable"))
            check(response.optBoolean("ok") && destination.isFile) { "Compression failed" }
            check(source.deleteRecursively())
            response.put("outputUri", Uri.fromFile(destination).toString())
            response.put("jobId", job.name)
            keep = true
            return response
        } finally {
            if (!keep) job.deleteRecursively()
        }
    }

    @Synchronized
    fun cleanup(context: Context, jobId: String): Boolean {
        require(UUID.fromString(jobId).toString() == jobId)
        val root = File(context.cacheDir, "kitsura-archives")
        return File(root, jobId).deleteRecursively()
    }
}
