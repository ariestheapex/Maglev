package com.maglev.engine.share

import java.io.*
import java.net.*
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import javax.net.ssl.SSLServerSocket
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import org.json.JSONObject
import org.json.JSONArray

/** Deliberately foreground, single-session, fixed-length HTTP/1.1 subset of LocalSend v2. */
internal class LanReceiver(private val root: File, private val host: String,
    private val info: JSONObject, tls: SSLContext) {
    private val server = tls.serverSocketFactory.createServerSocket() as SSLServerSocket
    private val expires = System.nanoTime() + 300_000_000_000L
    val pin = (100000 + SecureRandom().nextInt(900000)).toString()
    private val job = File(root, UUID.randomUUID().toString())
    private val session = UUID.randomUUID().toString()
    private data class Item(val name: String, val size: Long, val hash: String, val token: String, var done: Boolean = false)
    private var items = linkedMapOf<String, Item>()
    private var peer: String? = null
    private var wrong = 0
    @Volatile private var active: SSLSocket? = null
    @Volatile private var state = "listening"
    @Volatile private var completed = 0
    init {
        check(root.isDirectory || root.mkdirs())
        check(job.mkdir())
        try {
            server.reuseAddress = true
            server.enabledProtocols = server.supportedProtocols.filter { it == "TLSv1.2" || it == "TLSv1.3" }.toTypedArray()
            server.enabledCipherSuites = server.enabledCipherSuites.filterNot { it.startsWith("TLS_RSA_") }.toTypedArray()
            server.bind(InetSocketAddress(host, 53317))
            server.soTimeout = 1000
        } catch (e: Exception) { server.close(); job.deleteRecursively(); throw e }
    }
    fun start() { Thread({ loop() }, "kitsura-lan-receive").apply { isDaemon = true; start() } }
    fun stop() { if (state != "complete") state = "stopped"; runCatching { server.close() }; runCatching { active?.close() } }
    fun clear(): Boolean { check(state == "complete"); val ok = job.deleteRecursively(); if(ok) state = "cleared"; return ok }
    fun snapshot(): String {
        val result = JSONObject().put("state", state).put("address", host).put("port", 53317)
            .put("fingerprint", info.getString("fingerprint")).put("received", completed)
        if (state == "listening" || state == "receiving") result.put("pin", pin)
        if (state == "complete") result.put("outputUri", android.net.Uri.fromFile(job).toString())
        return result.toString()
    }
    private fun loop() {
        try {
            while (state in listOf("listening", "receiving") && System.nanoTime() < expires) {
                val sock = try { server.accept() as SSLSocket } catch (_: SocketTimeoutException) { continue }
                active = sock
                try { sock.use { it.soTimeout = 10000; it.startHandshake(); handle(it) } }
                catch (_: Exception) { /* Incomplete upload remains retryable until the deadline. */ }
                finally { active = null }
            }
        } catch (_: IOException) {
            // Closing the listening socket interrupts accept.
        } finally {
            if (state != "complete" && state != "stopped") state = "expired"
            runCatching { server.close() }
            if (state != "complete") job.deleteRecursively()
        }
    }
    private fun line(input: InputStream): String {
        val out = ByteArrayOutputStream()
        while (out.size() <= 8192) {
            check(System.nanoTime() < expires); val n = input.read(); if (n < 0) throw EOFException()
            if (n == 10) { val b = out.toByteArray(); require(b.isNotEmpty() && b.last() == 13.toByte()); return String(b,0,b.size-1,Charsets.US_ASCII) }
            require(n in 32..126 || n == 13 || n == 9); out.write(n)
        }
        error("HTTP line too long")
    }
    private fun reply(out: OutputStream, code: Int, body: String = "") {
        val bytes = body.toByteArray(Charsets.UTF_8)
        val reason = when(code) { 200 -> "OK"; 401 -> "Unauthorized"; 403 -> "Forbidden"; 404 -> "Not Found"; 409 -> "Conflict"; 413 -> "Payload Too Large"; 422 -> "Unprocessable Entity"; 429 -> "Too Many Requests"; else -> "Bad Request" }
        out.write("HTTP/1.1 $code $reason\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII)); out.write(bytes); out.flush()
    }
    private fun body(input: InputStream, out: OutputStream, length: Long, expect: Boolean): ByteArray {
        require(length in 0..1048576)
        if (expect) { out.write("HTTP/1.1 100 Continue\r\n\r\n".toByteArray()); out.flush() }
        val data = ByteArray(length.toInt()); var offset=0; while(offset<data.size){check(System.nanoTime()<expires);val n=input.read(data,offset,data.size-offset);if(n<0)throw EOFException();offset+=n}; return data
    }
    private fun handle(sock: SSLSocket) {
        val address = LanAddress.host(sock.inetAddress.hostAddress ?: error("No peer"))
        val input = BufferedInputStream(sock.inputStream); val out = BufferedOutputStream(sock.outputStream)
        val req = line(input).split(' '); require(req.size == 3 && req[2] == "HTTP/1.1")
        val headers = mutableMapOf<String,String>()
        var count = 0
        while (true) { val h=line(input); if(h.isEmpty())break; require(++count <= 40 && ':' in h); val k=h.substringBefore(':').lowercase(java.util.Locale.ROOT); require(!headers.containsKey(k)); headers[k]=h.substringAfter(':').trim() }
        if (headers.containsKey("transfer-encoding")) { reply(out,400); return }
        val length=headers["content-length"]?.toLongOrNull() ?: if(headers.containsKey("content-length")) -1L else 0L
        if(length<0 || length>2147483648L) { reply(out,413); return }
        val expect=headers["expect"]?.equals("100-continue",true)==true
        val path=URI(req[1]); require(!path.isAbsolute && path.rawAuthority==null && path.fragment==null)
        val params=mutableMapOf<String,String>(); path.rawQuery?.split('&')?.forEach { val k=URLDecoder.decode(it.substringBefore('='),"UTF-8"); require(!params.containsKey(k)); params[k]=URLDecoder.decode(it.substringAfter('=',""),"UTF-8") }
        when {
            req[0]=="GET" && path.path=="/api/localsend/v2/info" -> reply(out,200,info.toString())
            req[0]=="POST" && path.path=="/api/localsend/v2/register" -> { body(input,out,length,expect); reply(out,200,info.toString()) }
            req[0]=="POST" && path.path=="/api/localsend/v2/prepare-upload" -> {
                if (state!="listening") { reply(out,409); return }
                if (wrong>=5) { reply(out,429); return }
                if (params["pin"]!=pin) { wrong++; reply(out,401); return }
                val files=JSONObject(String(body(input,out,length,expect),Charsets.UTF_8)).getJSONObject("files")
                require(files.length() in 1..100)
                val pending=linkedMapOf<String,Item>(); val names=mutableSetOf<String>(); var remaining=2147483648L
                val tokens=JSONObject()
                for(id in files.keys()) {
                    require(id.length in 1..128 && id.none { it.isISOControl() })
                    val f=files.getJSONObject(id); val name=f.getString("fileName"); val size=f.getLong("size")
                    require(name.length in 1..200 && name != "." && name != ".." && !name.startsWith('.') && name.none { it.isISOControl() || it in "\\/:*?\"<>|" })
                    require(names.add(java.text.Normalizer.normalize(name,java.text.Normalizer.Form.NFC).lowercase(java.util.Locale.ROOT)))
                    require(size in 0..remaining); remaining-=size
                    val hash=(if(f.isNull("sha256")) "" else f.optString("sha256", "")).lowercase(java.util.Locale.ROOT); require(hash.isEmpty() || hash.matches(Regex("[0-9a-f]{64}")))
                    val token=UUID.randomUUID().toString(); pending[id]=Item(name,size,hash,token); tokens.put(id,token)
                }
                require(job.usableSpace >= 2147483648L-remaining)
                items=pending; peer=address; state="receiving"
                reply(out,200,JSONObject().put("sessionId",session).put("files",tokens).toString())
            }
            req[0]=="POST" && path.path=="/api/localsend/v2/upload" -> {
                val item=items[params["fileId"]]
                if(state!="receiving" || address!=peer || params["sessionId"]!=session || item==null || params["token"]!=item.token){reply(out,403);return}
                if(item.done || length!=item.size){reply(out,409);return}
                if(expect){out.write("HTTP/1.1 100 Continue\r\n\r\n".toByteArray());out.flush()}
                val target=File(job,item.name); val tmp=File.createTempFile(".part-",".tmp",job)
                try {
                    val hash=MessageDigest.getInstance("SHA-256"); var left=length; val buf=ByteArray(65536)
                    tmp.outputStream().use { file -> while(left>0) { check(System.nanoTime()<expires && state=="receiving"); val n=input.read(buf,0,minOf(buf.size.toLong(),left).toInt()); if(n<0)throw EOFException(); file.write(buf,0,n);hash.update(buf,0,n);left-=n } }
                    val actual=hash.digest().joinToString(""){"%02x".format(it.toInt() and 255)}
                    if(item.hash.isNotEmpty() && item.hash!=actual){reply(out,422);return}
                    check(state=="receiving" && !target.exists() && tmp.renameTo(target));item.done=true;completed++
                    if(items.values.all{it.done})state="complete"
                    reply(out,200)
                } finally {tmp.delete()}
            }
            req[0]=="POST" && path.path=="/api/localsend/v2/cancel" -> {
                if(address!=peer || params["sessionId"]!=session){reply(out,403);return};state="stopped";reply(out,200)
            }
            else -> reply(out,404)
        }
    }
}
