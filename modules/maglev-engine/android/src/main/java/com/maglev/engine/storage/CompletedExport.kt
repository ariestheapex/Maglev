package com.maglev.engine.storage

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.webkit.MimeTypeMap
import androidx.documentfile.provider.DocumentFile
import java.io.File
import java.util.Locale

/** Copy only validated completed engine output to a user-granted SAF folder. */
internal object CompletedExport {
    fun verified(root: File, path: String): File {
        val base = root.canonicalFile
        val file = File(path).canonicalFile
        require(file.path.startsWith(base.path + File.separator)) { "Output outside engine storage" }
        check(file.exists()) { "Completed output missing" }
        return file
    }
    private fun folder(context: Context, uri: String): DocumentFile {
        val parsed = Uri.parse(uri)
        require(parsed.scheme == "content" && DocumentsContract.isTreeUri(parsed))
        val tree = DocumentFile.fromTreeUri(context, parsed) ?: error("Choose a storage folder")
        if (DocumentsContract.isDocumentUri(context, parsed)) {
            require(DocumentsContract.getDocumentId(parsed) == DocumentsContract.getTreeDocumentId(parsed)) {
                "Choose the destination directly in the system picker"
            }
        }
        check(tree.isDirectory && tree.canWrite()) { "Folder is not writable" }
        return tree
    }
    private fun vacant(parent: DocumentFile, name: String) {
        require(name.isNotBlank() && name !in setOf(".", "..") && name.none { it.isISOControl() || it in "/\\" })
        val normalized = java.text.Normalizer.normalize(name, java.text.Normalizer.Form.NFC).lowercase(Locale.ROOT)
        check(parent.listFiles().none { child -> child.name?.let { java.text.Normalizer.normalize(it, java.text.Normalizer.Form.NFC).lowercase(Locale.ROOT) } == normalized }) { "Destination already exists" }
    }
    private fun copy(context: Context, source: File, parent: DocumentFile, name: String, created: MutableList<DocumentFile>, budget: IntArray, depth: Int): Int {
        require(depth <= 48 && --budget[0] >= 0) { "Export exceeds entry limit" }
        vacant(parent, name)
        if (source.isDirectory) {
            val target = parent.createDirectory(name) ?: error("Cannot create folder")
            created.add(target)
            check(target.name == name) { "Provider changed the folder name" }
            var count = 0
            for (child in source.listFiles() ?: error("Cannot list completed folder")) {
                check(child.canonicalFile == File(source.canonicalFile, child.name)) { "Links are unsupported" }
                count += copy(context, child, target, child.name, created, budget, depth+1)
            }
            return count
        }
        check(source.isFile)
        val size = source.length()
        val modified = source.lastModified()
        val mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(source.extension.lowercase(Locale.ROOT)) ?: "application/octet-stream"
        val target = parent.createFile(mime, name) ?: error("Cannot create destination file")
        created.add(target)
        check(target.name == name) { "Provider changed the filename" }
        val count = source.inputStream().use { input ->
            (context.contentResolver.openOutputStream(target.uri, "w") ?: error("Cannot open destination")).use { output -> input.copyTo(output) }
        }
        check(count == size && source.length() == size && source.lastModified() == modified) { "Source changed during export" }
        return 1
    }
    fun export(context: Context, uri: String, files: List<Pair<File, String>>): Int {
        require(files.isNotEmpty() && files.size <= 10000)
        val dest = folder(context, uri)
        val created = mutableListOf<DocumentFile>()
        val budget = intArrayOf(10000)
        try {
            files.forEach { vacant(dest, it.second) }
            return files.sumOf { (file, name) -> copy(context, file, dest, name, created, budget, 0) }
        } catch (e: Exception) {
            created.asReversed().forEach { runCatching { it.delete() } }
            throw e
        }
    }
}
