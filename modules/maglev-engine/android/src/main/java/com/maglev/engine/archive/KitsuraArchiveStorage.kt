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
    fun cleanup(context: Context, jobId: String): Boolean {
        require(UUID.fromString(jobId).toString() == jobId)
        val root = File(context.cacheDir, "kitsura-archives")
        return File(root, jobId).deleteRecursively()
    }
}
