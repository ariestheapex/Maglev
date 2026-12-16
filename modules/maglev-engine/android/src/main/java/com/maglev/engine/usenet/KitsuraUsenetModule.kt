package com.maglev.engine.usenet

import android.content.Context
import android.net.Uri
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.Proxy
import java.net.ServerSocket
import java.net.URL
import java.security.KeyStore
import java.security.SecureRandom
import javax.net.ssl.HttpsURLConnection

class KitsuraUsenetModule : Module() {
    private val lock = Any()
    private var process: Process? = null
    private var port = 0
    private var secret = ""
    private var config: File? = null
    private val context: Context get() = requireNotNull(appContext.reactContext)
    private val root: File get() = File(context.noBackupFilesDir, "kitsura-usenet")
    private val binary: File get() = File(context.applicationInfo.nativeLibraryDir, "libkitsura_nzbget.so")
    private fun running() = android.os.Build.VERSION.SDK_INT >= 26 && process?.isAlive == true
    private fun clean(value: String): String {
        require(value.length <= 512 && value.none { it.isISOControl() } && !value.contains("\${") && value == value.trim()) { "Invalid provider setting" }
        return value
    }
    private fun bounded(input: InputStream, limit: Int): ByteArray = input.use {
        val out = ByteArrayOutputStream(); val buffer = ByteArray(8192)
        while (true) { val n = it.read(buffer); if (n < 0) break; require(out.size() + n <= limit) { "Response too large" }; out.write(buffer, 0, n) }
        out.toByteArray()
    }
    private fun rpc(method: String, params: JSONArray = JSONArray()): Any {
        check(running()) { "Start the local engine first" }
        val conn = URL("http://127.0.0.1:$port/jsonrpc").openConnection(Proxy.NO_PROXY) as HttpURLConnection
        try {
            conn.instanceFollowRedirects = false; conn.connectTimeout = 2000; conn.readTimeout = 10000
            conn.requestMethod = "POST"; conn.doOutput = true
            conn.setRequestProperty("Authorization", "Basic " + Base64.encodeToString("kitsura:$secret".toByteArray(), Base64.NO_WRAP))
            conn.setRequestProperty("Content-Type", "application/json")
            val body = JSONObject().put("method", method).put("params", params).put("id", 1).toString().toByteArray()
            conn.setFixedLengthStreamingMode(body.size); conn.outputStream.use { it.write(body) }
            check(conn.responseCode == 200) { "Local engine request failed" }
            val reply = JSONObject(String(bounded(conn.inputStream, 4*1024*1024), Charsets.UTF_8))
            check(reply.isNull("error")) { "Local engine rejected request" }
            return reply.get("result")
        } finally { conn.disconnect() }
    }
    private fun stop() {
        val old = process
        if (old != null && old.isAlive) {
            try { rpc("shutdown") } catch (_: Exception) { }
            if (!old.waitFor(3, java.util.concurrent.TimeUnit.SECONDS)) { old.destroy(); if (!old.waitFor(2, java.util.concurrent.TimeUnit.SECONDS)) old.destroyForcibly() }
        }
        process = null; secret = ""; port = 0; config?.delete(); config = null
    }
    private fun start(host: String, newsPort: Int, user: String, password: String, connections: Int): String {
        require(android.os.Build.VERSION.SDK_INT >= 26 && binary.isFile && binary.canExecute()) { "NZBGet executable not bundled for this ABI" }
        require(host.matches(Regex("[A-Za-z0-9.-]{1,253}")) && newsPort in 1..65535 && connections in 1..32)
        clean(user); clean(password)
        check(!running()) { "Stop the current engine before changing providers" }
        stop(); check(root.mkdirs() || root.isDirectory)
        // Use Android's trusted CA store, serialized into PEM for OpenSSL.
        val ca = File(root, "ca.pem")
        val store = KeyStore.getInstance("AndroidCAStore").apply { load(null) }
        ca.bufferedWriter().use { out ->
            val aliases = store.aliases(); var count = 0
            while (aliases.hasMoreElements()) { val cert = store.getCertificate(aliases.nextElement()) ?: continue; out.write("-----BEGIN CERTIFICATE-----\n"); out.write(Base64.encodeToString(cert.encoded, Base64.DEFAULT)); out.write("-----END CERTIFICATE-----\n"); count++ }
            check(count > 0) { "No trusted certificates" }
        }
        port = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        secret = ByteArray(32).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it.toInt() and 255) }
        val options = linkedMapOf("MainDir" to root.absolutePath, "DestDir" to File(root,"completed").absolutePath,
            "InterDir" to File(root,"intermediate").absolutePath, "QueueDir" to File(root,"queue").absolutePath,
            "NzbDir" to File(root,"nzb").absolutePath, "TempDir" to File(root,"tmp").absolutePath,
            "ControlIP" to "127.0.0.1", "ControlPort" to port.toString(), "ControlUsername" to "kitsura", "ControlPassword" to secret,
            "SecureControl" to "no", "CertCheck" to "yes", "CertStore" to ca.absolutePath,
            "Server1.Active" to "yes", "Server1.Host" to host, "Server1.Port" to newsPort.toString(),
            "Server1.Username" to user, "Server1.Password" to password, "Server1.Encryption" to "yes", "Server1.Connections" to connections.toString(),
            "Server1.Level" to "0", "UMask" to "077", "UpdateCheck" to "none", "Unpack" to "no", "ParCheck" to "auto", "WriteLog" to "none")
        val cfg = File(root,"session.conf"); config = cfg
        try {
            cfg.writeText(options.entries.joinToString("\n", postfix="\n") { "${it.key}=${it.value}" }); cfg.setReadable(false,false); cfg.setWritable(false,false); check(cfg.setReadable(true,true) && cfg.setWritable(true,true))
            process = ProcessBuilder(binary.absolutePath,"-c",cfg.absolutePath,"-s").directory(root).redirectErrorStream(true).redirectOutput(File("/dev/null")).start()
            repeat(30) { if (!running()) error("NZBGet exited during startup"); try { val version = rpc("version") as? String; if (!version.isNullOrBlank()) { check(!cfg.exists() || cfg.delete()) { "Could not remove session configuration" }; config = null; return version } } catch (_: Exception) { }; Thread.sleep(200) }
            error("Local engine did not become ready")
        } catch (_: Exception) { stop(); error("NZBGet startup failed; check ABI, configuration and packaging") }
    }
    private fun enqueue(name: String, bytes: ByteArray): Int {
        check(running()); require(bytes.isNotEmpty() && bytes.size <= 8*1024*1024)
        // Reject DTD/entity declarations; accept only NZB XML with an nzb root.
        val xml = String(bytes, Charsets.UTF_8)
        require(!Regex("<!\\s*(DOCTYPE|ENTITY)", RegexOption.IGNORE_CASE).containsMatchIn(xml) && Regex("<nzb(?:\\s|>)", RegexOption.IGNORE_CASE).containsMatchIn(xml)) { "Invalid or unsupported NZB" }
        val safe = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").take(120).trim('.',' ').ifBlank { "download" }
        val filename = if (safe.endsWith(".nzb",true)) safe else "$safe.nzb"
        val args = JSONArray().put(filename).put(Base64.encodeToString(bytes,Base64.NO_WRAP)).put("").put(0).put(false).put(false).put("").put(0).put("SCORE").put(false).put(JSONArray())
        val id = (rpc("append",args) as? Number)?.toInt() ?: 0
        check(id > 0) { "NZB was not accepted" }; return id
    }
    private fun fetchNzb(name: String, endpoint: String, link: String): Int {
        val base = URL(endpoint); val url = URL(link)
        fun effectivePort(u: URL) = if (u.port == -1) u.defaultPort else u.port
        require(base.protocol == "https" && url.protocol == "https" && base.host.equals(url.host,true) && effectivePort(base)==effectivePort(url) && url.userInfo==null && url.ref==null) { "Only same-origin HTTPS NZB links are supported" }
        val conn = url.openConnection(Proxy.NO_PROXY) as HttpsURLConnection
        try { conn.instanceFollowRedirects=false; conn.connectTimeout=10000; conn.readTimeout=20000; check(conn.responseCode==200); return enqueue(name,bounded(conn.inputStream,8*1024*1024)) } finally { conn.disconnect() }
    }
    override fun definition() = ModuleDefinition {
        Name("KitsuraUsenet")
        AsyncFunction("available") { android.os.Build.VERSION.SDK_INT >= 26 && binary.isFile && binary.canExecute() }
        AsyncFunction("running") { synchronized(lock) { running() } }
        AsyncFunction("start") { host:String, p:Int, user:String, pw:String, n:Int -> synchronized(lock) { start(host,p,user,pw,n) } }
        AsyncFunction("stop") { synchronized(lock) { stop(); true } }
        AsyncFunction("importNzb") { uri:String, name:String -> synchronized(lock) { val parsed=Uri.parse(uri); require(parsed.scheme=="content" || (parsed.scheme=="file" && File(requireNotNull(parsed.path)).canonicalPath.startsWith(context.cacheDir.canonicalPath+File.separator))); enqueue(name,bounded(requireNotNull(context.contentResolver.openInputStream(parsed)),8*1024*1024)) } }
        AsyncFunction("downloadNzb") { name:String, endpoint:String, link:String -> synchronized(lock) { fetchNzb(name,endpoint,link) } }
        AsyncFunction("snapshot") { synchronized(lock) { val result=JSONObject().put("queue",rpc("listgroups")).put("status",rpc("status")); result.toString() } }
        AsyncFunction("history") { synchronized(lock) { (rpc("history", JSONArray().put(false)) as JSONArray).toString() } }
        AsyncFunction("exportCompleted") { id: Int, destination: String -> synchronized(lock) {
            require(id > 0)
            val history = rpc("history", JSONArray().put(false)) as JSONArray
            val row = (0 until history.length()).map { history.getJSONObject(it) }.firstOrNull { it.optInt("NZBID") == id } ?: error("Download no longer in history")
            check(row.optString("Status") == "SUCCESS/ALL") { "Download not fully successful" }
            val file = com.maglev.engine.storage.CompletedExport.verified(File(root,"completed"),row.getString("DestDir"))
            check(file.isDirectory)
            com.maglev.engine.storage.CompletedExport.export(context,destination,listOf(file to file.name))
        } }
        AsyncFunction("edit") { command:String,id:Int -> synchronized(lock) { require(command in setOf("GroupPause","GroupResume","GroupDelete") && id>0); rpc("editqueue",JSONArray().put(command).put("").put(JSONArray().put(id))) == true } }
        OnDestroy { synchronized(lock) { stop() } }
    }
}
