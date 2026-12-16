package com.maglev.engine.share

import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.xml.parsers.DocumentBuilderFactory
import javax.xml.transform.TransformerFactory
import javax.xml.transform.dom.DOMSource
import javax.xml.transform.stream.StreamResult
import org.w3c.dom.Element

class KitsuraSyncModule : Module() {
    private val lock = Any()
    private val context get() = checkNotNull(appContext.reactContext)
    private val root get() = File(context.noBackupFilesDir, "kitsura-sync").apply { check(isDirectory || mkdirs()) }
    private val home get() = File(root, "syncthing").apply { check(isDirectory || mkdirs()) }
    private val workspace get() = File(root, "shared").apply { check(isDirectory || mkdirs()) }
    private val cloudConfig get() = File(root, "rclone.conf")
    private var daemon: Process? = null
    private fun binary(name: String) = File(context.applicationInfo.nativeLibraryDir, "libkitsura_$name.so")
    private fun available(name: String) = android.os.Build.VERSION.SDK_INT >= 26 && binary(name).let { it.isFile && it.canExecute() }
    private fun builder(name: String, args: List<String>): ProcessBuilder {
        check(available(name)) { "Engine not packaged for this device" }
        return ProcessBuilder(listOf(binary(name).absolutePath) + args).directory(root).apply {
            environment()["HOME"] = root.absolutePath
            environment()["TMPDIR"] = context.cacheDir.absolutePath
            redirectError(File("/dev/null"))
        }
    }
    private fun command(name: String, args: List<String>, stdin: String? = null, seconds: Long = 300) {
        val p = builder(name, args).redirectOutput(File("/dev/null")).start()
        try {
            p.outputStream.use { out -> if (stdin != null) out.write((stdin + "\n").toByteArray(Charsets.UTF_8)) }
            check(p.waitFor(seconds, TimeUnit.SECONDS)) { "Engine timed out" }
            check(p.exitValue() == 0) { "Engine operation failed" }
        } finally { if (p.isAlive) p.destroyForcibly() }
    }
    private fun copyUri(raw: String, target: File, limit: Long) {
        val uri = Uri.parse(raw)
        require(uri.scheme in setOf("content", "file"))
        try {
            check(target.createNewFile())
            context.contentResolver.openInputStream(uri)?.use { input ->
                target.outputStream().use { out ->
                    val buffer = ByteArray(65536); var left = limit
                    while (true) {
                        val n = input.read(buffer); if (n < 0) break
                        check(n.toLong() <= left) { "File exceeds transfer limit" }
                        left -= n; out.write(buffer, 0, n)
                    }
                }
            } ?: error("Cannot read selected file")
        } catch (e: Exception) { target.delete(); throw e }
    }
    private fun filename(raw: String): String {
        require(raw.length in 1..200 && raw != "." && raw != ".." && !raw.startsWith('.') && raw.none { it.isISOControl() || it in "\\/:*?\"<>|" })
        return raw
    }
    private fun remote(raw: String): String {
        require(raw.length in 3..1024 && raw.none { it.isISOControl() || it == '\\' })
        val name = raw.substringBefore(':'); val path = raw.substringAfter(':', "")
        require(name.matches(Regex("[A-Za-z0-9][A-Za-z0-9 _-]{0,63}")) && path.isNotBlank() && !path.startsWith('/') && path.split('/').none { it.isBlank() || it == "." || it == ".." })
        return raw
    }
    private fun stopSync() {
        val p = daemon ?: return
        p.destroy()
        if (!p.waitFor(5, TimeUnit.SECONDS)) { p.destroyForcibly(); p.waitFor(2, TimeUnit.SECONDS) }
        daemon = null
    }
    private fun startSync(password: String): String {
        check(available("syncthing"))
        if (daemon?.isAlive == true) return "http://127.0.0.1:8384"
        require(password.length in 12..128 && password.none { it.isISOControl() }) { "Use a GUI password of at least 12 characters" }
        val cfg = File(home, "config.xml")
        val first = !cfg.exists()
        command("syncthing", listOf("generate", "--home=${home.absolutePath}", "--gui-user=kitsura", "--gui-password=-", "--no-port-probing"), password, 60)
        // Configure the first-run folder before the daemon can contact any peer.
        val factory = DocumentBuilderFactory.newInstance()
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
        val doc = factory.newDocumentBuilder().parse(cfg)
        if (first) {
            val folders = doc.getElementsByTagName("folder")
            for (i in 0 until folders.length) {
                val f = folders.item(i) as Element
                f.setAttribute("path", workspace.absolutePath)
                f.setAttribute("type", "sendonly")
                f.setAttribute("paused", "true")
            }
            for (tag in listOf("globalAnnounceEnabled", "relaysEnabled", "natEnabled")) {
                val nodes = doc.getElementsByTagName(tag)
                for (i in 0 until nodes.length) nodes.item(i).textContent = "false"
            }
            val tmp = File(home, "config.kitsura.tmp")
            TransformerFactory.newInstance().newTransformer().transform(DOMSource(doc), StreamResult(tmp))
            check(tmp.renameTo(cfg)) { "Cannot install private configuration" }
        }
        val p = builder("syncthing", listOf("serve", "--home=${home.absolutePath}", "--gui-address=127.0.0.1:8384", "--no-browser", "--no-restart", "--no-upgrade")).redirectOutput(File("/dev/null")).start()
        daemon = p
        Thread.sleep(1200)
        check(p.isAlive) { "Syncthing failed to start" }
        return "http://127.0.0.1:8384"
    }
    override fun definition() = ModuleDefinition {
        Name("KitsuraSync")
        AsyncFunction("status") { synchronized(lock) { mapOf("syncthing" to available("syncthing"), "rclone" to available("rclone"), "running" to (daemon?.isAlive == true), "configured" to cloudConfig.isFile) } }
        AsyncFunction("startSync") { password: String -> synchronized(lock) { startSync(password) } }
        AsyncFunction("stopSync") { synchronized(lock) { stopSync(); true } }
        AsyncFunction("workspace") { synchronized(lock) { Uri.fromFile(workspace).toString() } }
        AsyncFunction("stageSync") { uri: String, raw: String -> synchronized(lock) {
            val target = File(workspace, filename(raw)); check(!target.exists()) { "File already exists" }
            val temp = File(root, UUID.randomUUID().toString())
            try { copyUri(uri, temp, 2L * 1024 * 1024 * 1024); check(!target.exists() && temp.renameTo(target)) }
            finally { temp.delete() }
            true
        } }
        AsyncFunction("importConfig") { uri: String -> synchronized(lock) {
            val temp = File(root, UUID.randomUUID().toString())
            try { copyUri(uri, temp, 1024L * 1024); check(temp.renameTo(cloudConfig)) }
            finally { temp.delete() }
            true
        } }
        AsyncFunction("forgetConfig") { synchronized(lock) { !cloudConfig.exists() || cloudConfig.delete() } }
        AsyncFunction("upload") { uri: String, destination: String -> synchronized(lock) {
            check(cloudConfig.isFile); val target = remote(destination)
            val temp = File(root, UUID.randomUUID().toString())
            try {
                copyUri(uri, temp, 2L * 1024 * 1024 * 1024)
                command("rclone", listOf("copyto", temp.absolutePath, target, "--config", cloudConfig.absolutePath, "--immutable", "--retries", "1", "--low-level-retries", "2", "--contimeout", "15s", "--timeout", "30s"))
            } finally { temp.delete() }
            true
        } }
        AsyncFunction("download") { source: String -> synchronized(lock) {
            check(cloudConfig.isFile); val path = remote(source)
            val job = File(context.cacheDir, "kitsura-cloud-" + UUID.randomUUID()).apply { check(mkdir()) }
            val output = File(job, filename(path.substringAfterLast('/').substringAfter(':')))
            try {
                command("rclone", listOf("copyto", path, output.absolutePath, "--config", cloudConfig.absolutePath, "--max-transfer", "2G", "--cutoff-mode", "HARD", "--retries", "1", "--contimeout", "15s", "--timeout", "30s"))
                check(output.isFile && output.length() <= 2L * 1024 * 1024 * 1024)
                Uri.fromFile(output).toString()
            } catch (e: Exception) { job.deleteRecursively(); throw e }
        } }
        AsyncFunction("cleanupDownload") { raw: String -> synchronized(lock) {
            val uri = Uri.parse(raw); require(uri.scheme == "file")
            val file = File(checkNotNull(uri.path)).canonicalFile; val parent = checkNotNull(file.parentFile)
            require(parent.parentFile == context.cacheDir.canonicalFile && parent.name.matches(Regex("kitsura-cloud-[0-9a-f-]{36}")))
            parent.deleteRecursively()
        } }
        OnDestroy { synchronized(lock) { stopSync() } }
    }
}
