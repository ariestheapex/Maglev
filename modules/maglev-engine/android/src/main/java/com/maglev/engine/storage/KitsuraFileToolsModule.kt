package com.maglev.engine.storage

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import androidx.core.content.FileProvider
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest
import org.json.JSONArray
import org.json.JSONObject

class KitsuraFileToolsModule : Module() {
    override fun definition() = ModuleDefinition {
        Name("KitsuraFileTools")
        AsyncFunction("hashCandidates") { request: String ->
            val context = appContext.reactContext ?: error("Context unavailable")
            val entries = JSONArray(request)
            require(entries.length() <= 1000)
            val groups = linkedMapOf<String, MutableList<String>>()
            var remaining = 2L * 1024 * 1024 * 1024
            var skipped = 0
            for (i in 0 until entries.length()) {
                val entry = entries.getJSONObject(i)
                val uri = Uri.parse(entry.getString("uri"))
                val expected = entry.getLong("size")
                if (expected < 0 || expected > remaining || uri.scheme !in setOf("content", "file")) {
                    skipped++
                    continue
                }
                try {
                    val digest = MessageDigest.getInstance("SHA-256")
                    var count = 0L
                    context.contentResolver.openInputStream(uri)?.use { input ->
                        val buffer = ByteArray(65536)
                        while (true) {
                            val n = input.read(buffer)
                            if (n < 0) break
                            remaining -= n
                            count += n
                            check(remaining >= 0 && count <= expected) { "Scan limit or file size changed" }
                            digest.update(buffer, 0, n)
                        }
                    } ?: error("Cannot read file")
                    check(count == expected)
                    val key = "$count:" + digest.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
                    groups.getOrPut(key) { mutableListOf() }.add(entry.getString("label"))
                } catch (_: Exception) {
                    skipped++
                    if (remaining <= 0) {
                        skipped += entries.length() - i - 1
                        break
                    }
                }
            }
            val duplicates = JSONArray()
            groups.values.filter { it.size > 1 }.forEach { duplicates.put(JSONArray(it)) }
            JSONObject().put("groups", duplicates).put("skipped", skipped).toString()
        }

        AsyncFunction("shareFiles") { request: String ->
            val context = appContext.reactContext ?: error("Context unavailable")
            val entries = JSONArray(request)
            require(entries.length() in 1..100)
            val uris = arrayListOf<Uri>()
            for (i in 0 until entries.length()) {
                val uri = Uri.parse(entries.getString(i))
                val shareUri = when (uri.scheme) {
                    "content" -> uri
                    "file" -> FileProvider.getUriForFile(context,
                        context.packageName + ".maglev.fileprovider", File(requireNotNull(uri.path)))
                    else -> error("Unsupported file URI")
                }
                uris.add(shareUri)
            }
            val intent = Intent(if (uris.size == 1) Intent.ACTION_SEND else Intent.ACTION_SEND_MULTIPLE)
            intent.type = if (uris.size == 1) context.contentResolver.getType(uris[0]) ?: "application/octet-stream" else "*/*"
            if (uris.size == 1) intent.putExtra(Intent.EXTRA_STREAM, uris[0])
            else intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
            val clip = ClipData.newUri(context.contentResolver, "Kitsura files", uris[0])
            uris.drop(1).forEach { clip.addItem(ClipData.Item(it)) }
            intent.clipData = clip
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            context.startActivity(Intent.createChooser(intent, "Share files").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            true
        }
    }
}
