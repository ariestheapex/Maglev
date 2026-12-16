package com.maglev.engine.aria

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.ServerSocket
import java.net.InetAddress
import java.net.URI
import java.net.URL
import java.util.UUID
import org.json.JSONArray
import org.json.JSONObject

class KitsuraAriaModule : Module() {
    private val lock = Any()
    private var process: Process? = null
    private var port = 0
    private var secret = ""
    private val context get() = requireNotNull(appContext.reactContext)
    private val root get() = File(context.noBackupFilesDir, "kitsura-aria2")
    private val binary get() = File(context.applicationInfo.nativeLibraryDir, "libkitsura_aria2.so")
    private fun running() = android.os.Build.VERSION.SDK_INT >= 26 && process?.isAlive == true
    private fun rpc(method: String, args: JSONArray = JSONArray()): Any {
        check(running()) { "Local aria2 is not running" }
        val params = JSONArray().put("token:$secret")
        for (i in 0 until args.length()) params.put(args.get(i))
        val body = JSONObject().put("jsonrpc", "2.0").put("id", "kitsura").put("method", "aria2.$method").put("params", params).toString().toByteArray(Charsets.UTF_8)
        val conn = URL("http://127.0.0.1:$port/jsonrpc").openConnection(Proxy.NO_PROXY) as HttpURLConnection
        try {
            conn.connectTimeout = 2000; conn.readTimeout = 5000; conn.instanceFollowRedirects = false
            conn.requestMethod = "POST"; conn.doOutput = true
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setFixedLengthStreamingMode(body.size); conn.outputStream.use { it.write(body) }
            check(conn.responseCode == 200) { "Local RPC failed" }
            val data = conn.inputStream.use { input ->
                val out = java.io.ByteArrayOutputStream(); val buf = ByteArray(8192)
                while (true) { val n = input.read(buf); if (n < 0) break; check(out.size() + n <= 2*1024*1024); out.write(buf,0,n) }
                out.toString("UTF-8")
            }
            val reply = JSONObject(data); check(!reply.has("error")) { "aria2 rejected request" }; return reply.get("result")
        } finally { conn.disconnect() }
    }
    // Only the executable lives in the installed nativeLibraryDir. Versioned libraries
    // are data assets extracted into a private directory for this subprocess alone.
    private fun prepareLibraries(): File {
        val abi = if (android.os.Process.is64Bit()) "arm64-v8a" else "armeabi-v7a"
        check(abi in android.os.Build.SUPPORTED_ABIS) { "aria2 not packaged for this ABI" }
        val dir = File(root, "dependencies-$abi")
        check(dir.mkdirs() || dir.isDirectory)
        context.assets.open("kitsura-aria2/$abi.zip").use { input ->
            java.util.zip.ZipInputStream(input).use { zip ->
                val seen = mutableSetOf<String>()
                while (true) {
                    val entry = zip.nextEntry ?: break
                    check(!entry.isDirectory && entry.name.matches(Regex("lib[A-Za-z0-9_+.-]+\\.so(?:\\.[0-9]+)*")) && seen.add(entry.name) && seen.size <= 64)
                    val target = File(dir, entry.name)
                    val temp = File.createTempFile("dep-", ".tmp", dir)
                    try {
                        temp.outputStream().use { out ->
                            val buffer = ByteArray(8192); var total = 0L
                            while (true) { val n = zip.read(buffer); if (n < 0) break; total += n; check(total <= 64L * 1024 * 1024); out.write(buffer, 0, n) }
                            check(total > 0)
                        }
                        check(temp.renameTo(target)) { "Unable to install aria2 dependency" }
                    } finally { temp.delete() }
                    zip.closeEntry()
                }
                check(seen.isNotEmpty())
                dir.listFiles()?.filter { it.name !in seen }?.forEach { check(it.delete()) }
            }
        }
        return dir
    }
    private fun start(): String {
        check(android.os.Build.VERSION.SDK_INT >= 26 && binary.isFile && binary.canExecute()) { "Verified native executable not bundled" }
        if (running()) return rpc("getVersion").toString()
        val dir = File(root,"downloads"); check(dir.mkdirs() || dir.isDirectory)
        val session = File(root,"queue.session"); if (!session.exists()) check(session.createNewFile())
        port = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        secret = UUID.randomUUID().toString()+UUID.randomUUID().toString()
        val args = listOf(binary.absolutePath,"--no-conf=true","--enable-rpc=true","--rpc-listen-all=false","--rpc-allow-origin-all=false","--rpc-listen-port=$port","--rpc-secret=$secret","--dir=${dir.absolutePath}","--input-file=${session.absolutePath}","--save-session=${session.absolutePath}","--save-session-interval=15","--continue=true","--max-concurrent-downloads=2","--max-connection-per-server=4","--split=4","--check-certificate=true","--follow-torrent=false","--follow-metalink=false","--enable-dht=false","--enable-dht6=false","--bt-enable-lpd=false","--auto-file-renaming=true","--allow-overwrite=false","--quiet=true")
        val libs = prepareLibraries()
        val builder = ProcessBuilder(args).redirectErrorStream(true).redirectOutput(File(root,"engine.log"))
        builder.environment()["LD_LIBRARY_PATH"] = libs.absolutePath
        process = builder.start()
        try {
            repeat(30) { if (!running()) error("aria2 exited during startup"); try { return rpc("getVersion").toString() } catch (_: Exception) { Thread.sleep(150) } }
            error("aria2 startup timed out")
        } catch (e: Exception) { process?.destroy(); process=null; secret=""; throw e }
    }
    override fun definition() = ModuleDefinition {
        Name("KitsuraAria")
        AsyncFunction("available") { synchronized(lock) { android.os.Build.VERSION.SDK_INT >= 26 && binary.isFile && binary.canExecute() } }
        AsyncFunction("running") { synchronized(lock) { running() } }
        AsyncFunction("start") { synchronized(lock) { start() } }
        AsyncFunction("add") { raw: String -> synchronized(lock) {
            val uri=URI(raw.trim()); require(raw.length<=8192 && uri.scheme?.lowercase() in listOf("https","http","ftp") && uri.host!=null && uri.userInfo==null && uri.fragment==null)
            rpc("addUri",JSONArray().put(JSONArray().put(uri.toASCIIString()))).toString()
        } }
        AsyncFunction("snapshot") { synchronized(lock) {
            val keys=JSONArray(listOf("gid","status","totalLength","completedLength","downloadSpeed","errorCode","files"))
            JSONObject().put("active",rpc("tellActive",JSONArray().put(keys))).put("waiting",rpc("tellWaiting",JSONArray().put(0).put(50).put(keys))).put("stopped",rpc("tellStopped",JSONArray().put(0).put(50).put(keys))).toString()
        } }
        AsyncFunction("exportCompleted") { gid: String, destination: String -> synchronized(lock) {
            require(gid.matches(Regex("[0-9a-fA-F]{16}")))
            val row = rpc("tellStatus", JSONArray().put(gid).put(JSONArray(listOf("status", "files")))) as JSONObject
            check(row.getString("status") == "complete") { "Download is not complete" }
            val list = row.getJSONArray("files")
            val files = (0 until list.length()).mapNotNull { i ->
                val entry = list.getJSONObject(i)
                if (entry.optString("selected") != "true") null else {
                    val file = com.maglev.engine.storage.CompletedExport.verified(File(root,"downloads"),entry.getString("path"))
                    check(file.isFile && file.length() == entry.getString("length").toLong() && entry.getString("completedLength") == entry.getString("length"))
                    file to file.name
                }
            }
            com.maglev.engine.storage.CompletedExport.export(context,destination,files)
        } }
        AsyncFunction("edit") { command: String, gid: String -> synchronized(lock) {
            require(command in listOf("pause","unpause","remove") && gid.matches(Regex("[0-9a-fA-F]{16}")))
            rpc(command,JSONArray().put(gid)).toString()
        } }
        AsyncFunction("limit") { kib: Int -> synchronized(lock) {
            require(kib in 0..102400); rpc("changeGlobalOption",JSONArray().put(JSONObject().put("max-overall-download-limit", "${kib}K"))).toString()
        } }
        AsyncFunction("stop") { synchronized(lock) {
            if (running()) { rpc("saveSession"); rpc("shutdown") }; true
        } }
    }
}
